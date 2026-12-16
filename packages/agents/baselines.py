from math import atan2, cos, sin

import numpy as np

from .drone import Action

POLICIES = ('random', 'sweep', 'frontier')


class Baseline:
    def __init__(self, name, seed, budget):
        if name not in POLICIES:
            raise ValueError('Unknown baseline')
        self.name = name
        self.rng = np.random.default_rng(seed)
        self.budget = budget
        self.steps = 0
        self.visited = {}

    def __call__(self, observation):
        self.steps += 1
        if self.steps >= self.budget:
            return Action.FINISH_MISSION
        if self.name == 'random':
            return Action(int(self.rng.integers(0, int(Action.FINISH_MISSION))))
        image = observation['rgb'].astype(np.int16)
        h, w = image.shape[:2]
        window = image[h // 2 - 4:h // 2 + 4, w // 2 - 5:w // 2 + 5]
        warm = (window[..., 0] > window[..., 2] + 20) & (window[..., 0] > window[..., 1] + 15)
        water = (image[..., 2] > image[..., 0] + 32) & (image[..., 1] > image[..., 0] + 45)
        if self.steps % 4 == 0 and warm.mean() > .08 and water.mean() > .08:
            return Action.MARK_ASSESSED
        depth = observation['depth'][..., 0]
        ahead = depth[h // 2 - 3:h // 2 + 3, w // 2 - 5:w // 2 + 5]
        if np.any((ahead > 0) & (ahead < 14)):
            return Action.ASCEND
        if self.name == 'sweep':
            phase = self.steps % 18
            if phase in (8, 9, 10, 16, 17, 0):
                return Action.ROTATE_RIGHT if (self.steps // 18) % 2 else Action.ROTATE_LEFT
            return Action.OBSERVE if phase == 7 else Action.MOVE_FORWARD
        sensors = observation['sensors']
        x, z = float(sensors[0] * 640), float(sensors[2] * 512)
        yaw = atan2(sensors[9], sensors[10])
        location = (round(x / 24), round(z / 24))
        self.visited[location] = self.visited.get(location, 0) + 1
        candidates = []
        for move, offset in [(Action.MOVE_FORWARD, 0), (Action.MOVE_LEFT, -1.57), (Action.MOVE_RIGHT, 1.57), (Action.MOVE_BACKWARD, 3.14)]:
            target = (round((x + 28 * sin(yaw + offset)) / 24), round((z - 28 * cos(yaw + offset)) / 24))
            preference = 0 if move == Action.MOVE_FORWARD else .35
            candidates.append((self.visited.get(target, 0) + preference + self.rng.uniform(0, .12), move))
        return min(candidates)[1]
