import csv
import io
import json
from collections import defaultdict
from importlib.util import find_spec
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import Field, model_validator

from packages.agents.drone import MissionConfig
from packages.agents.providers import require_provider
from packages.agents.training import TrainConfig
from packages.datasets.artifacts import read_json
from packages.datasets.library import install_reference, validate_dataset
from packages.evaluation.arena import (
    benchmark,
    project_dataset,
    visual_statistics,
    wilson,
)
from packages.simulation.schema import Schema

Agent = Literal['human', 'random', 'sweep', 'frontier', 'bc', 'ppo', 'prompted', 'vla', 'planner']


class ArenaConfig(Schema):
    name: str = Field(default='Flood assessment benchmark', min_length=1, max_length=80)
    agents: list[Agent] = Field(default_factory=lambda: ['random', 'sweep'], min_length=2, max_length=4)
    mission: MissionConfig = Field(default_factory=lambda: MissionConfig(max_steps=24, seed=3900000001))
    checkpoints: dict[Literal['bc', 'ppo'], UUID] = Field(default_factory=dict)
    human_episode: UUID | None = None
    provider: Literal['openai', 'gemini', 'huggingface', 'qwen'] = 'openai'
    external_opt_in: bool = False
    dataset: UUID | None = None
    max_requests: int = Field(default=32, ge=1, le=128)

    @model_validator(mode='after')
    def fair_limits(self):
        if len(set(self.agents)) != len(self.agents):
            raise ValueError('Choose different controllers')
        if self.mission.max_steps > (24 if 'prompted' in self.agents else 64):
            raise ValueError('Use at most 64 actions, or 24 for prompted comparisons')
        return self


class CurriculumTrain(Schema):
    timesteps: int = Field(default=64, ge=32, le=1024)


