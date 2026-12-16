from math import ceil, cos, dist, sin

import networkx as nx
import numpy as np
from scipy.ndimage import binary_propagation, map_coordinates
from shapely import affinity
from shapely.geometry import box

from .schema import Flood, Layout, Metrics

BUILDING_DEPTH = 0.15
ROAD_DEPTH = 0.25


def flood_depths(heights: np.ndarray, source: list[int], surface: float) -> np.ndarray:
    below = heights < surface
    seeds = np.zeros(heights.shape, dtype=bool)
    seeds.flat[source] = True
    wet = binary_propagation(seeds & below, mask=below)
    return np.where(wet, surface - heights, 0)


def evaluate(layout: Layout, surface: float) -> Flood:
    terrain = layout.terrain
    cell = terrain.cell
    ox, oz = terrain.origin
    heights = np.asarray(terrain.heights).reshape(terrain.rows, terrain.columns)
    depths = flood_depths(heights, terrain.source, surface)
    land = heights > 0
    land_count = int(land.sum())
    flooded_land = int(np.count_nonzero(land & (depths > 0)))

    affected = {}
    for building in layout.buildings:
        half_w, half_l = building.width / 2, building.length / 2
        footprint = box(-half_w, -half_l, half_w, half_l)
        footprint = affinity.affine_transform(footprint, [cos(building.yaw), sin(building.yaw),
                                                          -sin(building.yaw), cos(building.yaw),
                                                          building.x, building.z])
        x0, z0, x1, z1 = footprint.bounds
        deepest = 0
        for row in range(max(0, int((z0 - oz) // cell)), min(terrain.rows, ceil((z1 - oz) / cell))):
            for col in range(max(0, int((x0 - ox) // cell)), min(terrain.columns, ceil((x1 - ox) / cell))):
                depth = depths[row, col]
                if depth < BUILDING_DEPTH:
                    continue
                x, z = ox + col * cell, oz + row * cell
                if footprint.intersection(box(x, z, x + cell, z + cell)).area > 1e-6:
                    deepest = max(deepest, depth)
        if deepest:
            affected[building.id] = round(float(deepest), 3)

    graph = nx.Graph()
    boundary = set()
    inundated = []
    for road in layout.roads:
        (ax, az), (bx, bz) = road.points
        graph.add_nodes_from(road.nodes)
        for node, (px, pz) in zip(road.nodes, road.points):
            if min(px - ox, ox + terrain.columns * cell - px, pz - oz, oz + terrain.rows * cell - pz) < 48:
                boundary.add(node)
        samples = np.linspace(0, 1, ceil(dist(*road.points) / (cell / 2)) + 1)
        indexes = [(az + (bz - az) * samples - oz) / cell - 0.5,
                   (ax + (bx - ax) * samples - ox) / cell - 0.5]
        water = map_coordinates(depths, indexes, order=0, mode='nearest')
        inundation = water >= ROAD_DEPTH
        if road.bridge:
            deck = road.deck[0] + (road.deck[1] - road.deck[0]) * samples
            inundation &= surface - deck >= ROAD_DEPTH
        if inundation.any():
            inundated.append(road.id)
        else:
            graph.add_edge(*road.nodes)

    components = list(nx.connected_components(graph))
    live_nodes = set().union(*(part for part in components if len(part) > 1 and part & boundary))
    shelters = [item for item in layout.buildings if item.kind == 'shelter']
    accessible = [item.id for item in shelters if item.node in live_nodes and item.id not in affected]
    bins = np.histogram(depths[land & (depths > 0)], bins=[0, 0.25, 0.5, 1, 2, np.inf])[0]
    return Flood(surface=round(surface, 3), depths=np.round(depths, 3).ravel().tolist(), affected=affected,
                 inundated=inundated, accessible=accessible,
                 metrics=Metrics(flooded_land_percent=round(100 * flooded_land / max(1, land_count), 2),
                                 flooded_land_m2=flooded_land * cell**2, land_m2=land_count * cell**2,
                                 affected_buildings=len(affected), total_buildings=len(layout.buildings),
                                 inundated_roads=len(inundated), total_roads=len(layout.roads),
                                 road_components=len(components), accessible_shelters=len(accessible),
                                 total_shelters=len(shelters), max_depth=round(float(depths.max()), 2),
                                 depth_distribution=bins.tolist()))
