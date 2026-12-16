from uuid import uuid4

from .flood import evaluate
from .generation import generate
from .schema import ParameterPatch, World, WorldConfig


class Simulation:
    def __init__(self, config: WorldConfig, initial: WorldConfig | None = None, elapsed: float = 0):
        self.id = str(uuid4())
        self.initial = initial or config
        self.config = config
        self.elapsed = elapsed
        self.revision = 0
        self.rebuild()

    def rebuild(self):
        self.layout = generate(self.config)
        self.baseline = evaluate(self.layout, 0)
        self.refresh(force=True)

    def refresh(self, force=False):
        params = self.config.parameters
        surface = round(min(14, params.water_level + self.elapsed * params.rain * 0.018), 3)
        if force or self.flood.surface != surface:
            self.flood = evaluate(self.layout, surface)

    def patch(self, patch: ParameterPatch):
        changes = patch.model_dump(exclude_none=True)
        params = self.config.parameters.model_copy(update=changes)
        rebuild = any(getattr(params, key) != getattr(self.config.parameters, key) for key in ('density', 'elevation'))
        self.config = self.config.model_copy(update={'parameters': params})
        if rebuild:
            self.rebuild()
        else:
            self.refresh()
        self.revision += 1

    def step(self, seconds: float):
        self.elapsed = round(self.elapsed + seconds * self.config.parameters.speed, 3)
        self.refresh()
        self.revision += 1

    def reset(self):
        self.config = self.initial
        self.elapsed = 0
        self.rebuild()
        self.revision += 1

    def snapshot(self) -> World:
        return World(id=self.id, revision=self.revision, config=self.config, elapsed=self.elapsed,
                     flood=self.flood, layout=self.layout, baseline=self.baseline)
