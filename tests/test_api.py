from fastapi.testclient import TestClient

from apps.api.main import create_app


def test_world_lifecycle_websocket_and_saved_scenario_survive_restart(tmp_path):
    url = f'sqlite:///{(tmp_path / "scenarios.sqlite3").as_posix()}'
    with TestClient(create_app(url, tmp_path / 'datasets', tmp_path / 'agents')) as client:
        created = client.post('/api/worlds', json={'preset': 'village', 'seed': 12})
        assert created.status_code == 201
        world = created.json()
        path = f"/api/worlds/{world['id']}"
        with client.websocket_connect(f"/ws/simulation/{world['id']}") as socket:
            assert socket.receive_json()['revision'] == 0
            patch = client.patch(f'{path}/parameters', json={'water_level': 9})
            assert patch.status_code == 200
            assert socket.receive_json()['flood']['surface'] == 9
            assert client.post(f'{path}/step', json={'seconds': 5}).json()['elapsed'] == 5
        assert client.get(f'{path}/metrics').json()['flooded_land_percent'] > world['flood']['metrics']['flooded_land_percent']
        assert client.get(f'{path}/state').json()['revision'] == 2
        assert client.post(f'{path}/save', json={'name': '  '}).status_code == 422
        scenario = client.post(f'{path}/save', json={'name': 'Flood exercise'}).json()
        assert client.delete(path).status_code == 204
        assert client.get(path).status_code == 404

    with TestClient(create_app(url, tmp_path / 'datasets', tmp_path / 'agents')) as client:
        assert client.get('/api/scenarios').json()[0]['name'] == 'Flood exercise'
        response = client.post(f"/api/scenarios/{scenario['id']}/load")
        assert response.status_code == 201
        restored = response.json()
        assert restored['layout'] == world['layout']
        assert restored['elapsed'] == 5
        assert restored['config']['parameters']['water_level'] == 9
        reset = client.post(f"/api/worlds/{restored['id']}/reset").json()
        assert reset['config'] == world['config']
        assert client.delete(f"/api/scenarios/{scenario['id']}").status_code == 204
        assert client.get('/api/scenarios').json() == []


def test_world_config_validation(tmp_path):
    url = f'sqlite:///{(tmp_path / "validation.sqlite3").as_posix()}'
    with TestClient(create_app(url, tmp_path / 'datasets', tmp_path / 'agents')) as client:
        assert client.post('/api/worlds?elapsed=-1', json={}).status_code == 422
        snapshot = client.post('/api/worlds?elapsed=30', json={'parameters': {'water_level': 4, 'rain': .5, 'speed': 2}})
        assert snapshot.json()['elapsed'] == 30
        assert snapshot.json()['flood']['surface'] == 4.27
        assert client.post('/api/worlds', json={'seed': -1}).status_code == 422
        assert client.post('/api/worlds', json={'parameters': {'water_level': 15}}).status_code == 422
