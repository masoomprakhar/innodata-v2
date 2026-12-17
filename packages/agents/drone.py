from collections import deque
from copy import deepcopy
from enum import IntEnum
from math import cos, pi, radians, sin

import gymnasium as gym
import numpy as np
from gymnasium import spaces
from pydantic import Field

from packages.simulation.engine import Simulation
from packages.simulation.schema import Parameters, Preset, Schema, Seed, WorldConfig

from .sensors import FAR, HEIGHT, WIDTH, SensorScene


class Action(IntEnum):
    MOVE_FORWARD = 0
    MOVE_BACKWARD = 1
    MOVE_LEFT = 2
    MOVE_RIGHT = 3
    ASCEND = 4
    DESCEND = 5
    ROTATE_LEFT = 6
    ROTATE_RIGHT = 7
    OBSERVE = 8
    MARK_ASSESSED = 9
    FINISH_MISSION = 10


class Rewards(Schema):
    coverage: float = Field(default=.22, ge=0, le=10)
    information: float = Field(default=.10, ge=0, le=10)
    assessment: float = Field(default=3, ge=0, le=25)
    completion: float = Field(default=8, ge=0, le=50)
    energy: float = Field(default=.12, ge=0, le=10)
    repeat: float = Field(default=.15, ge=0, le=5)
    collision: float = Field(default=2, ge=0, le=25)
    incorrect: float = Field(default=1, ge=0, le=25)


class MissionConfig(Schema):
    preset: Preset = 'village'
    seed: Seed = 240517
    water_level: float = Field(default=7.5, ge=0, le=12)
    scenario_parameters: Parameters | None = None
    scenario_elapsed: float = Field(default=0, ge=0, le=1e9)
    max_steps: int = Field(default=64, ge=8, le=400)
    required_cells: int = Field(default=16, ge=1, le=100)
    required_assessments: int = Field(default=1, ge=0, le=12)
    speed: float = Field(default=12, ge=2, le=25)
    acceleration: float = Field(default=9, ge=2, le=30)
    climb_speed: float = Field(default=6, ge=1, le=12)
    max_altitude: float = Field(default=100, ge=55, le=180)
    fov: float = Field(default=65, ge=35, le=95)
    noise: float = Field(default=.12, ge=0, le=1)
    rewards: Rewards = Field(default_factory=Rewards)


