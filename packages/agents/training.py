from typing import Literal

from pydantic import Field

from packages.simulation.schema import Schema, Seed

from .drone import MissionConfig


class TrainConfig(Schema):
    algorithm: Literal['bc', 'ppo', 'baselines', 'evaluate'] = 'bc'
    seed: Seed = 137
    device: Literal['auto', 'cpu', 'cuda'] = 'cpu'
    epochs: int = Field(default=3, ge=1, le=100)
    timesteps: int = Field(default=128, ge=32, le=100000)
    environments: int = Field(default=1, ge=1, le=4)
    demos: int = Field(default=4, ge=2, le=20)
    learning_rate: float = Field(default=.0003, gt=0, le=.05)
    training_world_seed: Seed | None = Field(default=None, ge=1_000_000_000, le=1_999_999_999)
    mission: MissionConfig = Field(default_factory=lambda: MissionConfig(max_steps=32))


def holdout_seeds(excluded):
    return [seed for seed in range(3900000001, 3900000100, 7) if seed not in excluded][:3]
