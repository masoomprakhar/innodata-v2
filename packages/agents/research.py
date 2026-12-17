import base64
import json
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from io import BytesIO
from random import Random
from threading import Event, RLock
from time import monotonic
from uuid import uuid4

import numpy as np
from PIL import Image, ImageDraw

from packages.datasets.artifacts import json_write, jsonl_read, read_json
from packages.datasets.renderer import Cancelled
from packages.evaluation.scoring import score, summarize
from packages.simulation.schema import Parameters, WorldConfig
from packages.task_factory.schema import DatasetConfig, Split

from .baselines import Baseline
from .drone import Action, MissionConfig, TerraForgeDroneEnv
from .episodes import png, preview, public_transition, transition
from .providers import (
    Budget,
    Decision,
    InferenceError,
    Prediction,
    heuristic_answer,
    invoke,
    require_provider,
)

FROZEN = tuple(range(3900000001, 3900000017, 7))
CATEGORIES = {'counting': 'counting', 'localization': 'occlusion', 'segmentation': 'occlusion', 'spatial': 'spatial',
              'multi_view': 'duplicate_counting', 'tracking': 'duplicate_counting', 'uncertainty': 'overconfidence',
              'active_perception': 'exploration', 'temporal': 'temporal', 'change': 'temporal'}


def evidence_images(root, question):
    data = []
    for i, key in enumerate(question['frame_ids']):
        with Image.open(root / 'images' / f'{key}.png') as frame:
            image = frame.convert('RGB')
        if i == 0:
            draw = ImageDraw.Draw(image)
            for region in question['context'].get('regions', []):
                draw.rectangle(region['box'], outline='#ffbd57', width=2)
                draw.text(region['box'][:2], region['label'], fill='#ffe080', stroke_width=1, stroke_fill='#251c1c')
        stream = BytesIO()
        image.save(stream, 'PNG')
        data.append(base64.b64encode(stream.getvalue()).decode())
    return data


def evaluate_dataset(root, options, update):
    require_provider(options.provider, options.external_opt_in)
    public = jsonl_read(root / 'questions.jsonl')
    requested = [row for row in public if not options.question or row['id'] == options.question]
    if not requested:
        raise ValueError('Question not found in this dataset')
    if len(requested) > options.max_requests:
        raise ValueError(f'This selection has {len(requested)} questions. Raise the request budget or choose a single question.')
    budget = Budget(options.max_requests, options.max_tokens)
    truths = {row['id']: row for row in jsonl_read(root / 'ground_truth.jsonl')}
    outcomes = []
    for row in requested:
        started = monotonic()
        images = evidence_images(root, row)
        report = {}
        try:
            if options.provider == 'heuristic':
                result = heuristic_answer(row, images)
            else:
                context = {key: value for key, value in row['context'].items() if key != 'regions'}
                prompt = (f"Use the supplied frames in order A, B. {row['question']}\n"
                          f"Answer format: {row['accepted_format']}. Provide the answer as a string and a confidence from 0 to 1. "
                          f'Use insufficient evidence when appropriate. Supplied context: {json.dumps(context)}')
                result, report = invoke(options.provider, prompt, images, Prediction, budget, options.external_opt_in)
            record = score(result.answer, truths[row['id']], result.confidence)
            failure = None if record['correct'] else 'overconfidence' if result.confidence >= .85 else CATEGORIES.get(row['category'], row['category'])
            if record['status'] != 'scored':
                failure = record['status']
            row_result = dict(prediction=result.answer, confidence=result.confidence, failure=failure, **record)
        except InferenceError as error:
            row_result = score(None, truths[row['id']]) | dict(prediction=None, confidence=None, failure='provider_error', error=str(error))
        outcomes.append(dict(id=row['id'], question=row['question'], split=row['split'], category=row['category'], difficulty=row['difficulty'],
                             frame_ids=row['frame_ids'], expected=truths[row['id']]['answer'],
                             latency_ms=report.get('latency_ms', round((monotonic() - started) * 1000, 1)),
                             tokens=report.get('tokens'), estimated_cost_usd=report.get('estimated_cost_usd'), **row_result))
        update(progress=len(outcomes), total=len(requested))
    costs = [row['estimated_cost_usd'] for row in outcomes if row['estimated_cost_usd'] is not None]
    return dict(dataset=options.dataset.hex, provider=options.provider, kind='heuristic' if options.provider == 'heuristic' else 'model', items=outcomes,
                summary=summarize(outcomes), requests=budget.spent, estimated_cost_usd=sum(costs) if costs else None)


