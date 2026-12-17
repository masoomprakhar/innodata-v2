import hashlib
import io
from pathlib import Path, PurePosixPath
from shutil import copyfile
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np
from PIL import Image

from .artifacts import jsonl_read, read_json
from .jobs import now

REFERENCE = Path(__file__).resolve().parents[2] / 'docs/sample/terraforge-reference.zip'


def install_reference(manager):
    with manager.lock:
        existing = next((job for job in manager.list() if job.get('source') == 'bundled-reference'), None)
        if existing:
            return existing
        key = uuid4().hex
        root = manager.folder(key)
        root.mkdir(parents=True)
        with ZipFile(REFERENCE) as archive:
            for member in archive.infolist():
                path = PurePosixPath(member.filename)
                if path.is_absolute() or '..' in path.parts or '\\' in member.filename or ':' in member.filename:
                    raise ValueError('Invalid reference member')
                archive.extract(member, root)
        copyfile(REFERENCE, root / 'dataset.zip')
        with ZipFile(root / 'parquet.zip', 'w', ZIP_DEFLATED) as archive:
            for path in sorted(root.glob('*.parquet')):
                archive.write(path, path.name)
        config = read_json(root / 'annotations/provenance.json')['config']
        stats = read_json(root / 'statistics.json') | {'archive_bytes': REFERENCE.stat().st_size}
        manager.jobs[key] = dict(id=key, source='bundled-reference', status='completed', stage='Recorded reference', config=config,
                                 created_at=now(), latest_frame=read_json(root / 'observations.json')[-1]['id'],
                                 statistics=stats, total_frames=stats['frames'], completed_frames=stats['frames'],
                                 estimated_bytes=stats['artifact_bytes'], error=None)
        manager._status(key)
        return manager.get(key)


def validate_dataset(root):
    manifest = read_json(root / 'manifest.json')
    frames = read_json(root / 'observations.json')
    known = set()
    slots = set()
    questions = jsonl_read(root / 'questions.jsonl')
    truth = jsonl_read(root / 'ground_truth.jsonl')
    issues = []
    bounds = manifest['width'], manifest['height']
    for frame in frames:
        key = frame['id']
        if key in known:
            issues.append(f'Duplicate frame ID {key}')
        known.add(key)
        slot = frame['environment'], frame['ordinal']
        if slot in slots:
            issues.append(f'Duplicate observation slot {slot}')
        slots.add(slot)
        try:
            for folder in ('images', 'semantic_masks', 'instance_masks'):
                with Image.open(root / folder / f'{key}.png') as image:
                    if image.size != bounds:
                        issues.append(f'{key} {folder} dimensions disagree with the manifest')
                    image.verify()
            depth = np.load(root / 'depth' / f'{key}.npy', allow_pickle=False)
            if depth.shape != bounds[::-1] or depth.dtype != np.float32 or not np.isfinite(depth).all():
                issues.append(f'{key} invalid depth encoding')
            with Image.open(root / 'instance_masks' / f'{key}.png') as image:
                ids = np.asarray(image)
            annotation = read_json(root / 'annotations' / f'{key}.json')
            camera = read_json(root / 'camera_metadata' / f'{key}.json')
            if (camera['width'], camera['height']) != bounds or camera['elapsed'] != frame['camera']['elapsed']:
                issues.append(f'{key} camera metadata disagrees with the observation')
            for obj in annotation['facts']['objects']:
                x1, y1, x2, y2 = obj['bbox']
                if not (0 <= x1 < x2 <= bounds[0] and 0 <= y1 < y2 <= bounds[1]) or not np.any(ids[y1:y2, x1:x2] == obj['instance_id']):
                    issues.append(f'{key} invalid annotation for {obj["object_id"]}')
        except (OSError, ValueError, KeyError, IndexError, TypeError) as error:
            issues.append(f'{key} incomplete or corrupt ({type(error).__name__})')
    keys = [item['id'] for item in questions]
    answers = [item['id'] for item in truth]
    if len(keys) != len(set(keys)) or len(answers) != len(set(answers)) or set(keys) != set(answers):
        issues.append('Question or answer IDs are duplicated or missing')
    if any(key not in known for item in questions for key in item['frame_ids']):
        issues.append('A question references a missing frame')
    seed_splits = {}
    family_splits = {}
    for item in read_json(root / 'annotations/provenance.json')['environments']:
        for value, recorded in ((item['seed'], seed_splits), (item['preset'], family_splits)):
            if recorded.setdefault(value, item['split']) != item['split']:
                issues.append(f'Environment crosses splits: {value}')
    digest = hashlib.sha256()
    with (root / 'dataset.zip').open('rb') as stream:
        while chunk := stream.read(io.DEFAULT_BUFFER_SIZE * 64):
            digest.update(chunk)
    return dict(valid=not issues, checked_frames=len(frames), checked_questions=len(questions), issues=issues[:100], issue_count=len(issues),
                version=manifest['schema_version'], sha256=digest.hexdigest())
