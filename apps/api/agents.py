from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from packages.agents.drone import Action, MissionConfig
from packages.agents.training import TrainConfig
from packages.datasets.artifacts import read_json


class Move(BaseModel):
    action: Action
    intervention: bool = False


def router(studio):
    routes = APIRouter(prefix='/api/agents', tags=['Agent Training'])

    def call(function, *args):
        try:
            return function(*args)
        except (KeyError, FileNotFoundError, IndexError) as error:
            raise HTTPException(404, 'Flight, run, or frame not found') from error
        except (ValueError, RuntimeError) as error:
            raise HTTPException(409, str(error)) from error

    def flight(key):
        return call(studio.flights.__getitem__, key.hex)

    @routes.post('/flights', status_code=201)
    def launch(config: MissionConfig):
        return call(studio.open, config)

    @routes.delete('/flights/{key}', status_code=204)
    def close(key: UUID):
        call(studio.close_flight, key.hex)

    @routes.post('/flights/{key}/move')
    def move(key: UUID, body: Move):
        with studio.lock:
            return call(flight(key).move, body.action, body.intervention)

    @routes.post('/flights/{key}/{command}')
    def command(key: UUID, command: Literal['record', 'pause', 'resume', 'save']):
        with studio.lock:
            session = flight(key)
            if command == 'record':
                session.recording = True
            elif command == 'pause':
                session.paused = True
            elif command == 'resume':
                session.paused = False
            else:
                prefix = [row['action'] for row in session.history[:len(session.history) - len(session.records)]]
                episode = call(studio.store.save, session.env, session.records, 'human', None, prefix)
                session.recording = False
                session.records.clear()
                return session.snapshot() | {'episode': episode}
            return session.snapshot()

    @routes.get('/episodes')
    def episodes():
        return studio.store.list()

    @routes.get('/episodes/{key}')
    def episode(key: UUID):
        metadata = call(studio.store.meta, key.hex)
        trajectory = read_json(studio.store.file(key.hex, 'trajectory.json'))
        return metadata | {'trajectory': trajectory}

    @routes.get('/episodes/{key}/world')
    def layout(key: UUID):
        return call(studio.store.layout, key.hex)

    @routes.get('/episodes/{key}/frames/{index}')
    def replay(key: UUID, index: int):
        return call(studio.store.replay_frame, key.hex, index)

    @routes.get('/episodes/{key}/export')
    def export(key: UUID):
        filename = call(studio.store.file, key.hex, 'demonstration.zip')
        return FileResponse(filename, filename=f'terraforge-{key.hex[:10]}-demonstration.zip')

    @routes.get('/runs')
    def runs():
        items = [studio.run(path.parent.name) for path in studio.runs.glob('*/run.json')]
        return sorted(items, key=lambda row: row['created_at'], reverse=True)

    @routes.post('/runs', status_code=202)
    def start(config: TrainConfig):
        return call(studio.start_run, config)

    @routes.get('/runs/{key}')
    def run(key: UUID):
        result = call(studio.run, key.hex)
        root = studio.runs / key.hex
        metrics = read_json(root / 'metrics.json') if (root / 'metrics.json').exists() else []
        log_path = root / 'training.log'
        logs = ''
        if log_path.is_file():
            with log_path.open('rb') as stream:
                stream.seek(max(0, log_path.stat().st_size - 18000))
                logs = stream.read().decode('utf-8', errors='replace')
        return result | {'metrics': metrics, 'logs': logs}

    @routes.post('/runs/{key}/{action}')
    def run_action(key: UUID, action: Literal['stop', 'resume', 'evaluate']):
        return call({'stop': studio.stop_run, 'resume': studio.resume_run, 'evaluate': studio.evaluate_run}[action], key.hex)

    @routes.get('/runs/{key}/checkpoint/download')
    def download(key: UUID):
        state = call(studio.run, key.hex)
        if state['checkpoint'] not in ('policy.pt', 'policy.zip'):
            raise HTTPException(404, 'No checkpoint is available')
        return FileResponse(studio.runs / key.hex / state['checkpoint'], filename=f'terraforge-{key.hex[:10]}-{state["checkpoint"]}')

    return routes
