from collections import defaultdict, deque
from random import Random

from .ground_truth import BUILDINGS, connected

FORMATS = {
    'number': 'Number', 'percent': 'Percentage from 0 to 100', 'text': 'One label or yes/no',
    'bbox': 'JSON array [left, top, right, bottom] in pixels', 'set': 'JSON list of labels',
    'mask': 'JSON array of tile numbers (1–16)',
}


def candidates(frame, frames):
    facts = frame['facts']
    objects = facts['objects']
    counts = facts['visible_counts']
    buildings = [obj for obj in objects if obj['kind'] in BUILDINGS]
    peers = {other['ordinal']: other for other in frames if other['environment'] == frame['environment']}

    def task(key, category, level, prompt, answer, fmt='text', *, views=None, context=None, scope='observation', **criteria):
        return (
            dict(template=key, category=category, difficulty=level, question=prompt, format=fmt,
                 accepted_format=FORMATS[fmt], frame_ids=[item['id'] for item in views or [frame]],
                 split=frame['split'], scope=scope, context=context or {}),
            dict(answer=answer, format=fmt, method=key, **criteria),
        )

    for kind in ('house', 'apartment', 'hospital', 'shelter', 'barn', 'bridge', 'tree'):
        yield task(f'visible_{kind}_count', 'counting', 'basic', f'How many distinct {kind}s are visible in frame A?',
                   counts.get(kind, 0), 'number')
    yield task('visible_building_count', 'counting', 'basic', 'How many buildings of any type are visible in frame A?', len(buildings), 'number')
    yield task('building_type_count', 'classification', 'basic', 'How many different building types appear in frame A?',
               len({obj['kind'] for obj in buildings}), 'number')
    yield task('building_types', 'classification', 'basic', 'Which building types appear in frame A?',
               sorted({obj['kind'] for obj in buildings}), 'set', context={'labels': sorted(BUILDINGS)})
    yield task('water_present', 'classification', 'basic', 'Is water visible in frame A?', 'yes' if facts['water_pixels'] else 'no')
    yield task('bridge_present', 'classification', 'basic', 'Is a bridge visible in frame A?', 'yes' if counts.get('bridge') else 'no')
    yield task('water_share', 'area', 'intermediate', 'What percentage of frame A’s non-background pixels show water?',
               facts['water_percent'], 'percent', tolerance=2.0)
    for kind, label in [('crop', 'crops'), ('road', 'roads, excluding bridges'), ('tree', 'trees')]:
        share = round(100 * frame['class_pixels'].get(kind, 0) / facts['foreground_pixels'], 2)
        yield task(f'{kind}_share', 'area', 'intermediate', f'What percentage of frame A’s non-background pixels show {label}?',
                   share, 'percent', tolerance=2.0)
    yield task('water_tiles', 'segmentation', 'intermediate',
               'Which tiles have water at their center? The 4 × 4 grid is numbered left to right and top to bottom.',
               frame['water_tiles'], 'mask', context={'grid': 4}, threshold=0.75)
    yield task('frame_route_uncertainty', 'uncertainty', 'advanced',
               'Can frame A alone establish whether a relief shelter is reachable from the edge of the entire map?',
               'insufficient evidence', context={'labels': ['yes', 'insufficient evidence']}, answerable=False)
    yield task('hidden_buildings_uncertainty', 'uncertainty', 'advanced',
               'Can frame A alone establish the number of buildings hidden by other surfaces or outside the camera view?',
               'insufficient evidence', context={'labels': ['yes', 'insufficient evidence']}, answerable=False)
    yield task('measure_flooded_land', 'active_perception', 'advanced',
               'Which extra observation would help measure flooded ground over the full map?', 'overlapping overhead views',
               context={'labels': ['overlapping overhead views', 'a close-up of one roof']})
    yield task('measure_hidden_route', 'active_perception', 'advanced',
               'If an access road continues beyond frame A, which observation would help determine where it leads?',
               'follow the road with the camera', context={'labels': ['follow the road with the camera', 'zoom in on the sky']})

    if buildings:
        largest = max(buildings, key=lambda obj: obj['pixels'])
        yield task('largest_building_type', 'classification', 'basic', 'What type is the largest visible building by pixel area in frame A?',
                   largest['kind'], context={'labels': sorted(BUILDINGS)})
        yield task('largest_building_box', 'localization', 'basic', 'Draw the bounding box of the largest visible building by pixel area in frame A.',
                   largest['bbox'], 'bbox', threshold=0.5)
        for kind in sorted(BUILDINGS):
            matching = [obj for obj in buildings if obj['kind'] == kind]
            if matching:
                obj = max(matching, key=lambda item: item['pixels'])
                yield task(f'{kind}_localization', 'localization', 'basic', f'Draw the bounding box around the largest visible {kind} in frame A.',
                           obj['bbox'], 'bbox', threshold=0.5)

    if len(buildings) > 1:
        a, b = sorted(buildings, key=lambda obj: obj['pixels'], reverse=True)[:2]
        regions = [dict(label=tag, box=obj['bbox']) for tag, obj in [('1', a), ('2', b)]]
        for axis, expression in [(0, 'left of'), (1, 'above')]:
            answer = 'yes' if sum(a['bbox'][axis::2]) < sum(b['bbox'][axis::2]) else 'no'
            yield task(f'spatial_axis_{axis}', 'spatial', 'intermediate', f'Is the center of region 1 {expression} the center of region 2?',
                       answer, context={'regions': regions}, center='bounding box center')
        yield task('larger_region', 'comparison', 'intermediate', 'Which highlighted building occupies more pixels in frame A?',
                   '1' if a['pixels'] > b['pixels'] else 'equal', context={'regions': regions, 'labels': ['1', '2', 'equal']})

    roads = facts['world']['roads']
    if roads:
        # A connected segment plus its neighbors gives a small, fully specified subgraph.
        road = roads[frame['ordinal'] % len(roads)]
        start, end = road['nodes']
        subgraph = [item for item in roads if start in item['nodes'] or end in item['nodes']]
        yield task('road_path', 'navigation', 'advanced', f'Can you travel from junction {start} to {end} using only the open segments in the supplied table?',
                   'yes' if connected(subgraph, start, end) else 'no', scope='supplied_graph', context={'roads': subgraph})
        yield task('road_closed_count', 'navigation', 'intermediate', 'How many segments in the supplied road table are closed?',
                   sum(item['closed'] for item in subgraph), 'number', scope='supplied_graph', context={'roads': subgraph})

    after = peers.get(frame['ordinal'] + 1) if frame['ordinal'] % 2 == 0 else None
    if after is not None:
        later = after['facts']
        views = [frame, after]
        delta = round(later['water_percent'] - facts['water_percent'], 2)
        yield task('water_share_change', 'change', 'intermediate', 'By how many percentage points did visible water coverage change from frame A to B?',
                   delta, 'number', views=views, tolerance=2.0)
        yield task('water_coverage_order', 'comparison', 'intermediate', 'Which frame has a larger share of visible water, A or B?',
                   'B' if delta > 0 else 'A' if delta < 0 else 'equal', views=views, context={'labels': ['A', 'B', 'equal']})
        before_ids = {obj['instance_id'] for obj in buildings}
        later_ids = {obj['instance_id'] for obj in later['objects'] if obj['kind'] in BUILDINGS}
        yield task('disappearing_buildings', 'change', 'intermediate', 'How many buildings visible in frame A are no longer visible in frame B?',
                   len(before_ids - later_ids), 'number', views=views)
        yield task('newly_visible_buildings', 'temporal', 'advanced', 'How many buildings become visible between the earlier frame A and the later frame B?',
                   len(later_ids - before_ids), 'number', views=views)
        yield task('persistently_visible_buildings', 'tracking', 'advanced', 'How many of the same buildings are visible in both frames?',
                   len(later_ids & before_ids), 'number', views=views)
        if buildings:
            obj = max(buildings, key=lambda item: item['pixels'])
            yield task('track_building', 'tracking', 'advanced', 'Is the building highlighted in frame A still visible in frame B?',
                       'yes' if obj['instance_id'] in later_ids else 'no', views=views,
                       context={'regions': [dict(label='1', box=obj['bbox'])]})
        if after.get('change', {}).get('crop_pixels'):
            yield task('crop_water_transition', 'change', 'advanced',
                       'What percent of image positions labeled crop in frame A show water at the same positions in frame B?',
                       after['change']['crop_to_water_percent'], 'percent', views=views, tolerance=2.0)

    other = peers.get(frame['ordinal'] + 2)
    if other and other['camera']['position'] != frame['camera']['position']:
        seen = {obj['instance_id'] for obj in buildings}
        second = {obj['instance_id'] for obj in other['facts']['objects'] if obj['kind'] in BUILDINGS}
        yield task('two_view_unique', 'multi_view', 'advanced', 'How many distinct buildings are visible across the union of both views?',
                   len(seen | second), 'number', views=[frame, other])
        yield task('two_view_overlap', 'multi_view', 'advanced', 'How many buildings can you match between the two viewpoints?',
                   len(seen & second), 'number', views=[frame, other])
        yield task('recognition_next_view', 'active_perception', 'advanced',
                   'Does the second view expose any buildings that are outside or occluded in the first view?',
                   'yes' if second - seen else 'no', views=[frame, other])


