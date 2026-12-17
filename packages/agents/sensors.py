from dataclasses import dataclass
from math import cos, radians, sin, tan

import numpy as np
from scipy.ndimage import map_coordinates

WIDTH, HEIGHT = 64, 48
FAR = 182.0
PIXEL_X, PIXEL_Y = np.meshgrid((np.arange(WIDTH) + .5 - WIDTH / 2) / (HEIGHT / 2),
                              (HEIGHT / 2 - np.arange(HEIGHT) - .5) / (HEIGHT / 2))
DISTANCE = np.arange(2, FAR, 3, dtype=np.float32)[:, None, None]
SKY = (142, 177, 191)


@dataclass
class CameraFrame:
    rgb: np.ndarray
    depth: np.ndarray
    ids: np.ndarray
    cells: set[tuple[int, int]]
    matrix: list[float]
    visible_water: bool


class SensorScene:
    """Rasterized visual/collision surface built from the authoritative world."""

    grid = 4
    coverage_grid = 32

    def __init__(self, world):
        terrain = world.layout.terrain
        self.origin = np.array(terrain.origin)
        self.extent = np.array([terrain.columns * terrain.cell, terrain.rows * terrain.cell])
        nx, nz = (self.extent / self.grid).astype(int)
        x, z = np.meshgrid(self.origin[0] + (np.arange(nx) + .5) * self.grid,
                           self.origin[1] + (np.arange(nz) + .5) * self.grid)
        indexes = [(z - self.origin[1]) / terrain.cell - .5, (x - self.origin[0]) / terrain.cell - .5]
        grid_shape = (terrain.rows, terrain.columns)
        ground = map_coordinates(np.asarray(terrain.heights).reshape(grid_shape), indexes, order=1, mode='nearest')
        depth = map_coordinates(np.asarray(world.flood.depths).reshape(grid_shape), indexes, order=0, mode='nearest')
        self.height = ground.astype(np.float32)
        grain = 13 * np.sin(x / 15) * np.cos(z / 13) + 6 * np.cos((x + z) * 1.7)
        self.colors = np.clip(np.array([104, 132, 76]) + grain[..., None], 0, 255).astype(np.uint8)
        self.ids = np.zeros(x.shape, dtype=np.int32)
        for plot in world.layout.plots:
            x0, z0, x1, z1 = plot.bounds
            inside = (x >= x0) & (x < x1) & (z >= z0) & (z < z1)
            tone = np.where(((x - x0) // 4).astype(int) % 3 == 0, 16, 0)
            self.colors[inside] = np.array([145, 139, 70]) + tone[inside, None]
        for road in world.layout.roads:
            (a, b), (c, d) = road.points
            length2 = (c - a) ** 2 + (d - b) ** 2
            t = np.clip(((x - a) * (c - a) + (z - b) * (d - b)) / length2, 0, 1)
            inside = ((x - a - t * (c - a)) ** 2 + (z - b - t * (d - b)) ** 2) < (4.2 if road.bridge else 2.9) ** 2
            self.colors[inside] = (113, 114, 105)
            if road.bridge:
                bridge = road.deck[0] + t * (road.deck[1] - road.deck[0])
                self.height[inside] = np.maximum(self.height[inside], bridge[inside])
        wet = (depth > 0) & (self.height < world.flood.surface)
        self.water = wet.copy()
        self.height[wet] = world.flood.surface
        shade = np.clip(depth[wet] * 6, 0, 52).astype(np.uint8)
        self.colors[wet] = np.stack([34 - shade // 3, 139 - shade, 156 - shade // 2], axis=1)
        palette = [(171, 105, 76), (179, 119, 87), (136, 117, 106), (146, 92, 67), (169, 131, 85), (151, 119, 100), (162, 88, 67)]
        for index, entry in enumerate(world.layout.buildings, 1):
            dx, dz = x - entry.x, z - entry.z
            local_x = dx * cos(entry.yaw) - dz * sin(entry.yaw)
            local_z = dx * sin(entry.yaw) + dz * cos(entry.yaw)
            roof = entry.base + entry.height
            inside = (np.abs(local_x) < entry.width / 2 + 1) & (np.abs(local_z) < entry.length / 2 + 1) & (self.height < roof)
            self.height[inside] = roof
            self.colors[inside] = {'hospital': (204, 175, 151), 'shelter': (91, 155, 128)}.get(entry.kind, palette[entry.style])
            self.ids[inside] = index
            self.water[inside] = False
        for tree in world.layout.trees:
            col, row = self.cell(tree.x, tree.z)
            top = tree.base + tree.size
            if self.height[row, col] < top and not self.ids[row, col]:
                self.height[row, col] = top
                self.colors[row, col] = (44, 87 + tree.style * 5, 49)
                self.water[row, col] = False
        self.collision_height = self.height.copy()
        self.total_coverage = int(np.prod(np.ceil(self.extent / self.coverage_grid)))

    def cell(self, x, z):
        col = int(np.clip((x - self.origin[0]) / self.grid, 0, self.height.shape[1] - 1))
        row = int(np.clip((z - self.origin[1]) / self.grid, 0, self.height.shape[0] - 1))
        return col, row

    def blocked(self, position, margin):
        x, y, z = position
        local = np.array([x, z]) - self.origin
        if np.any(local < margin) or np.any(local >= self.extent - margin):
            return True
        col, row = self.cell(x, z)
        return y <= self.collision_height[row, col] + margin

    def render(self, position, yaw, pitch, fov, fog):
        horizontal = np.array([sin(yaw), 0, -cos(yaw)], dtype=np.float32)
        right = np.array([cos(yaw), 0, sin(yaw)], dtype=np.float32)
        forward = horizontal * cos(pitch) + np.array([0, sin(pitch), 0], dtype=np.float32)
        up = np.cross(right, forward)
        scale = tan(radians(fov) / 2)
        rays = forward + scale * (PIXEL_X[..., None] * right + PIXEL_Y[..., None] * up)
        x = (position[0] + DISTANCE * rays[..., 0] - self.origin[0]) / self.grid
        z = (position[2] + DISTANCE * rays[..., 2] - self.origin[1]) / self.grid
        col = np.clip(x.astype(np.int32), 0, self.height.shape[1] - 1)
        row = np.clip(z.astype(np.int32), 0, self.height.shape[0] - 1)
        inside = (x >= 0) & (x < self.height.shape[1]) & (z >= 0) & (z < self.height.shape[0])
        hit = inside & (position[1] + DISTANCE * rays[..., 1] <= self.height[row, col])
        first = np.argmax(hit, axis=0)[None, ...]
        visible = hit.any(axis=0)
        a = np.take_along_axis(row, first, axis=0)[0]
        b = np.take_along_axis(col, first, axis=0)[0]
        depth = np.where(visible, DISTANCE.reshape(-1)[first[0]], 0).astype(np.float32)
        rgb = self.colors[a, b].astype(np.float32)
        haze = np.clip(depth[..., None] / FAR * (.19 + .63 * fog), 0, 1)
        rgb = np.where(visible[..., None], rgb * (1 - haze) + np.array(SKY) * haze, SKY).astype(np.uint8)
        ids = np.where(visible, self.ids[a, b], 0)
        cells = set(zip((b[visible] * self.grid // self.coverage_grid).tolist(),
                        (a[visible] * self.grid // self.coverage_grid).tolist()))
        matrix = np.eye(4)
        matrix[:3, :3] = np.column_stack([right, up, -forward])
        matrix[:3, 3] = position
        return CameraFrame(rgb, depth[..., None], ids, cells, matrix.ravel(order='F').tolist(), bool((visible & self.water[a, b]).any()))
