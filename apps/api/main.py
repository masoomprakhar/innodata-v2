import asyncio
from contextlib import asynccontextmanager
from threading import RLock

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from packages.agents.research import ResearchStudio
from packages.agents.studio import AgentStudio
from packages.datasets.jobs import JobManager
from packages.simulation.engine import Simulation
from packages.simulation.schema import (
    Metrics,
    ParameterPatch,
    SaveRequest,
    StepRequest,
    World,
    WorldConfig,
    WorldState,
)

from .agents import router as agent_router
from .middleware import LocalRequestLimits, workspace_origins
from .product import router as product_router
from .research import router as research_router
from .storage import ScenarioStore
from .task_factory import router as task_factory_router

STATE_FIELDS = set(WorldState.model_fields)


def create_app(database_url: str | None = None, dataset_path=None, agent_path=None):
    store = ScenarioStore(database_url)
    datasets = JobManager(dataset_path)
    agents = AgentStudio(agent_path)
    research = ResearchStudio(agents, datasets)
    lock = RLock()
    worlds: dict[str, Simulation] = {}

    @asynccontextmanager
    async def lifespan(_app):
        store.initialize()
        datasets.start()
        agents.start()
        research.start()
        try:
            yield
        finally:
            await asyncio.to_thread(research.close)
            await asyncio.to_thread(datasets.close)
            await asyncio.to_thread(agents.close)
            store.engine.dispose()

    app = FastAPI(title='TerraForge', version='0.1.0', lifespan=lifespan)
    app.include_router(task_factory_router(datasets))
    app.include_router(agent_router(agents))
    app.include_router(research_router(research))
    app.include_router(product_router(research))
    app.add_middleware(LocalRequestLimits)
    app.add_middleware(CORSMiddleware, allow_origins=workspace_origins(),
                       allow_methods=['*'], allow_headers=['*'])

    def lookup(key: str) -> Simulation:
        if key not in worlds:
            raise HTTPException(404, 'World not found')
        return worlds[key]

    def register(sim: Simulation) -> World:
        with lock:
            if len(worlds) >= 64:
                raise HTTPException(409, 'Active world limit reached. Delete an unused world first.')
            worlds[sim.id] = sim
            return sim.snapshot()

    @app.get('/api/health')
    def health():
        return {'status': 'ok'}

    @app.post('/api/worlds', response_model=World, status_code=201)
    def create(config: WorldConfig, elapsed: float = Query(0, ge=0, le=1e9)):
        return register(Simulation(config, elapsed=elapsed))

    @app.get('/api/worlds/{key}', response_model=World)
    def get_world(key: str):
        with lock:
            return lookup(key).snapshot()

    @app.delete('/api/worlds/{key}', status_code=204)
    def delete_world(key: str):
        with lock:
            lookup(key)
            del worlds[key]

    @app.get('/api/worlds/{key}/state', response_model=WorldState)
    def get_state(key: str):
        with lock:
            return lookup(key).snapshot()

    @app.get('/api/worlds/{key}/metrics', response_model=Metrics)
    def get_metrics(key: str):
        with lock:
            return lookup(key).flood.metrics

    @app.post('/api/worlds/{key}/step', response_model=WorldState)
    def step(key: str, body: StepRequest):
        with lock:
            sim = lookup(key)
            sim.step(body.seconds)
            return sim.snapshot()

    @app.post('/api/worlds/{key}/reset', response_model=World)
    def reset(key: str):
        with lock:
            sim = lookup(key)
            sim.reset()
            return sim.snapshot()

    @app.patch('/api/worlds/{key}/parameters', response_model=World)
    def update(key: str, body: ParameterPatch):
        with lock:
            sim = lookup(key)
            sim.patch(body)
            return sim.snapshot()

    @app.get('/api/scenarios')
    def list_scenarios():
        return store.list()

    @app.post('/api/worlds/{key}/save', status_code=201)
    def save_scenario(key: str, body: SaveRequest):
        with lock:
            sim = lookup(key)
            snapshot = dict(config=sim.config.model_dump(mode='json'),
                            initial=sim.initial.model_dump(mode='json'), elapsed=sim.elapsed)
        return store.save(body.name, snapshot)

    @app.post('/api/scenarios/{key}/load', response_model=World, status_code=201)
    def load_scenario(key: str):
        snapshot = store.load(key)
        if snapshot is None:
            raise HTTPException(404, 'Scenario not found')
        return register(Simulation(WorldConfig.model_validate(snapshot['config']),
                                   WorldConfig.model_validate(snapshot['initial']), snapshot['elapsed']))

    @app.delete('/api/scenarios/{key}', status_code=204)
    def delete_scenario(key: str):
        if not store.delete(key):
            raise HTTPException(404, 'Scenario not found')

    @app.websocket('/ws/simulation/{key}')
    async def observe(ws: WebSocket, key: str):
        if ws.headers.get('origin') and ws.headers['origin'] not in workspace_origins():
            await ws.close(code=1008)
            return
        await ws.accept()
        revision = -1
        try:
            while True:
                with lock:
                    sim = worlds.get(key)
                    snapshot = sim.snapshot() if sim and sim.revision != revision else None
                if sim is None:
                    await ws.close(code=1008)
                    return
                if snapshot is not None:
                    revision = snapshot.revision
                    await ws.send_json(snapshot.model_dump(mode='json', include=STATE_FIELDS))
                try:
                    await asyncio.wait_for(ws.receive_text(), timeout=0.35)
                except TimeoutError:
                    pass
        except WebSocketDisconnect:
            pass

    return app


app = create_app()