class KernleDroneEnv(gym.Env):
    metadata = {'render_modes': ['rgb_array'], 'render_fps': 1}

    def __init__(self, config=None, render_mode=None, execution='headless', world_seeds=None):
        super().__init__()
        if execution not in ('headless', 'interactive'):
            raise ValueError('Use headless or interactive execution')
        self.execution = execution
        self.config = config or MissionConfig()
        self.render_mode = render_mode
        self.world_seeds = world_seeds
        self.world_index = 0
        self.action_space = spaces.Discrete(len(Action))
        self.observation_space = spaces.Dict({
            'rgb': spaces.Box(0, 255, (HEIGHT, WIDTH, 3), np.uint8),
            'depth': spaces.Box(0, FAR, (HEIGHT, WIDTH, 1), np.float32),
            'sensors': spaces.Box(-1., 1., (16,), np.float32),
        })
        self.instruction = (f'Survey {self.config.required_cells} regions, mark {self.config.required_assessments} visibly flooded '
                            'building sites with the camera reticle, then finish the mission.')
        self.frame = None
        self.history = deque(maxlen=128)

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        requested_seed = (options or {}).get('world_seed')
        if requested_seed is not None:
            self.world_seed = int(requested_seed)
        elif self.world_seeds:
            self.world_seed = self.world_seeds[self.world_index % len(self.world_seeds)]
            self.world_index += 1
        else:
            self.world_seed = seed % 2**32 if seed is not None else int(self.np_random.integers(0, 2**32))
        parameters = self.config.scenario_parameters or Parameters(fog=.08)
        world_config = WorldConfig(preset=self.config.preset, seed=self.world_seed,
                                   parameters=parameters.model_copy(update={'water_level': self.config.water_level}))
        self.world = Simulation(world_config, elapsed=self.config.scenario_elapsed).snapshot()
        self.scene = SensorScene(self.world)
        col, row = self.scene.cell(-152, 110)
        self.position = np.array([-152., max(32., self.scene.height[row, col] + 14), 110.])
        self.origin = self.position.copy()
        self.velocity = np.zeros(3)
        self.acceleration = np.zeros(3)
        self.yaw = radians(57)
        self.pitch = radians(-29)
        self.yaw_rate = 0.
        self.battery = 1.
        self.steps = self.collisions = 0
        self.total_reward = 0.
        self.assessed = set()
        self.discovered = set()
        self.history.clear()
        self.outcome = 'in_progress'
        self.observation = self._observe()
        self.discovered.update(self.frame.cells)
        return self.observation, self.diagnostics()

    def _observe(self):
        self.frame = self.scene.render(self.position, self.yaw, self.pitch, self.config.fov, self.world.config.parameters.fog)
        noise = self.config.noise
        depth = self.frame.depth.copy()
        if noise:
            depth += self.np_random.normal(0, noise, depth.shape).astype(np.float32) * (depth > 0)
            np.clip(depth, 0, FAR, out=depth)
        self.imu = np.r_[self.acceleration, self.yaw_rate] + self.np_random.normal(0, noise * .25, 4)
        vector = np.r_[(self.position - self.origin) / [640, 180, 512], self.velocity / 25,
                       self.imu[:3] / 30, sin(self.yaw), cos(self.yaw), self.imu[3] / pi,
                       self.battery, self.steps / self.config.max_steps,
                       self.config.required_cells / 100, self.config.required_assessments / 12]
        observation = dict(rgb=self.frame.rgb, depth=depth, sensors=np.clip(vector, -1, 1).astype(np.float32))
        self.history.append(observation)
        return observation

    def _move(self, action):
        previous_velocity = self.velocity.copy()
        desired = np.zeros(3)
        forward = np.array([sin(self.yaw), 0, -cos(self.yaw)])
        right = np.array([cos(self.yaw), 0, sin(self.yaw)])
        directions = {Action.MOVE_FORWARD: forward, Action.MOVE_BACKWARD: -forward,
                      Action.MOVE_LEFT: -right, Action.MOVE_RIGHT: right}
        if action in directions:
            desired = self.config.speed * directions[action]
        elif action in (Action.ASCEND, Action.DESCEND):
            desired[1] = self.config.climb_speed * (1 if action == Action.ASCEND else -1)
        self.yaw_rate = {Action.ROTATE_LEFT: -pi / 6, Action.ROTATE_RIGHT: pi / 6}.get(action, 0.)
        self.yaw = (self.yaw + self.yaw_rate + pi) % (2 * pi) - pi
        change = desired - self.velocity
        scale = max(1., np.linalg.norm(change) / self.config.acceleration)
        self.velocity += change / scale
        movement = self.velocity.copy()
        safe = self.position.copy()
        collision = False
        for progress in np.linspace(0, 1, max(2, int(np.ceil(np.linalg.norm(movement) / 1.25)) + 1))[1:]:
            candidate = self.position + movement * progress
            if candidate[1] > self.config.max_altitude or self.scene.blocked(candidate, 2.2):
                collision = True
                self.velocity[:] = 0
                break
            safe = candidate
        distance = float(np.linalg.norm(safe - self.position))
        self.position = safe
        self.acceleration = self.velocity - previous_velocity
        energy = min(self.battery, .0035 + .00045 * distance + (.001 if self.yaw_rate else 0))
        self.battery -= energy
        self.collisions += int(collision)
        return collision, energy

    def step(self, action):
        if self.outcome != 'in_progress':
            raise RuntimeError('Reset the drone before stepping a completed mission')
        action = Action(int(action))
        collision, energy = self._move(action)
        self.steps += 1
        self.observation = self._observe()
        new = self.frame.cells - self.discovered
        self.discovered.update(new)
        weights = self.config.rewards
        reward = dict(coverage=weights.coverage * len(new), information=weights.information * min(4, len(new)),
                      assessment=0., completion=0., energy=-weights.energy * energy * 100,
                      repeated=-weights.repeat if not new and action == Action.OBSERVE else 0.,
                      collision=-weights.collision if collision else 0., incorrect=0.)
        if action == Action.MARK_ASSESSED:
            center = self.frame.ids[HEIGHT // 2 - 4:HEIGHT // 2 + 4, WIDTH // 2 - 5:WIDTH // 2 + 5]
            target = int(np.argmax(np.bincount(center[center > 0]))) if np.any(center > 0) else 0
            if target and self.world.layout.buildings[target - 1].id in self.world.flood.affected and target not in self.assessed:
                self.assessed.add(target)
                reward['assessment'] = weights.assessment
            else:
                reward['incorrect'] = -weights.incorrect
        terminated = action == Action.FINISH_MISSION or self.battery <= 1e-8
        truncated = self.steps >= self.config.max_steps and not terminated
        if action == Action.FINISH_MISSION:
            success = len(self.discovered) >= self.config.required_cells and len(self.assessed) >= self.config.required_assessments
            self.outcome = 'success' if success else 'incomplete'
            reward['completion'] = weights.completion if success else -weights.completion * .25
        elif self.battery <= 1e-8:
            self.outcome = 'battery_depleted'
        elif truncated:
            self.outcome = 'timeout'
        subtotal = float(sum(reward.values()))
        self.total_reward += subtotal
        return self.observation, subtotal, terminated, truncated, self.diagnostics(reward)

    def diagnostics(self, reward=None):
        return dict(steps=self.steps, elapsed=float(self.steps), coverage=len(self.discovered) / self.scene.total_coverage,
                    observed_regions=len(self.discovered), assessments=len(self.assessed), collisions=self.collisions,
                    energy=1 - self.battery, total_reward=self.total_reward, outcome=self.outcome,
                    reward_breakdown=reward or {}, success=self.outcome == 'success')

    def pose(self):
        return dict(position=self.position.tolist(), relative_position=(self.position - self.origin).tolist(), yaw=float(self.yaw),
                    pitch=float(self.pitch), velocity=self.velocity.tolist(), acceleration=self.acceleration.tolist(),
                    imu=self.imu.tolist(), battery=self.battery, fov=self.config.fov, camera_to_world=self.frame.matrix)

    def render(self):
        return self.observation['rgb'].copy() if self.frame is not None else None

    def snapshot(self):
        fields = ('position', 'velocity', 'acceleration', 'yaw', 'pitch', 'yaw_rate', 'battery', 'steps', 'collisions',
                  'total_reward', 'assessed', 'discovered', 'outcome', 'observation', 'imu', 'frame', 'history')
        return dict(state=deepcopy({field: getattr(self, field) for field in fields}), rng=deepcopy(self.np_random.bit_generator.state))

    def restore(self, snapshot):
        for field, value in deepcopy(snapshot['state']).items():
            setattr(self, field, value)
        self.np_random.bit_generator.state = deepcopy(snapshot['rng'])

    def close(self):
        self.frame = None
        self.history.clear()


# Keep imports from earlier TerraForge releases working for existing notebooks.
TerraForgeDroneEnv = KernleDroneEnv
