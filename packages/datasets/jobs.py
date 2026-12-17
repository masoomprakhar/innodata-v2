import os
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import datetime, timezone
from pathlib import Path
from threading import Event, RLock
from uuid import uuid4

from packages.simulation.engine import Simulation
from packages.simulation.schema import ParameterPatch, Parameters, WorldConfig
from packages.task_factory.questions import generate_questions
from packages.task_factory.schema import DatasetConfig

from .artifacts import FOLDERS, export, json_write, public_frame, read_json, write_frame
from .planning import plan_environments
from .renderer import Cancelled, Renderer

ACTIVE = {'queued', 'running', 'cancelling'}
WEATHER = {'clear': (0.04, 0, 15), 'haze': (0.75, 0, 16), 'rain': (0.42, 0.72, 11)}


def now():
    return datetime.now(timezone.utc).isoformat()


class JobManager:
    def __init__(self, path=None, renderer=Renderer):
        self.path = Path(path or os.environ.get('TERRAFORGE_DATASETS_DIR', 'terraforge-datasets')).resolve()
        self.renderer = renderer
        self.jobs = {}
        self.events = {}
        self.lock = RLock()
        self.pool = None

    def start(self):
        self.path.mkdir(parents=True, exist_ok=True)
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix='terraforge-capture')
        for path in self.path.glob('*/job.json'):
            job = read_json(path)
            if job['status'] in ACTIVE:
                job.update(status='cancelled', stage='Interrupted', error='The API restarted. Resume to continue from the saved frames.')
                json_write(path, job)
            self.jobs[job['id']] = job

    def close(self):
        with self.lock:
            for event in self.events.values():
                event.set()
        self.pool.shutdown(wait=True)

    def folder(self, key):
        return self.path / key / 'dataset'

    def list(self):
        with self.lock:
            return [job.copy() for job in reversed(list(self.jobs.values()))]

    def get(self, key):
        with self.lock:
            return self.jobs[key].copy()

    def _status(self, key, **values):
        with self.lock:
            updated = self.jobs[key] | values | {'updated_at': now()}
            json_write(self.path / key / 'job.json', updated)
            self.jobs[key] = updated

    def _enqueue(self, key):
        event = Event()
        self.events[key] = event
        self.pool.submit(self._run, key, event)

    def _check_capacity(self):
        if sum(job['status'] in ACTIVE for job in self.jobs.values()) >= 4:
            raise ValueError('The renderer has one active slot and three queued slots. Wait for a job to finish.')

    def create(self, config):
        with self.lock:
            self._check_capacity()
            key = uuid4().hex
            self.folder(key).mkdir(parents=True)
            self.jobs[key] = dict(id=key, status='queued', stage='Queued', config=config.model_dump(), completed_frames=0,
                                  total_frames=config.frames, estimated_bytes=config.estimated_bytes,
                                  latest_frame=None, error=None, statistics=None, created_at=now())
            self._status(key)
            self._enqueue(key)
            return self.get(key)

    def cancel(self, key):
        with self.lock:
            job = self.get(key)
            if job['status'] not in ACTIVE:
                raise ValueError('Only an active job can be cancelled')
            self.events[key].set()
            self._status(key, status='cancelling', stage='Stopping renderer')
            return self.get(key)

    def resume(self, key):
        with self.lock:
            job = self.get(key)
            if job['status'] not in {'cancelled', 'failed'}:
                raise ValueError('Only an interrupted or failed job can be resumed')
            self._check_capacity()
            self._status(key, status='queued', stage='Queued to resume', error=None)
            self._enqueue(key)
            return self.get(key)

    def frames(self, key):
        root = self.folder(key)
        summary = root / 'observations.json'
        if self.get(key)['status'] == 'completed':
            return read_json(summary)
        return [public_frame(read_json(path)) for path in sorted((root / 'annotations').glob('obs-*.json'))]

    def _run(self, key, cancel):
        try:
            self._generate(key, cancel)
        except Cancelled:
            self._status(key, status='cancelled', stage='Paused')
        except Exception as error:
            # Keep actionable worker details without exposing an unbounded error response.
            self._status(key, status='failed', stage='Failed', error=str(error)[:2500])
        finally:
            with self.lock:
                if self.events.get(key) is cancel:
                    del self.events[key]

    def _generate(self, key, cancel):
        config = DatasetConfig.model_validate(self.get(key)['config'])
        root = self.folder(key)
        for folder in FOLDERS:
            (root / folder).mkdir(exist_ok=True)
        planned = plan_environments(config)
        frames = []

        def check():
            if cancel.is_set():
                raise Cancelled
            size = sum(path.stat().st_size for path in root.rglob('*') if path.is_file())
            if size > config.storage_limit_mb * 1024**2:
                raise ValueError('The output reached this job’s storage limit')

        check()
        self._status(key, status='running', stage='Capturing observations')
        with ExitStack() as resources:
            worker = None
            for index, environment in enumerate(planned, 1):
                fog, rain, hour = WEATHER[environment['weather']]
                params = config.scenario_parameters or Parameters(rain=rain, fog=fog, hour=hour)
                simulation = Simulation(WorldConfig(preset=environment['preset'], seed=environment['seed'],
                                                    parameters=params.model_copy(update={'water_level': 0})))
                baseline = simulation.snapshot()
                simulation.patch(ParameterPatch(water_level=params.water_level if config.scenario_parameters else 4.8 + (environment['seed'] % 31) / 10))
                if config.scenario_elapsed is None:
                    simulation.step(60)
                else:
                    simulation.step(config.scenario_elapsed / params.speed)
                flooded = simulation.snapshot()
                for ordinal in range(config.observations):
                    check()
                    frame_id = f'obs-{index:03}-{ordinal + 1:03}'
                    checkpoint = root / 'annotations' / f'{frame_id}.json'
                    if checkpoint.is_file():
                        frame = read_json(checkpoint)
                    else:
                        if worker is None:
                            worker = resources.enter_context(self.renderer(cancel, root.parent / 'capture.log'))
                        pair = ordinal // 2
                        single_snapshot = config.scenario_elapsed is not None and config.observations == 1
                        world = flooded if single_snapshot or ordinal % 2 else baseline
                        payload = dict(world=world.model_dump(mode='json'), view=config.viewpoints[pair % len(config.viewpoints)],
                                       angle=(index + pair) % 8, width=config.resolution, height=config.height)
                        result = worker.frame(payload)
                        metadata = dict(id=frame_id, environment=environment['id'], ordinal=ordinal, split=environment['split'])
                        previous = frames[-1]['id'] if ordinal % 2 else None
                        frame = write_frame(root, metadata, world, result, config.resolution, config.height, previous)
                    frames.append(frame)
                    self._status(key, completed_frames=len(frames), latest_frame=frame_id)
        check()
        self._status(key, stage='Verifying questions and writing exports')
        questions, truth = generate_questions(frames, config)
        stats = export(root, config, planned, frames, questions, truth, check)
        check()
        self._status(key, status='completed', stage='Complete', statistics=stats)
