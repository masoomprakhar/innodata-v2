from collections import Counter, defaultdict
from math import sqrt
from time import monotonic
from types import SimpleNamespace
from uuid import UUID

from packages.agents.drone import MissionConfig
from packages.agents.research import mission_experiment
from packages.datasets.artifacts import read_json

LABELS = {'human': 'Human recording', 'random': 'Random', 'sweep': 'Fixed sweep', 'frontier': 'Frontier',
          'bc': 'Behaviour cloning', 'ppo': 'PPO', 'prompted': 'Prompted VLM', 'vla': 'VLA-lite', 'planner': 'World-model planner'}


def benchmark(studio, config, update):
    store = studio.agents.store
    human = None
    if 'human' in config.agents:
        if config.human_episode is None:
            raise ValueError('Choose a complete human recording with the same mission configuration')
        key = config.human_episode.hex
        meta = store.meta(key)
        expected = MissionConfig.model_validate(meta['config'])
        if (meta['source'] != 'human' or meta.get('action_prefix') or expected != config.mission or meta['world_seed'] != config.mission.seed
                or meta['metrics']['outcome'] == 'in_progress' or meta['metrics']['steps'] != meta['steps']):
            raise ValueError('The human recording must start at reset, finish the mission, and match the full selected configuration')
        human = [row['action'] for row in store.rows(key)]
    results = []
    for index, method in enumerate(config.agents):
        started = monotonic()
        mode = 'learned' if method in ('bc', 'ppo') else method if method in ('planner', 'vla', 'prompted') else 'heuristic'
        key = config.checkpoints.get(method)
        if method in ('bc', 'ppo'):
            if not key:
                raise ValueError(f'Choose a {LABELS[method]} checkpoint')
            run = studio.agents.run(key.hex)
            if run['config']['algorithm'] != method or not run['checkpoint']:
                raise ValueError(f'Checkpoint does not match {LABELS[method]}')
        options = SimpleNamespace(mode=mode, mission=config.mission, policy=key, horizon=2, provider=config.provider,
                                  max_requests=config.max_requests, max_tokens=512, external_opt_in=config.external_opt_in)
        result = mission_experiment(options, store, studio.checkpoint, lambda **_: update(progress=index, total=len(config.agents)),
                                    baseline=method if method in ('random', 'sweep', 'frontier') else 'frontier',
                                    actions=human if method == 'human' else None, source='benchmark')
        trace = read_json(store.file(result['episode'], 'trajectory.json'))
        initial = result['initial']
        if results and initial != results[0]['initial']:
            raise ValueError('Starting observations differ across controllers')
        results.append(dict(agent=method, label=LABELS[method], episode=result['episode'], initial=initial,
                            metrics=result['metrics'], trajectory=trace, memory=result['memory'], visual=result['visual'],
                            elapsed_ms=round((monotonic() - started) * 1000),
                            decisions=[item.get('decision') for item in result['trace']], checkpoint=str(key) if key else None))
        update(progress=index + 1, total=len(config.agents))
    return dict(schema_version='5.0', mission=config.mission.model_dump(mode='json'), agents=results, recorded=True)


def wilson(successes, count):
    if count == 0:
        return None
    p = successes / count
    scale = 1 + 3.8416 / count
    center = (p + 1.9208 / count) / scale
    radius = 1.96 * sqrt(p * (1 - p) / count + .9604 / count**2) / scale
    return [max(0., center - radius), min(1., center + radius)]


def visual_statistics(rows):
    groups = defaultdict(lambda: [0, 0])
    confusion = Counter()
    confidence = defaultdict(list)
    for row in rows:
        correct = int(row['correct'])
        for key in ('category', 'difficulty', 'split', 'preset', 'weather', 'visibility'):
            value = row.get(key)
            if value is not None:
                groups[key, str(value)][0] += correct
                groups[key, str(value)][1] += 1
        truth, prediction = str(row.get('expected', '')).lower(), str(row.get('prediction', '')).lower()
        if truth in ('yes', 'no') and prediction in ('yes', 'no'):
            confusion[f'{truth}/{prediction}'] += 1
        guess = row.get('confidence')
        if guess is not None and row.get('status') == 'scored':
            confidence[min(4, int(guess * 5))].append((guess, correct))
    intervals = [dict(group=group, value=value, sample_count=count, accuracy=success / count, interval=wilson(success, count))
                 for (group, value), (success, count) in sorted(groups.items())]
    bins = [dict(bucket=key, count=len(values), confidence=sum(item[0] for item in values) / len(values),
                 accuracy=sum(item[1] for item in values) / len(values)) for key, values in sorted(confidence.items())]
    total_scored = sum(item['count'] for item in bins)
    fp, fn = confusion['no/yes'], confusion['yes/no']
    negatives, positives = fp + confusion['no/no'], fn + confusion['yes/yes']
    count = len(rows)
    success = sum(row['correct'] for row in rows)
    return dict(sample_count=count, accuracy=success / count if count else None, interval=wilson(success, count), groups=intervals,
                confusion=dict(confusion), false_positive_rate=fp / negatives if negatives else None,
                false_negative_rate=fn / positives if positives else None, calibration=bins,
                ece=sum(item['count'] * abs(item['accuracy'] - item['confidence']) for item in bins) / total_scored if total_scored else None)


def project_dataset(run, datasets):
    result = run['result']
    key = result.get('dataset')
    if not key:
        return result['items']
    root = datasets.folder(UUID(key).hex)
    if not (root / 'annotations/provenance.json').is_file():
        return result['items']
    provenance = read_json(root / 'annotations/provenance.json')
    environments = {item['id']: item for item in provenance['environments']}
    frames = {item['id']: environments[item['environment']] for item in read_json(root / 'observations.json')}
    return [row | {key: frames[row['frame_ids'][0]].get(key) for key in ('preset', 'weather')} |
            {'visibility': {'rain': 'reduced', 'haze': 'low', 'clear': 'high'}.get(frames[row['frame_ids'][0]].get('weather'))}
            for row in result['items']]