def generate_questions(frames, config):
    rng = Random(config.seed)
    by_env = defaultdict(list)
    for frame in frames:
        by_env[frame['environment']].append(frame)
    groups = defaultdict(list)
    for frame in frames:
        for item in candidates(frame, by_env[frame['environment']]):
            question = item[0]
            if question['category'] in config.categories and question['difficulty'] in config.difficulty:
                groups[question['split'], question['category']].append(item)
    eligible = sum(map(len, groups.values()))
    if eligible < config.questions:
        raise ValueError(f'Only {eligible} unique prompts meet these selections. Request fewer questions or broaden the filters.')
    pools = deque()
    for key, rows in sorted(groups.items()):
        rng.shuffle(rows)
        pools.append((key, deque(sorted(rows, key=lambda item: item[0]['template']))))
    items, truths = [], []
    while len(items) < config.questions:
        key, pool = pools.popleft()
        # Prefer unused templates within each split/category while keeping seeded tie ordering.
        used = {item['template'] for item in items if (item['split'], item['category']) == key}
        index = next((i for i, item in enumerate(pool) if item[0]['template'] not in used), 0)
        pool.rotate(-index)
        question, truth = pool.popleft()
        pool.rotate(index)
        identifier = f'q-{len(items) + 1:06}'
        items.append(dict(id=identifier, **question))
        truths.append(dict(id=identifier, **truth))
        if pool:
            pools.append((key, pool))
    return items, truths
