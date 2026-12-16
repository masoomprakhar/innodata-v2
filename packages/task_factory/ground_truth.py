from collections import defaultdict

import networkx as nx
import numpy as np

from packages.simulation.schema import World

CLASSES = {0: 'background', 1: 'terrain', 2: 'water', 3: 'road', 4: 'bridge', 5: 'tree', 6: 'crop',
           7: 'house', 8: 'apartment', 9: 'hospital', 10: 'shelter', 11: 'barn'}
BUILDINGS = {'house', 'apartment', 'hospital', 'shelter', 'barn'}


def catalog(world: World):
    layout = world.layout
    return ({i + 1: (item.id, item.kind) for i, item in enumerate(layout.buildings)}
            | {10000 + i: (item.id, 'bridge' if item.bridge else 'road') for i, item in enumerate(layout.roads)}
            | {20000 + i: (f'T-{i:04}', 'tree') for i in range(len(layout.trees))}
            | {30000 + i: (f'C-{i:04}', 'crop') for i in range(len(layout.plots))}
            | {40001: ('ground', 'terrain'), 40002: ('water', 'water')})


def project(camera: dict, position):
    matrix = np.reshape(camera['world_to_camera'], (4, 4), order='F')
    x, y, z, _ = matrix @ [*position, 1]
    if z >= 0:
        return None
    return [float(camera['cx'] - camera['fx'] * x / z), float(camera['cy'] + camera['fy'] * y / z)]


def inspect(world: World, semantic: np.ndarray, instances: np.ndarray):
    objects = catalog(world)
    ys, xs = np.nonzero(instances)
    ids = instances[ys, xs]
    order = np.argsort(ids, kind='stable')
    buckets = np.split(order, np.flatnonzero(np.diff(ids[order])) + 1) if ids.size else []
    visible = []
    by_class = defaultdict(int)
    for positions in buckets:
        key = int(ids[positions[0]])
        if key not in objects:
            raise ValueError(f'Unrecognized rendered instance ID {key}')
        name, kind = objects[key]
        x, y = xs[positions], ys[positions]
        if not np.all(semantic[y, x] == next(code for code, label in CLASSES.items() if label == kind)):
            raise ValueError(f'Mismatched semantic label for instance {key}')
        visible.append(dict(instance_id=key, object_id=name, kind=kind, pixels=len(x),
                            bbox=[int(x.min()), int(y.min()), int(x.max() + 1), int(y.max() + 1)]))
        by_class[kind] += 1
    if not visible or np.any((instances == 0) != (semantic == 0)):
        raise ValueError('Rendered masks contain no geometry or mismatched background')
    wet = int(np.count_nonzero(semantic == 2))
    foreground = int(np.count_nonzero(semantic))
    roads = [dict(id=road.id, nodes=list(road.nodes), closed=road.id in world.flood.inundated)
             for road in world.layout.roads]
    metrics = world.flood.metrics.model_dump()
    hidden = sorted(objects.keys() - {obj['instance_id'] for obj in visible})
    return dict(objects=visible, hidden_instance_ids=hidden, visible_counts=dict(by_class), water_pixels=wet, foreground_pixels=foreground,
                water_percent=round(100 * wet / foreground, 2),
                world=dict(metrics=metrics, affected=sorted(world.flood.affected), roads=roads,
                           accessible=world.flood.accessible, surface=world.flood.surface))


def connected(roads, start, end):
    graph = nx.Graph()
    graph.add_nodes_from(node for road in roads for node in road['nodes'])
    graph.add_edges_from(road['nodes'] for road in roads if not road['closed'])
    return start in graph and end in graph and nx.has_path(graph, start, end)
