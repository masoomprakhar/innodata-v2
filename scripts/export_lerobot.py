import argparse
from pathlib import Path
from uuid import UUID

import numpy as np

from packages.agents.episodes import EpisodeStore, unpack_obs
from packages.agents.sensors import HEIGHT, WIDTH


def export(store, keys, output):
    try:
        from lerobot.datasets.lerobot_dataset import LeRobotDataset
    except ImportError as error:
        raise RuntimeError('The optional adapter requires LeRobot with LeRobotDataset v3 support.') from error
    camera = (HEIGHT, WIDTH, 3)
    depth = (HEIGHT, WIDTH, 1)
    spatial = ['height', 'width', 'channel']
    features = {
        'observation.images.drone': {'dtype': 'image', 'shape': camera, 'names': spatial},
        'observation.depth': {'dtype': 'float32', 'shape': depth, 'names': spatial},
        'observation.state': {'dtype': 'float32', 'shape': (16,), 'names': None},
        'action': {'dtype': 'float32', 'shape': (1,), 'names': ['discrete_action']},
        'reward': {'dtype': 'float32', 'shape': (1,), 'names': None},
        'done': {'dtype': 'bool', 'shape': (1,), 'names': None},
        'intervention': {'dtype': 'bool', 'shape': (1,), 'names': None},
    }
    dataset = LeRobotDataset.create(repo_id='local/terraforge-drone', root=output, fps=1, robot_type='simulated_drone',
                                   features=features, use_videos=False)
    try:
        for key in keys:
            for row in store.rows(key):
                obs = unpack_obs(row['previous'])
                dataset.add_frame({'observation.images.drone': obs['rgb'].copy(), 'observation.depth': obs['depth'].copy(),
                                   'observation.state': obs['sensors'], 'action': np.asarray([row['action']], dtype=np.float32),
                                   'reward': np.asarray([row['reward']], dtype=np.float32), 'done': np.asarray([row['terminated'] or row['truncated']]),
                                   'intervention': np.asarray([row['intervention']]), 'task': row['instruction']})
            dataset.save_episode()
    finally:
        dataset.finalize()


def main():
    parser = argparse.ArgumentParser(description='Export local episodes through LeRobotDataset v3')
    parser.add_argument('--episode', action='append', required=True, type=UUID)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--data-dir', type=Path)
    args = parser.parse_args()
    store = EpisodeStore(args.data_dir)
    keys = [key.hex for key in args.episode]
    for key in keys:
        store.meta(key)
    export(store, keys, args.output.resolve())


if __name__ == '__main__':
    main()
