import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from threading import RLock
from uuid import uuid4

from packages.datasets.artifacts import json_write, read_json

from .drone import TerraForgeDroneEnv
from .episodes import EpisodeStore, preview, public_transition, transition
from .training import TrainConfig

ROOT = Path(__file__).resolve().parents[2]


class Flight:
    def __init__(self, config):
        self.env = TerraForgeDroneEnv(config, execution='interactive')
        self.obs, self.info = self.env.reset(seed=config.seed)
        self.key = uuid4().hex
        self.paused = self.recording = False
        self.records = []
        self.history = []
        self.initial = self.env.pose()

    def snapshot(self):
        return dict(id=self.key, instruction=self.env.instruction, pose=self.env.pose(), metrics=self.info,
                    images=preview(self.obs), paused=self.paused, recording=self.recording, recorded_steps=len(self.records),
                    trajectory=self.history, initial_pose=self.initial)

    def move(self, action, intervention):
        if self.paused:
            raise ValueError('Resume the mission before sending actions')
        pose, previous = self.env.pose(), self.obs
        self.obs, reward, terminated, truncated, self.info = self.env.step(action)
        row = transition(len(self.history), action, previous, pose, self.obs, self.env.pose(), reward, self.info,
                         terminated, truncated, intervention)
        self.history.append(public_transition(row))
        if self.recording:
            self.records.append(row | {'index': len(self.records)})
        return self.snapshot()


class AgentStudio:
    def __init__(self, path=None):
        self.path = path
        self.lock = RLock()
        self.flights = {}
        self.processes = {}

    def start(self):
        self.store = EpisodeStore(self.path)
        self.runs = self.store.root / 'runs'
        self.runs.mkdir(exist_ok=True)
        for folder in self.runs.glob('*/run.json'):
            state = read_json(folder)
            if state['status'] in ('queued', 'running'):
                json_write(folder, state | {'status': 'stopped', 'error': 'Training was interrupted by an API restart.'})

    def open(self, config):
        with self.lock:
            if len(self.flights) >= 16:
                raise ValueError('Sixteen live flights are open. Close an old session to create a new mission.')
            flight = Flight(config)
            self.flights[flight.key] = flight
            return flight.snapshot() | {'world': flight.env.world.model_dump(mode='json')}

    def close_flight(self, key):
        with self.lock:
            self.flights.pop(key).env.close()

    def run(self, key):
        with self.lock:
            root = self.runs / key
            state = read_json(root / 'run.json')
            process = self.processes.get(key)
            if process is not None and process.poll() is not None:
                self.processes.pop(key)
                if state['status'] in ('queued', 'running'):
                    state = state | {'status': 'failed', 'error': f'Training process exited with code {process.returncode}. See the log.'}
                    json_write(root / 'run.json', state)
            if (root / 'stop').exists() and state['status'] in ('queued', 'running'):
                state['status'] = 'stopping'
            return state

    def _available(self):
        if any(self.run(path.name)['status'] in ('queued', 'running', 'stopping') for path in self.runs.iterdir() if (path / 'run.json').is_file()):
            raise ValueError('Stop the current run or wait for it to finish. One training process can run at a time.')

    def _launch(self, folder):
        try:
            with (folder / 'training.log').open('ab') as log:
                self.processes[folder.name] = subprocess.Popen(
                    [sys.executable, '-u', '-m', 'packages.agents.train', str(folder)], cwd=ROOT, stdout=log, stderr=log,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0,
                )
        except OSError as error:
            path = folder / 'run.json'
            json_write(path, read_json(path) | {'status': 'failed', 'error': str(error)})

    def start_run(self, config: TrainConfig, parent=None):
        with self.lock:
            self._available()
            if config.algorithm == 'evaluate' and not parent:
                raise ValueError('Select a saved training checkpoint to evaluate')
            identifier = uuid4().hex
            root = self.runs / identifier
            root.mkdir()
            json_write(root / 'run.json', dict(id=identifier, config=config.model_dump(mode='json'), status='queued',
                      checkpoint=None, parent=parent, error=None, created_at=datetime.now(timezone.utc).isoformat()))
            self._launch(root)
            return self.run(identifier)

    def stop_run(self, key):
        with self.lock:
            state = self.run(key)
            if state['status'] not in ('queued', 'running', 'stopping'):
                raise ValueError('Only an active training run can stop')
            (self.runs / key / 'stop').touch()
            return self.run(key)

    def resume_run(self, key):
        with self.lock:
            self._available()
            state = self.run(key)
            if state['config']['algorithm'] not in ('bc', 'ppo') or state['status'] not in ('completed', 'failed', 'stopped'):
                raise ValueError('Select a stopped or completed BC or PPO run')
            root = self.runs / key
            (root / 'stop').unlink(missing_ok=True)
            json_write(root / 'run.json', state | {'status': 'queued', 'error': None})
            self._launch(root)
            return self.run(key)

    def evaluate_run(self, key):
        existing = self.run(key)
        if not existing['checkpoint'] or existing['status'] in ('queued', 'running', 'stopping'):
            raise ValueError('A finished checkpoint is required for evaluation')
        config = TrainConfig.model_validate(existing['config'] | {'algorithm': 'evaluate'})
        return self.start_run(config, parent=key)

    def close(self):
        with self.lock:
            for flight in self.flights.values():
                flight.env.close()
            for key, process in self.processes.items():
                if process.poll() is None:
                    (self.runs / key / 'stop').touch()
                    try:
                        process.wait(timeout=12)
                    except subprocess.TimeoutExpired:
                        process.terminate()