def projected_cells(observation, pose):
    depth = observation['depth'][::4, ::4, 0]
    row, col = np.mgrid[:depth.shape[0], :depth.shape[1]]
    focal = observation['depth'].shape[0] / (2 * np.tan(np.deg2rad(pose['fov']) / 2))
    x = (col * 4 + .5 - observation['depth'].shape[1] / 2) / focal
    y = (observation['depth'].shape[0] / 2 - row * 4 - .5) / focal
    camera = np.array(pose['camera_to_world']).reshape(4, 4, order='F')
    points = np.stack([x * depth, y * depth, -depth, np.ones_like(depth)], -1) @ camera.T
    coords = np.floor(points[depth > 0][:, [0, 2]] / 24).astype(int)
    return set(map(tuple, coords.tolist()))


class SpatialMemory:
    def __init__(self):
        self.cells = {}
        self.sites = {}
        self.visits = []
        self.poses = []

    def observe(self, obs, pose, time):
        self.visits.append(pose['position'])
        self.poses.append(dict(position=pose['position'], timestamp=time))
        for cell in projected_cells(obs, pose):
            entry = self.cells.setdefault(cell, dict(x=cell[0], z=cell[1], seen=0, assessed=False))
            entry.update(seen=entry['seen'] + 1, timestamp=time, uncertainty=1 / (entry['seen'] + 1))

    def mark(self, obs, pose, time):
        mid = obs['depth'][22:26, 30:34, 0]
        short = mid[mid > 0]
        if not short.size:
            return
        matrix = np.array(pose['camera_to_world']).reshape(4, 4, order='F')
        point = (matrix @ [0, 0, -float(np.median(short)), 1])[:3]
        key = tuple(np.floor(point[[0, 2]] / 24).astype(int))
        x, z = (int(axis) for axis in key)
        nearby = next((entry for entry in self.sites.values() if np.linalg.norm(np.asarray(entry['position']) - point) < 18), None)
        if nearby is None:
            self.sites[x, z] = dict(position=point.tolist(), timestamp=time, uncertainty=.5)
        else:
            nearby.update(timestamp=time, uncertainty=nearby['uncertainty'] * .7)
        if key in self.cells:
            self.cells[key]['assessed'] = True

    def public(self):
        return dict(cells=list(self.cells.values()), sites=list(self.sites.values()), visited=self.poses)


