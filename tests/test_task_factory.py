import numpy as np
import pytest

from packages.datasets.planning import plan_environments
from packages.evaluation.scoring import score, summarize
from packages.simulation.schema import (
    Building,
    Flood,
    Layout,
    Metrics,
    Terrain,
    World,
    WorldConfig,
)
from packages.task_factory.ground_truth import connected, inspect, project
from packages.task_factory.questions import candidates, generate_questions
from packages.task_factory.schema import DatasetConfig, Split


def fixture_world():
    metrics = Metrics(flooded_land_percent=25, flooded_land_m2=1, land_m2=4, affected_buildings=1,
                      total_buildings=2, inundated_roads=0, total_roads=0, road_components=0,
                      accessible_shelters=0, total_shelters=0, max_depth=1, depth_distribution=[0, 0, 0, 1, 0])
    flood = Flood(surface=1, depths=[1, 0, 0, 0], affected={'house-2': 1}, inundated=[], accessible=[], metrics=metrics)
    buildings = [Building(id=f'house-{i}', kind='house', x=i, z=0, width=1, length=1, height=1, base=0,
                          yaw=0, style=0, node=0) for i in (1, 2)]
    layout = Layout(terrain=Terrain(columns=2, rows=2, cell=1, origin=(0, 0), heights=[0, 0, 0, 0], source=[0]),
                    buildings=buildings, roads=[], trees=[], plots=[])
    return World(id='test', revision=0, config=WorldConfig(), elapsed=0, flood=flood, layout=layout, baseline=flood)


def test_visible_counts_and_boxes_exclude_occluded_objects():
    world = fixture_world()
    semantic = np.array([[0, 7, 7], [2, 7, 7], [1, 1, 1]])
    instances = np.array([[0, 1, 1], [40002, 1, 1], [40001, 40001, 40001]])
    facts = inspect(world, semantic, instances)
    assert facts['visible_counts']['house'] == 1
    assert facts['objects'][0]['bbox'] == [1, 0, 3, 2]
    assert facts['objects'][0]['pixels'] == 4
    assert facts['world']['metrics']['total_buildings'] == 2
    assert facts['world']['affected'] == ['house-2']
    with pytest.raises(ValueError, match='semantic label'):
        inspect(world, np.where(semantic == 7, 9, semantic), instances)


def test_projection_and_road_connectivity():
    camera = dict(world_to_camera=np.eye(4).ravel(order='F').tolist(), fx=100, fy=100, cx=40, cy=30)
    assert project(camera, [2, -1, -10]) == [60, 40]
    assert project(camera, [1, 0, 10]) is None
    roads = [dict(nodes=[1, 2], closed=False), dict(nodes=[2, 3], closed=True)]
    assert connected(roads, 1, 2)
    assert not connected(roads, 1, 3)


def test_family_and_seed_splits_are_deterministic_and_disjoint():
    config = DatasetConfig(environments=12, presets=['village', 'urban', 'floodplain'], splits=Split(train=60, validation=20, test=20))
    first = plan_environments(config)
    assert first == plan_environments(config)
    assert len({item['seed'] for item in first}) == 12
    assert len({item['split'] for item in first}) == 3
    for preset in config.presets:
        assert len({item['split'] for item in first if item['preset'] == preset}) == 1
    with pytest.raises(ValueError, match='own layout family'):
        DatasetConfig(presets=['village'], splits=Split(train=70, validation=30))


def test_question_generation_separates_answers_and_tracks_known_change():
    world = fixture_world()
    first = inspect(world, np.array([[7, 7], [0, 1]]), np.array([[1, 2], [0, 40001]]))
    second = inspect(world, np.array([[7, 2], [0, 1]]), np.array([[1, 40002], [0, 40001]]))
    frames = [dict(id=f'frame-{i}', environment='village', ordinal=i, split='train', facts=facts,
                   class_pixels={}, water_tiles=[2] if i else [], camera=dict(position=[0, 7, 3]))
              for i, facts in enumerate([first, second])]
    questions = {q['template']: t for q, t in candidates(frames[0], frames)}
    assert questions['disappearing_buildings']['answer'] == 1
    assert questions['persistently_visible_buildings']['answer'] == 1
    assert questions['frame_route_uncertainty']['answerable'] is False
    request = DatasetConfig(questions=15)
    public, private = generate_questions(frames, request)
    assert (public, private) == generate_questions(frames, request)
    assert all('answer' not in question and 'truth' not in question for question in public)
    assert [row['id'] for row in private] == [row['id'] for row in public]


def test_scoring_supports_numeric_boxes_sets_uncertainty_and_invalid_answers():
    numeric = score('13%', dict(format='percent', answer=12, tolerance=2), .8)
    assert numeric['correct'] and numeric['metrics']['absolute_error'] == 1
    assert score('[1,1,4,4]', dict(format='bbox', answer=[1, 1, 4, 4]))['metrics']['iou'] == 1
    assert score('[1,2]', dict(format='mask', answer=[1, 2, 3]))['metrics']['precision'] == 1
    assert score('insufficient evidence', dict(format='text', answer='insufficient evidence'), 1)['metrics']['brier'] == 0
    malformed = score('[1,2]', dict(format='bbox', answer=[0, 0, 1, 1]))
    missing = score(None, dict(format='number', answer=0))
    assert malformed['status'] == 'malformed' and missing['status'] == 'missing'
    summary = summarize([numeric, malformed, missing])
    assert summary['accuracy'] == pytest.approx(1 / 3) and summary['mean_absolute_error'] == 1
