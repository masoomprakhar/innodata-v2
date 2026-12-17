from importlib.util import find_spec
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import Field

from packages.agents.drone import Action, MissionConfig
from packages.agents.providers import availability, require_provider
from packages.agents.research import (
    FROZEN,
    branch_episode,
    cooperation,
    evaluate_dataset,
    mission_experiment,
)
from packages.datasets.artifacts import read_json
from packages.simulation.schema import Preset, Schema

Provider = Literal['heuristic', 'openai', 'gemini', 'huggingface', 'qwen']


class ModelOptions(Schema):
    provider: Provider = 'heuristic'
    external_opt_in: bool = False
    max_requests: int = Field(default=64, ge=1, le=3000)
    max_tokens: int = Field(default=512, ge=64, le=2048)


class Evaluation(ModelOptions):
    dataset: UUID
    question: str | None = Field(default=None, max_length=32)


def short_mission():
    return MissionConfig(max_steps=12)


class Mission(ModelOptions):
    mode: Literal['heuristic', 'prompted', 'vla', 'planner', 'learned'] = 'heuristic'
    mission: MissionConfig = Field(default_factory=short_mission)
    policy: UUID | None = None
    horizon: int = Field(default=2, ge=1, le=3)


class Team(Schema):
    mission: MissionConfig = Field(default_factory=short_mission)
    drones: int = Field(default=3, ge=2, le=4)
    messages: int = Field(default=30, ge=0, le=300)
    dropout: bool = False


class Training(Schema):
    epochs: int = Field(default=4, ge=1, le=20)


class Branch(Schema):
    episode: UUID
    frame: int = Field(ge=0, le=399)
    actions: list[Action] = Field(min_length=1, max_length=6)


class Curriculum(Schema):
    evaluation: UUID
    difficulty: int = Field(default=5, ge=1, le=10)
    pool: Literal['train', 'adaptive_validation'] = 'train'
    preset: Preset = 'village'
    question: str | None = Field(default=None, max_length=32)


def router(studio):
    routes = APIRouter(prefix='/api/research', tags=['Research Lab'])

    def checked(func, *args):
        try:
            return func(*args)
        except (KeyError, FileNotFoundError) as error:
            raise HTTPException(404, 'Research source not found') from error
        except ValueError as error:
            raise HTTPException(409, str(error)) from error

    @routes.get('/providers')
    def providers():
        return dict(providers=availability(), learning=bool(find_spec('torch')), checkpoint=studio.checkpoint.is_file())

    @routes.get('/runs')
    def history():
        return [{key: item[key] for key in ('id', 'kind', 'status', 'created_at')} for item in studio.list()]

    @routes.get('/runs/{key}')
    def status(key: UUID):
        return checked(studio.get, key.hex)

    @routes.post('/runs/{key}/cancel')
    def cancel(key: UUID):
        return checked(studio.cancel, key.hex)

    @routes.post('/evaluation', status_code=202)
    def evaluate(options: Evaluation):
        checked(require_provider, options.provider, options.external_opt_in)
        job = checked(studio.datasets.get, options.dataset.hex)
        if job['status'] != 'completed':
            raise HTTPException(409, 'Choose a completed dataset')
        root = studio.datasets.folder(options.dataset.hex)
        return checked(studio.submit, 'evaluation', lambda update: evaluate_dataset(root, options, update))

    @routes.post('/training', status_code=202)
    def training(options: Training):
        if not find_spec('torch'):
            raise HTTPException(409, 'Install the optional learning extra first.')

        def task(update):
            from packages.agents.research_models import train_models

            return train_models(studio.agents.store, studio.checkpoint, options.epochs, update)

        return checked(studio.submit, 'training', task)

    @routes.post('/mission', status_code=202)
    def mission(options: Mission):
        if options.mode == 'prompted':
            checked(require_provider, options.provider, options.external_opt_in)
        if options.mission.max_steps > 64:
            raise HTTPException(422, 'Research missions support up to 64 actions')
        if options.mode in ('learned', 'vla', 'planner') and not find_spec('torch'):
            raise HTTPException(409, 'Install the optional learning extra first.')
        return checked(studio.submit, 'mission', lambda update: mission_experiment(options, studio.agents.store, studio.checkpoint, update))

    @routes.post('/branch', status_code=202)
    def branch(options: Branch):
        checked(studio.agents.store.meta, options.episode.hex)
        return checked(studio.submit, 'branch', lambda _: branch_episode(studio.agents.store, options.episode.hex, options.frame, options.actions, studio.checkpoint))

    @routes.get('/curriculum')
    def curriculum():
        path = studio.root / 'curriculum.json'
        return dict(history=read_json(path) if path.is_file() else [], frozen_seeds=FROZEN)

    @routes.post('/curriculum', status_code=201)
    def adapt(options: Curriculum):
        result = checked(studio.get, options.evaluation.hex)
        return checked(studio.curriculum, result, options.difficulty, options.pool, options.preset, options.question)

    @routes.post('/cooperation', status_code=202)
    def team(options: Team):
        if options.mission.max_steps > 48:
            raise HTTPException(422, 'Cooperative experiments support up to 48 actions')
        return checked(studio.submit, 'cooperation', lambda update: cooperation(options, update))

    return routes
