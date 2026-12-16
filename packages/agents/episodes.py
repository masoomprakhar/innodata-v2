import base64
import io
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from PIL import Image

from packages.datasets.artifacts import json_write, read_json

from .drone import Action, TerraForgeDroneEnv
from .sensors import FAR, HEIGHT, WIDTH


def png(array):
    stream = io.BytesIO()
    Image.fromarray(array).save(stream, 'PNG')
    return base64.b64encode(stream.getvalue()).decode('ascii')


def preview(obs):
    depth = obs['depth'][..., 0]
    return dict(rgb=png(obs['rgb']), depth=png(np.where(depth > 0, 255 - 220 * depth / FAR, 0).astype(np.uint8)))


def pack_obs(obs):
    return dict(rgb=obs['rgb'].tobytes(), depth=obs['depth'].astype('<f4').tobytes(), sensors=obs['sensors'].tolist())


def unpack_obs(row):
    return dict(rgb=np.frombuffer(row['rgb'], np.uint8).reshape(HEIGHT, WIDTH, 3),
                depth=np.frombuffer(row['depth'], '<f4').reshape(HEIGHT, WIDTH, 1), sensors=np.asarray(row['sensors'], dtype=np.float32))


def transition(index, action, observation, pose, next_observation, next_pose, reward, info, terminated, truncated, intervention=False):
    return dict(index=index, timestamp=float(info['elapsed']), action=int(action), action_name=Action(int(action)).name,
                previous=pack_obs(observation), next=pack_obs(next_observation), pose=json.dumps(pose), next_pose=json.dumps(next_pose),
                reward=float(reward), metrics=json.dumps(info), terminated=terminated, truncated=truncated, intervention=intervention)


def public_transition(row):
    return {key: row[key] for key in ('index', 'timestamp', 'action', 'action_name', 'reward', 'terminated', 'truncated', 'intervention')} | {
        'pose': json.loads(row['next_pose']), 'metrics': json.loads(row['metrics'])}


def encode_record(rows, episode_id, instruction):
    return pa.Table.from_pylist([row | {'episode_id': episode_id, 'instruction': instruction} for row in rows])


class EpisodeStore:
    def __init__(self, root=None):
        self.root = Path(root or os.environ.get('TERRAFORGE_AGENTS_DIR', 'terraforge-agents')).resolve()
        self.episodes = self.root / 'episodes'
        self.episodes.mkdir(parents=True, exist_ok=True)

    def save(self, env, rows, source, policy=None, action_prefix=None):
        if not rows:
            raise ValueError('Record at least one action before saving a demonstration')
        key = uuid4().hex
        root = self.episodes / key
        root.mkdir()
        final_info = json.loads(rows[-1]['metrics'])
        initial = json.loads(rows[0]['pose'])
        metadata = dict(id=key, schema_version='3.0', created_at=datetime.now(timezone.utc).isoformat(),
                        source=source, policy=policy, instruction=env.instruction, steps=len(rows),
                        world_seed=env.world_seed, config=env.config.model_dump(mode='json'),
                        frame_shape=[HEIGHT, WIDTH, 3], depth_encoding='camera-axis meters, float32 little endian',
                        metrics=final_info, initial_pose=initial, recorded_reward=sum(row['reward'] for row in rows),
                        expert_interventions=sum(row['intervention'] for row in rows), action_prefix=action_prefix or [])
        pq.write_table(encode_record(rows, key, env.instruction), root / 'transitions.parquet', compression='zstd', row_group_size=24)
        json_write(root / 'trajectory.json', [public_transition(row) for row in rows])
        with ZipFile(root / 'demonstration.zip', 'w', ZIP_DEFLATED, compresslevel=3) as archive:
            archive.writestr('episode.json', json.dumps(metadata, indent=2))
            for name in ('transitions.parquet', 'trajectory.json'):
                archive.write(root / name, name)
        json_write(root / 'episode.json', metadata)
        return metadata

    def list(self):
        return sorted((read_json(path) for path in self.episodes.glob('*/episode.json')), key=lambda item: item['created_at'], reverse=True)

    def meta(self, key):
        return read_json(self.episodes / key / 'episode.json')

    def file(self, key, name):
        self.meta(key)
        return self.episodes / key / name

    def rows(self, key):
        return pq.read_table(self.file(key, 'transitions.parquet')).to_pylist()

    def replay_frame(self, key, index):
        source = pq.ParquetFile(self.file(key, 'transitions.parquet'))
        if not 0 <= index <= source.metadata.num_rows:
            raise IndexError(index)
        remaining = max(0, index - 1)
        for group in range(source.num_row_groups):
            count = source.metadata.row_group(group).num_rows
            if remaining < count:
                row = source.read_row_group(group).slice(remaining, 1).to_pylist()[0]
                break
            remaining -= count
        else:
            raise IndexError(index)
        return dict(images=preview(unpack_obs(row['next' if index else 'previous'])),
                    pose=json.loads(row['next_pose' if index else 'pose']))

    def layout(self, key):
        from .drone import MissionConfig

        episode = self.meta(key)
        env = TerraForgeDroneEnv(MissionConfig.model_validate(episode['config']), execution='interactive')
        try:
            env.reset(seed=episode['world_seed'])
            return env.world
        finally:
            env.close()