def mission_experiment(options, store, checkpoint, update, *, baseline='frontier', actions=None, source='research'):
    if options.mode == 'prompted':
        require_provider(options.provider, options.external_opt_in)
    if options.mode == 'prompted' and options.provider == 'heuristic':
        raise ValueError('Select the heuristic flight mode to evaluate a rule-based controller.')
    env = TerraForgeDroneEnv(options.mission)
    obs, _ = env.reset(seed=options.mission.seed)
    memory = SpatialMemory()
    archive = []
    trace = []
    rows = []
    budget = Budget(options.max_requests, options.max_tokens)
    controller = Baseline(baseline, options.mission.seed, options.mission.max_steps)
    initial = dict(pose=env.pose(), observation=preview(obs)) if source == 'benchmark' else None
    if options.mode in ('planner', 'vla'):
        from .research_models import load_models, rank_actions, target_latent

        models = load_models(checkpoint)
    if options.mode == 'learned':
        import torch

        from .models import BehaviourPolicy

        torch.set_num_threads(2)
        directory = store.root / 'runs' / options.policy.hex if options.policy else None
        if directory and (directory / 'policy.pt').is_file():
            bc = BehaviourPolicy().eval()
            bc.load_state_dict(torch.load(directory / 'policy.pt', map_location='cpu', weights_only=True)['model'])
            prediction = bc.predict
        elif directory and (directory / 'policy.zip').is_file():
            from stable_baselines3 import PPO

            ppo = PPO.load(directory / 'policy.zip', device='cpu')

            def prediction(view):
                return ppo.predict(view, deterministic=True)[0].item()
        else:
            raise ValueError('Select a saved Step 3 BC or PPO checkpoint')
    for index in range(options.mission.max_steps):
        pose = env.pose()
        memory.observe(obs, pose, index)
        archive.append(obs)
        candidates = []
        note = {}
        if options.mode == 'planner':
            ready = len(memory.sites) >= options.mission.required_assessments and len(memory.cells) >= options.mission.required_cells
            candidates = rank_actions(models[0], obs, options.horizon, can_finish=ready)
            action = Action[candidates[0]['action']]
        elif options.mode == 'vla':
            import torch

            with torch.inference_mode():
                action = Action(models[1](archive[-4:], env.instruction)[-1].argmax().item())
        elif options.mode == 'learned':
            action = Action(prediction(obs))
        elif options.mode == 'prompted':
            prompt = (f'{env.instruction} Select one of {list(Action.__members__)}. Use the recent images in chronological order. '
                      f'Use zero-based evidence indices. Explore if evidence is insufficient. Sensor vector: {obs["sensors"].tolist()}. '
                      f'Recent estimated map cells: {list(memory.cells.values())[-12:]}.')
            try:
                frames = [png(item['rgb']) for item in archive[-3:]]
                decision, note = invoke(options.provider, prompt, frames, Decision, budget, options.external_opt_in)
                action = decision.validated_action(len(frames))
                if action == Action.FINISH_MISSION and (not decision.evidence_frames or decision.confidence < .5):
                    action = Action.ROTATE_RIGHT
                    note['intervention'] = 'Collect another viewpoint before finishing'
                note['decision'] = decision.model_dump()
            except (InferenceError, ValueError) as error:
                action = Action.ROTATE_RIGHT
                note['intervention'] = str(error)
                if budget.spent >= budget.requests:
                    raise InferenceError('Mission stopped after exhausting its model-request budget') from None
        elif actions is not None:
            action = Action(actions[index])
        else:
            action = controller(obs)
        if source != 'benchmark' and index == options.mission.max_steps - 1 and action != Action.FINISH_MISSION:
            action = Action.FINISH_MISSION
            if candidates:
                candidates = []
            note['intervention'] = 'Episode action budget reached'
        nxt, reward, terminal, truncated, info = env.step(action)
        if action == Action.MARK_ASSESSED:
            memory.mark(nxt, env.pose(), index + 1)
        row = transition(index, action, obs, pose, nxt, env.pose(), reward, info, terminal, truncated)
        rows.append(row)
        actual = dict(reward=reward, information=info['reward_breakdown']['information'], energy_percent=-100 * (nxt['sensors'][12] - obs['sensors'][12]).item())
        if candidates:
            embedding = target_latent(nxt).flatten().numpy()
            actual['latent_mse'] = float(np.mean((embedding - np.asarray(candidates[0]['embedding'])) ** 2))
        trace.append(dict(step=index, action=action.name, candidates=candidates, actual=actual, **note))
        obs = nxt
        update(progress=index + 1, total=options.mission.max_steps)
        if terminal or truncated:
            break
    visual = None
    if source == 'benchmark':
        question = 'Is any water visible in the final camera image? Reply yes or no.'
        expected = 'yes' if env.frame.visible_water else 'no'
        if options.mode == 'prompted' and budget.spent < budget.requests:
            try:
                reply, _ = invoke(options.provider, question, [png(obs['rgb'])], Prediction, budget, options.external_opt_in)
            except InferenceError:
                reply = None
            label = 'vision-language model'
        elif options.mode == 'heuristic' and actions is None:
            reply = heuristic_answer({'template': 'water_present', 'category': 'classification'}, [png(obs['rgb'])])
            label = 'RGB heuristic probe'
        else:
            reply, label = None, None
        if reply is not None:
            visual = dict(question=question, prediction=reply.answer, expected=expected, confidence=reply.confidence, method=label,
                          correct=score(reply.answer, {'answer': expected, 'format': 'text'})['correct'])
    episode = store.save(env, rows, source, options.mode)
    env.close()
    return dict(mode=options.mode, metrics=info, memory=memory.public(), trace=trace, episode=episode['id'], initial=initial, visual=visual)


