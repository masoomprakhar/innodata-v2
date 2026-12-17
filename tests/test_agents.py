import io
from zipfile import ZipFile

import numpy as np
import pyarrow.parquet as pq
from fastapi.testclient import TestClient
from gymnasium.utils.env_checker import check_env

from apps.api.main import create_app
from packages.agents.drone import Action, MissionConfig, TerraForgeDroneEnv
from packages.agents.episodes import EpisodeStore, unpack_obs
from packages.agents.train import rollout
from packages.agents.training import holdout_seeds
from packages.simulation.engine import Simulation
from packages.simulation.schema import Parameters, WorldConfig


def test_drone_uses_the_selected_world_snapshot():
    params = Parameters(water_level=6.3, rain=.65, fog=.22, density=.42, speed=4, elevation=1.2)
    simulator = Simulation(WorldConfig(preset='urban', seed=81237, parameters=params))
    simulator.step(12.5)
    snapshot = simulator.snapshot()
    config = MissionConfig(preset=snapshot.config.preset, seed=snapshot.config.seed, water_level=params.water_level,
                           scenario_parameters=params, scenario_elapsed=snapshot.elapsed)
    env = TerraForgeDroneEnv(config)
    try:
        observation, _ = env.reset(seed=config.seed)
        assert env.world.elapsed == 50
        assert env.world.config == snapshot.config
        assert env.world.layout == snapshot.layout
        assert env.world.flood == snapshot.flood
        assert set(observation) == {'rgb', 'depth', 'sensors'}
    finally:
        env.close()


def test_gym_observations_deterministic_and_modes_share_dynamics():
    config = MissionConfig(max_steps=8, noise=.15)
    env = TerraForgeDroneEnv(config, render_mode='rgb_array')
    check_env(env, skip_render_check=True)
    interactive = TerraForgeDroneEnv(config, execution='interactive')
    expected, _ = env.reset(seed=42)
    actual, _ = interactive.reset(seed=42)
    assert set(expected) == {'rgb', 'depth', 'sensors'}
    assert expected['depth'].shape == (48, 64, 1) and expected['rgb'].shape == (48, 64, 3)
    assert np.any(expected['depth'] > 0)
    for key, value in expected.items():
        np.testing.assert_array_equal(value, actual[key])
    for action in (Action.OBSERVE, Action.ROTATE_RIGHT, Action.MOVE_FORWARD, Action.MARK_ASSESSED, Action.FINISH_MISSION):
        a, reward, terminal, timeout, info = env.step(action)
        b, reward2, terminal2, timeout2, info2 = interactive.step(action)
        assert (reward, terminal, timeout, info) == (reward2, terminal2, timeout2, info2)
        for key, value in a.items():
            np.testing.assert_array_equal(value, b[key])
    assert np.array_equal(env.render(), a['rgb'])
    env.close()
    interactive.close()


def test_swept_collision_and_repeated_observation_penalties():
    env = TerraForgeDroneEnv(MissionConfig(noise=0))
    env.reset(seed=240517)
    _, _, _, _, repeated = env.step(Action.OBSERVE)
    assert repeated['reward_breakdown']['coverage'] == 0
    assert repeated['reward_breakdown']['repeated'] < 0
    env.position[0] = -317
    env.yaw = 0
    _, _, _, _, hit = env.step(Action.MOVE_LEFT)
    assert hit['collisions'] == 1 and hit['reward_breakdown']['collision'] < 0
    assert env.pose()['position'][0] >= -318
    assert np.linalg.norm(env.pose()['velocity']) == 0
    assert set(holdout_seeds({3900000001, 3900000008})).isdisjoint({3900000001, 3900000008})


def test_flight_record_pause_save_and_replay(tmp_path):
    store = tmp_path / 'agents'
    with TestClient(create_app('sqlite://', tmp_path / 'datasets', store)) as client:
        created = client.post('/api/agents/flights', json={'seed': 41, 'max_steps': 8}).json()
        path = f"/api/agents/flights/{created['id']}"
        assert created['images']['rgb'] and created['images']['depth'] and 'camera_to_world' in created['pose']
        assert client.post(path + '/record').json()['recording']
        first = client.post(path + '/move', json={'action': 0, 'intervention': True}).json()
        assert first['pose']['position'] != created['pose']['position']
        assert client.post(path + '/pause').json()['paused']
        assert client.post(path + '/move', json={'action': 8}).status_code == 409
        assert not client.post(path + '/resume').json()['paused']
        assert client.post(path + '/move', json={'action': 4}).json()['recorded_steps'] == 2
        saved = client.post(path + '/save').json()['episode']
        root = f"/api/agents/episodes/{saved['id']}"
        assert saved['source'] == 'human' and saved['expert_interventions'] == 1
        episode = client.get(root).json()
        assert [row['action'] for row in episode['trajectory']] == [0, 4]
        assert client.get(root + '/frames/1').json()['images'] == first['images']
        assert client.get(root + '/frames/3').status_code == 404
        with ZipFile(io.BytesIO(client.get(root + '/export').content)) as archive:
            rows = pq.read_table(io.BytesIO(archive.read('transitions.parquet'))).to_pylist()
            assert rows[0]['next'] == rows[1]['previous']
            assert unpack_obs(rows[0]['previous'])['rgb'].shape == (48, 64, 3)
            assert rows[0]['instruction'] == saved['instruction']


def test_baselines_run_complete_evaluation_episodes(tmp_path):
    store = EpisodeStore(tmp_path)
    for policy in ('random', 'sweep', 'frontier'):
        metrics, episode = rollout(MissionConfig(max_steps=8), 43, policy, store, 'heuristic')
        assert metrics['steps'] == 8 and metrics['outcome'] in ('success', 'incomplete')
        assert episode['source'] == 'heuristic' and episode['policy'] == policy
        assert len(store.rows(episode['id'])) == 8