def router(studio):
    routes = APIRouter(prefix='/api/product', tags=['TerraForge product'])

    def call(function, *args):
        try:
            return function(*args)
        except (KeyError, FileNotFoundError) as error:
            raise HTTPException(404, 'Resource unavailable') from error
        except ValueError as error:
            raise HTTPException(409, str(error)) from error

    @routes.post('/reference')
    def reference():
        return call(install_reference, studio.datasets)

    @routes.post('/benchmark', status_code=202)
    def create(config: ArenaConfig):
        if 'prompted' in config.agents:
            call(require_provider, config.provider, config.external_opt_in)
        if config.dataset is not None and call(studio.datasets.get, config.dataset.hex)['status'] != 'completed':
            raise HTTPException(409, 'Choose a completed reference dataset')

        def task(update):
            output = benchmark(studio, config, update)
            safe = config.model_dump(mode='json', exclude={'external_opt_in'})
            return output | dict(name=config.name, configuration=safe)

        return call(studio.submit, 'benchmark', task)

    @routes.get('/datasets/{key}/validate')
    def validate(key: UUID):
        if call(studio.datasets.get, key.hex)['status'] != 'completed':
            raise HTTPException(409, 'Dataset is still being generated')
        return call(validate_dataset, studio.datasets.folder(key.hex))

    @routes.post('/datasets/{key}/train', status_code=202)
    def train_targeted(key: UUID, request: CurriculumTrain):
        if not find_spec('stable_baselines3'):
            raise HTTPException(409, 'Install the optional learning dependencies to start PPO')
        job = call(studio.datasets.get, key.hex)
        ledger = studio.root / 'curriculum.json'
        entries = read_json(ledger) if ledger.is_file() else []
        origin = next((entry for entry in entries if entry['dataset'] == key.hex and entry['pool'] == 'train'), None)
        if job['status'] != 'completed' or origin is None:
            raise HTTPException(409, 'Choose a completed scenario from the adaptive training pool')
        mission = MissionConfig.model_validate(origin['mission'])
        config = TrainConfig(algorithm='ppo', mission=mission, training_world_seed=mission.seed, timesteps=request.timesteps)
        return call(studio.agents.start_run, config)

    @routes.get('/datasets/{key}/version')
    def version(key: UUID):
        job = call(studio.datasets.get, key.hex)
        root = studio.datasets.folder(key.hex)
        manifest = call(read_json, root / 'manifest.json')
        provenance = call(read_json, root / 'annotations/provenance.json')
        versions = [dict(id=item['id'], created_at=item['created_at']) for item in studio.datasets.list()
                    if item['config']['name'] == job['config']['name'] and item['status'] == 'completed']
        return dict(manifest=manifest, provenance=provenance, versions=versions)

    @routes.get('/experiments')
    def experiments():
        data = []
        for item in studio.list():
            result = item.get('result', {})
            data.append(dict(id=item['id'], kind=item['kind'], status=item['status'], created_at=item['created_at'],
                             title=result.get('name') or result.get('provider') or result.get('mode') or item['kind']))
        for path in studio.agents.runs.glob('*/run.json'):
            item = studio.agents.run(path.parent.name)
            data.append(dict(id=item['id'], kind='agent-training', status=item['status'], created_at=item['created_at'], title=item['config']['algorithm']))
        return sorted(data, key=lambda row: row['created_at'], reverse=True)

    @routes.get('/experiments/{key}/report/{kind}')
    def report(key: UUID, kind: Literal['json', 'csv']):
        try:
            item = studio.get(key.hex)
        except FileNotFoundError:
            item = call(studio.agents.run, key.hex)
            path = studio.agents.runs / key.hex / 'metrics.json'
            item['metrics'] = read_json(path) if path.is_file() else []
        result = item.get('result', {})
        filename = f'terraforge-{key.hex[:10]}.{kind}'
        headers = {'Content-Disposition': f'attachment; filename="{filename}"'}
        if kind == 'json':
            return Response(json.dumps(item, indent=2), media_type='application/json', headers=headers)
        records = result.get('items') or item.get('metrics') or [dict(agent=row['agent'], **row['metrics']) for row in result.get('agents', [])] or [result]
        fields = sorted(set().union(*(set(row) for row in records)))
        stream = io.StringIO()
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        for row in records:
            writer.writerow({key: ("'" + val if isinstance(val, str) and val.startswith(('=', '+', '-', '@', '\t', '\r')) else val) for key, val in row.items()})
        return Response(stream.getvalue(), media_type='text/csv', headers=headers)

    @routes.get('/science')
    def science(experiment: UUID | None = None, model: str | None = None, dataset: UUID | None = None,
                preset: str | None = None, weather: str | None = None, difficulty: str | None = None, since: str | None = None):
        results = [run for run in studio.list() if run['status'] == 'completed' and (experiment is None or run['id'] == experiment.hex)
                   and (not since or run['created_at'][:10] >= since)]
        visual = []
        flights = []
        learning = []
        for run in results:
            output = run['result']
            if run['kind'] == 'evaluation' and model in (None, output['provider']) and (dataset is None or output.get('dataset') == dataset.hex):
                rows = project_dataset(run, studio.datasets)
                subset = [row for row in rows if (not preset or row.get('preset') == preset) and (not weather or row.get('weather') == weather)
                          and (not difficulty or row.get('difficulty') == difficulty)]
                stat = visual_statistics(subset)
                split = {item['value']: item['accuracy'] for item in stat['groups'] if item['group'] == 'split'}
                visual.append(dict(id=run['id'], provider=output['provider'], dataset=output.get('dataset'), stats=stat,
                                   generalization_gap=split['train'] - split['test'] if {'train', 'test'} <= split.keys() else None))
            if run['kind'] == 'benchmark' and not (weather or difficulty) and (not preset or output['mission']['preset'] == preset):
                flights += [dict(id=run['id'], agent=item['agent'], name=item['label'], metrics=item['metrics'], elapsed_ms=item['elapsed_ms'],
                                 observed=item['memory']['cells'], success_interval=wilson(int(item['metrics']['success']), 1))
                            for item in output['agents'] if model in (None, item['agent']) and (dataset is None or output['configuration']['dataset'] == str(dataset))]
            if run['kind'] == 'training' and not (dataset or preset or weather or difficulty) and model in (None, 'vla', 'planner'):
                learning.append(dict(id=run['id'], **output))
        curves = []
        for path in studio.agents.runs.glob('*/metrics.json'):
            meta = read_json(path.parent / 'run.json')
            if ((not experiment or meta['id'] == experiment.hex) and model in (None, meta['config']['algorithm'])
                    and (not since or meta['created_at'][:10] >= since) and not (weather or dataset or difficulty)
                    and (not preset or meta['config']['mission']['preset'] == preset)):
                measurements = read_json(path)
                points = [point for point in measurements if point['kind'] == 'training']
                if points:
                    held_out = next((point for point in reversed(measurements) if point['kind'] == 'evaluation'), None)
                    curves.append(dict(id=meta['id'], model=meta['config']['algorithm'], points=points, held_out=held_out))
        outcomes = defaultdict(list)
        for item in flights:
            outcomes[item['agent'], item['name']].append(item['metrics']['success'])
        completion = [dict(agent=agent, name=name, samples=len(values), successes=sum(values),
                           interval=wilson(sum(values), len(values))) for (agent, name), values in outcomes.items()]
        return dict(visual=visual, flights=flights, completion=completion, learning=learning, curves=curves)

    @routes.get('/failures/{key}/{question}')
    def failure(key: UUID, question: str):
        run = call(studio.get, key.hex)
        if run['status'] != 'completed' or run['kind'] != 'evaluation' or not run['result'].get('dataset'):
            raise HTTPException(404, 'Choose a visual evaluation with recorded evidence')
        result = run['result']
        row = next((value for value in result['items'] if value['id'] == question and not value['correct']), None)
        if row is None:
            raise HTTPException(404, 'No failed answer with that ID')
        dataset = result['dataset']
        root = studio.datasets.folder(dataset)
        first = row['frame_ids'][0]
        annotation = call(read_json, root / 'annotations' / f'{first}.json')
        return dict(evaluation=key.hex, dataset=dataset, version=call(read_json, root / 'manifest.json')['schema_version'],
                    failure=row, scenario=annotation.get('scene_config'), frame=first)

    return routes