def branch_episode(store, key, index, actions, checkpoint):
    meta = store.meta(key)
    rows = store.rows(key)
    if not 0 <= index < len(rows):
        raise ValueError('Select a recorded step before the end of the episode')
    env = TerraForgeDroneEnv(MissionConfig.model_validate(meta['config']))
    env.reset(seed=meta['world_seed'])
    for action in [*meta.get('action_prefix', []), *[row['action'] for row in rows[:index]]]:
        env.step(action)
    if not np.allclose(env.pose()['position'], json.loads(rows[index]['pose'])['position']) or env.observation['rgb'].tobytes() != rows[index]['previous']['rgb']:
        raise ValueError('This recording lacks the preceding state required to reproduce the branch')
    snapshot = env.snapshot()
    predictions = []
    if checkpoint.is_file():
        import torch

        from .research_models import load_models, visual_tensor

        model, _ = load_models(checkpoint)
        with torch.inference_mode():
            hidden = model.visual(visual_tensor(env.observation))
            for action in actions:
                hidden, latent, estimate = model.advance(hidden, torch.tensor([action]))
                predictions.append(dict(action=Action(action).name, information=estimate[0, 0].item(), reward=estimate[0, 1].item() * 10,
                                        embedding=latent[0].tolist()))

    def execute(sequence, forecasts=()):
        env.restore(snapshot)
        trajectory = []
        for i, action in enumerate(sequence):
            if env.outcome != 'in_progress':
                break
            old, pose = env.observation, env.pose()
            next_obs, reward, done, truncated, info = env.step(action)
            trajectory.append(public_transition(transition(i, action, old, pose, next_obs, env.pose(), reward, info, done, truncated)))
            if i < len(forecasts):
                from .research_models import target_latent

                actual_embedding = target_latent(next_obs).flatten().numpy()
                forecasts[i].update(verified_reward=reward, error_mse=float(np.mean((actual_embedding - forecasts[i]['embedding']) ** 2)))
        return dict(trajectory=trajectory, observation=preview(env.observation), metrics=env.diagnostics())

    actual = execute([row['action'] for row in rows[index:index + len(actions)]])
    alternative = execute(actions, predictions)
    env.close()
    return dict(actual=actual, alternative=alternative, predictions=predictions[:len(alternative['trajectory'])],
                coverage_difference=alternative['metrics']['coverage'] - actual['metrics']['coverage'],
                reward_difference=alternative['metrics']['total_reward'] - actual['metrics']['total_reward'])


