from typing import Literal

from pydantic import Field, model_validator

from packages.simulation.schema import Parameters, Preset, Schema, Seed

Category = Literal['counting', 'classification', 'localization', 'spatial', 'area', 'comparison', 'change',
                   'temporal', 'multi_view', 'active_perception', 'uncertainty', 'navigation', 'segmentation', 'tracking']
Camera = Literal['orbit', 'satellite', 'drone']
Weather = Literal['clear', 'haze', 'rain']
RunStatus = Literal['queued', 'running', 'cancelling', 'cancelled', 'failed', 'completed']
DEFAULT_CATEGORIES = list(Category.__args__)


class Split(Schema):
    train: int = Field(default=100, ge=0, le=100)
    validation: int = Field(default=0, ge=0, le=100)
    test: int = Field(default=0, ge=0, le=100)

    @model_validator(mode='after')
    def total(self):
        if self.train + self.validation + self.test != 100:
            raise ValueError('Split percentages must total 100')
        return self


class DatasetConfig(Schema):
    name: str = Field(default='Flood assessment', min_length=1, max_length=80)
    environments: int = Field(default=2, ge=1, le=30)
    observations: int = Field(default=4, ge=1, le=16)
    questions: int = Field(default=24, ge=1, le=3000)
    presets: list[Preset] = Field(default_factory=lambda: ['village', 'urban'], min_length=1, max_length=3)
    categories: list[Category] = Field(default_factory=lambda: DEFAULT_CATEGORIES.copy(), min_length=1, max_length=14)
    viewpoints: list[Camera] = Field(default_factory=lambda: ['satellite', 'orbit'], min_length=1, max_length=3)
    weather: dict[Weather, int] = Field(default_factory=lambda: {'clear': 65, 'haze': 20, 'rain': 15})
    resolution: Literal[256, 384, 512, 768] = 384
    difficulty: list[Literal['basic', 'intermediate', 'advanced']] = Field(
        default_factory=lambda: ['basic', 'intermediate', 'advanced'], min_length=1, max_length=3)
    seed: Seed = 240517
    splits: Split = Field(default_factory=Split)
    storage_limit_mb: int = Field(default=256, ge=16, le=2048)
    scenario_parameters: Parameters | None = None
    fixed_world_seed: Seed | None = None
    scenario_elapsed: float | None = Field(default=None, ge=0, le=1e9)
    curriculum_pool: Literal['train', 'adaptive_validation'] | None = None

    @property
    def frames(self):
        return self.environments * self.observations

    @property
    def height(self):
        return self.resolution * 3 // 4

    @property
    def estimated_bytes(self):
        return self.frames * (self.resolution * self.height * 28 + 150_000) + self.questions * 3200

    @model_validator(mode='after')
    def combinations(self):
        if self.scenario_elapsed is not None and (self.fixed_world_seed is None or self.scenario_parameters is None):
            raise ValueError('Snapshot capture requires a fixed seed and scenario parameters')
        if (self.curriculum_pool or self.fixed_world_seed is not None) and (self.environments != 1 or len(self.presets) != 1):
            raise ValueError('A fixed world seed requires one environment and one preset')
        for values in (self.presets, self.categories, self.viewpoints, self.difficulty):
            if len(set(values)) != len(values):
                raise ValueError('Selections may not contain duplicates')
        if self.environments < len(self.presets):
            raise ValueError('Select at least one environment per preset')
        if sum(value > 0 for value in self.splits.model_dump().values()) > len(self.presets):
            raise ValueError('Each nonempty split needs its own layout family (preset)')
        if any(not 0 <= value <= 100 for value in self.weather.values()) or sum(self.weather.values()) != 100:
            raise ValueError('Weather weights must be nonnegative percentages totaling 100')
        if self.estimated_bytes > self.storage_limit_mb * 1024**2:
            raise ValueError('Capture estimate exceeds the chosen storage limit')
        if self.frames > 180:
            raise ValueError('Each local job supports at most 180 frames')
        return self


class Submission(Schema):
    answer: str = Field(max_length=40000)
    confidence: float | None = Field(default=None, ge=0, le=1)
