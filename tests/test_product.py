from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from apps.api.main import create_app
from apps.api.product import ArenaConfig
from packages.agents.drone import Action, MissionConfig
from packages.agents.episodes import EpisodeStore
from packages.agents.studio import Flight
from packages.agents.training import TrainConfig
from packages.evaluation.arena import benchmark, visual_statistics


def test_benchmark_shares_initial_sensor_state_and_budget(tmp_path):
    store = EpisodeStore(tmp_path)
    studio = SimpleNamespace(agents=SimpleNamespace(store=store), checkpoint=tmp_path / 'models.pt')
    config = ArenaConfig(agents=['random', 'sweep'], mission={'seed': 57, 'max_steps': 8})
    report = benchmark(studio, config, lambda **_: None)
    a, b = report['agents']
    assert a['initial'] == b['initial']
    assert report['mission']['seed'] == 57 and report['mission']['max_steps'] == 8
    assert a['episode'] != b['episode']
    for item in (a, b):
        metadata = store.meta(item['episode'])
        assert metadata['world_seed'] == 57 and metadata['config']['max_steps'] == 8
        assert 1 <= item['metrics']['steps'] <= 8
        assert item['visual']['method'] == 'RGB heuristic probe'


def test_dashboard_statistics_use_actual_sample_counts():
    outcomes = [dict(correct=True, expected='yes', prediction='yes', status='scored', confidence=.9, category='counting', split='test'),
                dict(correct=False, expected='no', prediction='yes', status='scored', confidence=.8, category='counting', split='test'),
                dict(correct=False, expected='yes', prediction=None, status='missing', confidence=0, category='counting', split='train')]
    report = visual_statistics(outcomes)
    assert report['sample_count'] == 3 and report['accuracy'] == 1 / 3
    assert report['interval'][0] < 1 / 3 < report['interval'][1]
    assert report['false_positive_rate'] == 1 and report['false_negative_rate'] == 0
    assert report['calibration'][0]['count'] == 2


def test_recorded_human_uses_matching_mission_and_excludes_frozen_training_seeds(tmp_path):
    store = EpisodeStore(tmp_path)
    mission = MissionConfig(seed=412, max_steps=8, required_assessments=0)
    flight = Flight(mission)
    flight.recording = True
    for action in (Action.OBSERVE, Action.MOVE_FORWARD, Action.FINISH_MISSION):
        flight.move(action, False)
    saved = store.save(flight.env, flight.records, 'human')
    config = ArenaConfig(agents=['human', 'random'], mission=mission, human_episode=saved['id'])
    studio = SimpleNamespace(agents=SimpleNamespace(store=store), checkpoint=tmp_path / 'models.pt')
    output = benchmark(studio, config, lambda **_: None)
    assert [item['action_name'] for item in output['agents'][0]['trajectory']] == ['OBSERVE', 'MOVE_FORWARD', 'FINISH_MISSION']
    assert output['agents'][0]['metrics'] == saved['metrics']
    with pytest.raises(ValueError, match='configuration'):
        benchmark(studio, config.model_copy(update={'mission': mission.model_copy(update={'seed': 413})}), lambda **_: None)
    with pytest.raises(ValidationError):
        TrainConfig(algorithm='ppo', training_world_seed=3900000001)


def test_api_reference_installs_once_validates_and_restricts_requests(tmp_path):
    with TestClient(create_app('sqlite://', tmp_path / 'datasets', tmp_path / 'agents')) as client:
        response = client.post('/api/product/reference')
        assert response.status_code == 200 and response.headers['x-request-id']
        sample = response.json()
        assert client.post('/api/product/reference').json()['id'] == sample['id']
        path = f"/api/product/datasets/{sample['id']}"
        checked = client.get(path + '/validate').json()
        assert checked['valid'] and checked['checked_frames'] == 12 and len(checked['sha256']) == 64
        assert client.get(path + '/version').json()['manifest']['schema_version'] == '2.0'
        (tmp_path / 'datasets' / sample['id'] / 'dataset/depth/obs-001-001.npy').unlink()
        assert not client.get(path + '/validate').json()['valid']
        assert client.post('/api/worlds', content=b'0' * 270_000).status_code == 413
        assert client.post('/api/product/reference', headers={'Origin': 'https://example.org'}).status_code == 403
        assert client.post('/api/product/benchmark', json={'agents': ['random', 'random']}).status_code == 422