def cooperation(options, update):
    envs = [TerraForgeDroneEnv(options.mission) for _ in range(options.drones)]
    try:
        for i, env in enumerate(envs):
            env.reset(seed=options.mission.seed)
            env.position[2] -= i * 48
            env.origin = env.position.copy()
            env.observation = env._observe()
            env.discovered = env.frame.cells.copy()
        shared = set()
        contributed = [set() for _ in envs]
        messages = 0
        history = []
        controllers = [Baseline('sweep', options.mission.seed + i, options.mission.max_steps) for i in range(len(envs))]
        for step in range(options.mission.max_steps):
            for i, env in enumerate(envs):
                if env.outcome != 'in_progress' or (options.dropout and i == len(envs) - 1 and step >= options.mission.max_steps // 2):
                    continue
                action = controllers[i](env.observation)
                lane_center = 110 - i * 48
                off_lane = abs(env.pose()['position'][2] - lane_center) > 45
                if action == Action.MOVE_FORWARD and (off_lane or len(contributed[i] & shared) > 10) and (step + i) % 5 == 0:
                    action = Action.ROTATE_LEFT if i % 2 else Action.ROTATE_RIGHT
                env.step(action)
                cells = projected_cells(env.observation, env.pose())
                contributed[i].update(cells)
                share = sorted(cells - shared)[:max(0, min(5, options.messages - messages))]
                shared.update(share)
                messages += len(share)
            union = set().union(*contributed)
            overlaps = sum(map(len, contributed)) - len(union)
            history.append(dict(step=step + 1, shared=len(shared), observed=len(union), overlap=overlaps, sent=messages))
            update(progress=step + 1, total=options.mission.max_steps)
        return dict(history=history, shared=[list(cell) for cell in sorted(shared)], drones=[dict(id=i + 1, region=f'start lane {i + 1}',
                    position=env.pose()['position'], observed=len(contributed[i]), status='dropped' if options.dropout and i == len(envs) - 1 else env.outcome) for i, env in enumerate(envs)])
    finally:
        for env in envs:
            env.close()


class ResearchStudio:
    def __init__(self, agents, datasets):
        self.agents, self.datasets = agents, datasets
        self.lock = RLock()

    def start(self):
        self.root = self.agents.store.root / 'research'
        self.root.mkdir(exist_ok=True)
        self.checkpoint = self.root / 'models.pt'
        for path in self.root.glob('run-*.json'):
            run = read_json(path)
            if run['status'] == 'running':
                json_write(path, run | dict(status='failed', error='Interrupted by API restart'))
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix='research')
        self.events = {}

    def close(self):
        with self.lock:
            for token in self.events.values():
                token.set()
        self.pool.shutdown(wait=True, cancel_futures=True)

    def cancel(self, key):
        with self.lock:
            self.get(key)
            if key not in self.events:
                raise ValueError('Only an active research run can be stopped')
            self.events[key].set()
            return self.get(key)

    def get(self, key):
        with self.lock:
            return read_json(self.root / f'run-{key}.json')

    def list(self):
        with self.lock:
            return sorted((read_json(path) for path in self.root.glob('run-*.json')), key=lambda item: item['created_at'], reverse=True)

    def submit(self, kind, process):
        with self.lock:
            if any(run['status'] == 'running' for run in self.list()):
                raise ValueError('Wait for the current research job to finish')
            key = uuid4().hex
            path = self.root / f'run-{key}.json'
            run = dict(id=key, kind=kind, status='running', created_at=datetime.now(timezone.utc).isoformat(), progress=0)
            json_write(path, run)
            token = self.events[key] = Event()

            def update(**changes):
                with self.lock:
                    updated = run | changes
                    json_write(path, updated)
                    run.update(changes)

            def execute():
                def progress(**changes):
                    if token.is_set():
                        raise Cancelled
                    update(**changes)

                try:
                    result = process(progress)
                    progress(status='completed', result=result)
                except Cancelled:
                    update(status='cancelled')
                except (ValueError, InferenceError, ImportError) as error:
                    update(status='failed', error=str(error)[:800])
                except Exception as error:
                    update(status='failed', error=f'Research job failed ({type(error).__name__})')
                finally:
                    with self.lock:
                        self.events.pop(key, None)

            self.pool.submit(execute)
            return dict(run)

    def curriculum(self, evaluation, difficulty, pool, preset, question=None):
        if evaluation['kind'] != 'evaluation' or evaluation['status'] != 'completed':
            raise ValueError('Select a completed visual evaluation')
        eligible = [item for item in evaluation['result']['items'] if item['split'] != 'test' and (question is None or item['id'] == question)]
        failures = [item for item in eligible if item['failure'] not in (None, 'provider_error', 'malformed')]
        if not failures:
            raise ValueError('No measured training or validation failures can be used for adaptation')
        categories = Counter(item['category'] for item in failures)
        target = categories.most_common(1)[0][0]
        weakness = Counter(item['failure'] for item in failures if item['category'] == target).most_common(1)[0][0]
        if weakness == 'missing':
            weakness = f'{target} abstention'
        history_path = self.root / 'curriculum.json'
        with self.lock:
            history = read_json(history_path) if history_path.is_file() else []
            offset = 1_000_000_000 if pool == 'train' else 2_000_000_000
            rng = Random(f'{evaluation["id"]}-{len(history)}')
            occupied = {item['seed'] for item in history}
            seed = offset + rng.randrange(1_000_000_000)
            while seed in occupied:
                seed = offset + rng.randrange(1_000_000_000)
            scale = difficulty / 10
            dense = target in ('counting', 'classification', 'localization', 'multi_view', 'tracking')
            low_visibility = target in ('segmentation', 'uncertainty', 'spatial', 'localization')
            world = WorldConfig(preset=preset, seed=seed, parameters=Parameters(water_level=3 + 7 * scale,
                                fog=.1 + (.65 if low_visibility else .35) * scale,
                                density=.35 + (.65 if dense else .3) * scale, rain=.3 * scale, hour=15 - 3 * scale))
            flight = MissionConfig(seed=seed, preset=preset, water_level=world.parameters.water_level, noise=.15 + scale * .7,
                                   fov=78 - scale * 32, max_steps=round(48 - scale * 26), required_cells=round(16 + scale * 42))
            config = DatasetConfig(name=f'Curriculum {target} · {difficulty}', environments=1, observations=6, questions=3,
                                   seed=seed, presets=[preset], categories=[target], viewpoints=['orbit', 'drone', 'satellite'],
                                   scenario_parameters=world.parameters, curriculum_pool=pool,
                                   splits=Split(train=0, validation=100) if pool == 'adaptive_validation' else Split())
            job = self.datasets.create(config)
            entry = dict(difficulty=difficulty, pool=pool, seed=seed, failure=weakness, category=target,
                         evidence=len(failures), world=world.model_dump(), mission=flight.model_dump(),
                         dataset=job['id'], source=evaluation['id'], observed_accuracy=sum(item['correct'] for item in eligible) / len(eligible))
            json_write(history_path, [*history, entry])
            return entry
