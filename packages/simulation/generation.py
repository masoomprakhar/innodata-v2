from math import atan2, hypot, pi

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates

from .schema import Building, Layout, Plot, Road, Terrain, Tree, WorldConfig

COLS, ROWS, CELL = 80, 64, 8.0
ORIGIN = (-COLS * CELL / 2, -ROWS * CELL / 2)


def river(z, phase):
    return 57 * np.sin(z / 107 + phase) + 27 * np.sin(z / 58 + phase / 2)


def generate(config: WorldConfig) -> Layout:
    rng = np.random.default_rng(config.seed)
    phase = rng.uniform(-0.32, 0.32)
    x = ORIGIN[0] + (np.arange(COLS) + 0.5) * CELL
    z = ORIGIN[1] + (np.arange(ROWS) + 0.5) * CELL
    xx, zz = np.meshgrid(x, z)
    distance = np.abs(xx - river(zz, phase))
    # A wider reach forms a connected backwater within the same river channel.
    channel = 19 + 5 * np.cos(zz / 90) + 14 * np.exp(-((zz + 126) / 30) ** 2)
    if config.preset == 'floodplain':
        channel += 9
    gradient = {'village': 0.039, 'urban': 0.028, 'floodplain': 0.023}[config.preset]
    embankment = np.maximum(distance - channel, 0)
    noise = gaussian_filter(rng.normal(size=(ROWS, COLS)), sigma=3)
    noise /= noise.std()
    backdrop = 2.8 * np.sin(xx / 115 + zz / 125) + 1.4 * np.cos(zz / 75)
    upland = 1.25 + embankment * gradient + (noise * 1.25 + backdrop) * np.clip(embankment / 65, 0, 1)
    lowlands = ((xx - 87) / 58) ** 2 + ((zz + 83) / 72) ** 2
    upland -= np.maximum(0, 1 - lowlands) * 3.4
    bed = -2.4 * (1 - np.minimum(distance / channel, 1) ** 2)
    heights = np.where(distance <= channel, bed, upland) * config.parameters.elevation
    heights = np.round(heights, 3)
    source = np.flatnonzero(distance <= channel * 0.8).tolist()

    def height_at(px, pz):
        indices = [[(pz - ORIGIN[1]) / CELL - 0.5], [(px - ORIGIN[0]) / CELL - 0.5]]
        return round(float(map_coordinates(heights, indices, order=1, mode='nearest')[0]), 3)

    road_x = [-280, -216, -153, -89, 91, 154, 217, 280]
    road_z = [-215, -144, -74, 0, 74, 144, 215]
    if config.preset == 'urban':
        road_z = [-222, -174, -129, -82, -39, 12, 60, 105, 152, 201, 232]
    nodes = [(float(px), float(pz)) for pz in road_z for px in road_x]
    elevations = [height_at(*point) + 0.45 for point in nodes]
    columns = len(road_x)
    roads = []

    def road(a, b, bridge=False):
        if bridge:
            for node in (a, b):
                elevations[node] = max(elevations[node], 7.6)
        roads.append((a, b, bridge))

    for row in range(len(road_z)):
        for column in range(columns):
            node = row * columns + column
            if column == 3:
                if row in (1, len(road_z) - 2):
                    road(node, node + 1, bridge=True)
            elif column < columns - 1:
                road(node, node + 1)
            if row < len(road_z) - 1:
                road(node, node + columns)

    road_models = [Road(id=f'R-{i + 1:03}', nodes=(a, b), points=(nodes[a], nodes[b]),
                        deck=(elevations[a], elevations[b]), bridge=bridge)
                   for i, (a, b, bridge) in enumerate(roads)]
    plots = []
    buildings = []
    for row, (z0, z1) in enumerate(zip(road_z, road_z[1:])):
        for col, (x0, x1) in enumerate(zip(road_x, road_x[1:])):
            if col == 3:
                continue
            center_z = (z0 + z1) / 2
            center_x = (x0 + x1) / 2
            civic = (row, col) in {(1, 1), (2, 5), (len(road_z) - 3, 6)}
            is_field = config.preset != 'urban' and not civic and (
                config.preset == 'floodplain' or col in (0, 6) or (row + col * 3) % 5 == 0
            )
            if is_field:
                plots.append(Plot(bounds=(x0 + 7, z0 + 7, x1 - 7, z1 - 7), style=int(rng.integers(0, 5))))
            count = 9 if config.preset == 'urban' else 6
            for slot in range(count):
                draw = rng.random()
                style = int(rng.integers(0, 7))
                px = center_x + (slot % 3 - 1) * (x1 - x0) / 3 + rng.uniform(-2.5, 2.5)
                pz = center_z + (slot // 3 - (count // 3 - 1) / 2) * (z1 - z0) / (count // 3) + rng.uniform(-2, 2)
                width = rng.uniform(7, 13)
                length = min(rng.uniform(9, 15), (z1 - z0) / (count // 3) - 1)
                rise = rng.uniform(3.8, 7.6)
                kind = 'house'
                if civic and slot == 1:
                    kind = 'hospital' if col == 1 else 'shelter'
                    width, length, rise = 18, min(17, z1 - z0 - 12), 9
                elif is_field and slot == 0 and draw < config.parameters.density * 0.7:
                    kind = 'barn'
                elif is_field or draw > config.parameters.density:
                    continue
                elif config.preset == 'urban' and style >= 2:
                    kind, rise = 'apartment', rng.uniform(11, 34)
                base = height_at(px, pz)
                if base <= 0:
                    continue
                node = min(range(len(nodes)), key=lambda n: hypot(nodes[n][0] - px, nodes[n][1] - pz))
                node_x, node_z = nodes[node]
                yaw = round(atan2(node_x - px, node_z - pz) / (pi / 2)) * pi / 2
                buildings.append(Building(id=f'B-{row + 1:02}{col + 1:02}-{slot + 1}', kind=kind, x=px, z=pz,
                                          width=width, length=length, height=rise, base=base,
                                          yaw=yaw, style=style, node=node))

    trees = []
    for _ in range(1350 if config.preset != 'urban' else 650):
        px, pz = rng.uniform(-315, 315), rng.uniform(-251, 251)
        base = height_at(px, pz)
        if base < 0.85 or min(abs(px - p) for p in road_x) < 5 or min(abs(pz - p) for p in road_z) < 4:
            continue
        if any(a - 1 < px < c + 1 and b - 1 < pz < d + 1 for a, b, c, d in (plot.bounds for plot in plots)):
            continue
        if any(abs(px - item.x) < 10 and abs(pz - item.z) < 10 for item in buildings):
            continue
        if abs(px - river(pz, phase)) > 105 and rng.random() < 0.45:
            continue
        trees.append(Tree(x=px, z=pz, base=base, size=rng.uniform(2.5, 8.3), style=int(rng.integers(0, 5))))

    return Layout(terrain=Terrain(columns=COLS, rows=ROWS, cell=CELL, origin=ORIGIN,
                                  heights=heights.ravel().tolist(), source=source),
                  buildings=buildings, roads=road_models, plots=plots, trees=trees)
