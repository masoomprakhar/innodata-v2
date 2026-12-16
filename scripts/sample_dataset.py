import argparse
import io
import json
from collections import defaultdict
from pathlib import Path
from time import monotonic, sleep
from urllib.request import Request, urlopen
from zipfile import ZipFile

import numpy as np
import pyarrow.parquet as pq
from PIL import Image


def verify(path):
    with ZipFile(path) as archive:
        assert archive.testzip() is None

        def read(name):
            return json.loads(archive.read(name))

        manifest = read('manifest.json')
        frames = read('observations.json')
        object_sets = defaultdict(dict)
        for frame in frames:
            key = frame['id']
            shape = (manifest['height'], manifest['width'])
            with Image.open(io.BytesIO(archive.read(f'images/{key}.png'))) as rgb:
                assert rgb.size == shape[::-1] and np.asarray(rgb).std() > 0
            with Image.open(io.BytesIO(archive.read(f'semantic_masks/{key}.png'))) as labels:
                semantic = np.asarray(labels)
            with Image.open(io.BytesIO(archive.read(f'instance_masks/{key}.png'))) as labels:
                instance = np.asarray(labels)
            depth = np.load(io.BytesIO(archive.read(f'depth/{key}.npy')), allow_pickle=False)
            assert shape == semantic.shape == instance.shape == depth.shape
            assert np.array_equal(semantic == 0, instance == 0) and np.array_equal(depth == 0, semantic == 0)
            assert depth.dtype == np.float32 and np.all(np.isfinite(depth)) and np.any(depth > 0)
            assert read(f'camera_metadata/{key}.json')['elapsed'] == frame['camera']['elapsed']
            facts = read(f'annotations/{key}.json')['facts']
            for obj in facts['objects']:
                y, x = np.where(instance == obj['instance_id'])
                assert len(x) == obj['pixels']
                assert obj['bbox'] == [int(x.min()), int(y.min()), int(x.max() + 1), int(y.max() + 1)]
                known = object_sets[frame['environment']].setdefault(obj['instance_id'], obj['object_id'])
                assert known == obj['object_id']
        questions = [json.loads(line) for line in archive.read('questions.jsonl').splitlines()]
        truth = [json.loads(line) for line in archive.read('ground_truth.jsonl').splitlines()]
        assert [q['id'] for q in questions] == [q['id'] for q in truth]
        assert all('answer' not in q for q in questions)
        assert all('answer' in a for a in truth)
        by_frame = {frame['id']: frame for frame in frames}
        for question in questions:
            assert all(by_frame[key]['split'] == question['split'] for key in question['frame_ids'])
        provenance = read('annotations/provenance.json')['environments']
        for field in ('seed', 'preset'):
            splits = defaultdict(set)
            for item in provenance:
                splits[item[field]].add(item['split'])
            assert all(len(values) == 1 for values in splits.values())
        assert pq.read_table(io.BytesIO(archive.read('questions.parquet'))).num_rows == len(questions)
        coco = read('annotations/coco.json')
        assert len(coco['images']) == len(frames) and coco['annotations']
        return read('statistics.json')


def sample(api, path):
    base = api.rstrip('/') + '/api/visual/jobs'
    config = dict(name='TerraForge reference sample', environments=3, observations=4, questions=54,
                  presets=['village', 'urban', 'floodplain'], resolution=256,
                  seed=240517, splits=dict(train=34, validation=33, test=33))
    request = Request(base, data=json.dumps(config).encode(), headers={'Content-Type': 'application/json'})
    with urlopen(request, timeout=15) as response:
        identifier = json.load(response)['id']
    deadline = monotonic() + 420
    while monotonic() < deadline:
        with urlopen(f'{base}/{identifier}', timeout=15) as response:
            job = json.load(response)
        if job['status'] == 'completed':
            path.parent.mkdir(parents=True, exist_ok=True)
            with urlopen(f'{base}/{identifier}/export/zip', timeout=30) as response:
                path.write_bytes(response.read())
            return
        if job['status'] in {'failed', 'cancelled'}:
            raise RuntimeError(job['error'] or job['stage'])
        sleep(2)
    raise TimeoutError(f'Sample job {identifier} is still running')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--api', default='http://127.0.0.1:8000')
    parser.add_argument('--output', type=Path, default=Path('docs/sample/terraforge-reference.zip'))
    parser.add_argument('--verify-only', action='store_true')
    options = parser.parse_args()
    if not options.verify_only:
        sample(options.api, options.output)
    print(json.dumps(verify(options.output), indent=2))


if __name__ == '__main__':
    main()
