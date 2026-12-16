import base64
import io
import json
from collections import Counter
from pathlib import Path
from time import sleep
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np
from PIL import Image

from packages.task_factory.ground_truth import CLASSES, inspect

FOLDERS = ('images', 'depth', 'semantic_masks', 'instance_masks', 'annotations', 'camera_metadata', 'splits', 'previews')
PALETTE = np.array([(18, 30, 33), (124, 145, 90), (48, 155, 189), (165, 154, 135), (218, 182, 100),
                    (60, 122, 75), (170, 157, 83), (218, 111, 74), (177, 125, 203), (238, 155, 127),
                    (66, 209, 167), (191, 125, 74)], dtype=np.uint8)


def json_write(path, value):
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf-8')
    for attempt in range(8):
        try:
            temporary.replace(path)
            return
        except PermissionError:
            if attempt == 7:
                raise
            sleep(.025 * (attempt + 1))


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def jsonl_write(path, rows):
    with path.open('w', encoding='utf-8', newline='\n') as stream:
        for row in rows:
            stream.write(json.dumps(row, ensure_ascii=False, allow_nan=False) + '\n')


def jsonl_read(path):
    with path.open(encoding='utf-8') as stream:
        return [json.loads(line) for line in stream]


def decode(png, width, height):
    raw = base64.b64decode(png, validate=True)
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != 'PNG' or image.size != (width, height):
            raise ValueError('Capture dimensions or format do not match the request')
        return raw, np.asarray(image.convert('RGB'))


def write_frame(root, frame, world, capture, width, height, previous=None):
    key = frame['id']
    rgb, _ = decode(capture['rgb'], width, height)
    _, mask = decode(capture['mask'], width, height)
    _, packed_depth = decode(capture['depth'], width, height)
    semantic = mask[:, :, 2]
    ids = mask[:, :, 0].astype(np.uint16) + mask[:, :, 1].astype(np.uint16) * 256
    channels = packed_depth.astype(np.uint32)
    millimeters = channels[:, :, 0] + channels[:, :, 1] * 256 + channels[:, :, 2] * 65536
    depth = millimeters.astype(np.float32) / 1000
    if not np.array_equal(semantic == 0, depth == 0):
        raise ValueError('Depth and segmentation disagree on visible geometry')
    camera = capture['camera']
    if camera['width'] != width or camera['height'] != height or camera['elapsed'] != world.elapsed:
        raise ValueError('Camera dimensions or clock do not match the input world')
    facts = inspect(world, semantic, ids)
    frame['camera'] = camera
    frame['facts'] = facts
    frame['scene_config'] = world.config.model_dump(mode='json')
    frame['class_pixels'] = {label: int(np.count_nonzero(semantic == code)) for code, label in CLASSES.items()}
    frame['water_tiles'] = [i + 1 for i in range(16)
                            if semantic[int((i // 4 + 0.5) * height / 4), int((i % 4 + 0.5) * width / 4)] == 2]
    if previous is not None:
        before = root / 'semantic_masks' / f'{previous}.png'
        with Image.open(before) as image:
            crops = np.asarray(image) == 6
        pixels = int(crops.sum())
        frame['change'] = dict(crop_pixels=pixels, crop_to_water_percent=round(100 * int(np.count_nonzero(crops & (semantic == 2))) / pixels, 2) if pixels else 0)
    (root / 'images' / f'{key}.png').write_bytes(rgb)
    np.save(root / 'depth' / f'{key}.npy', depth, allow_pickle=False)
    Image.fromarray(semantic).save(root / 'semantic_masks' / f'{key}.png')
    Image.fromarray(ids).save(root / 'instance_masks' / f'{key}.png')
    depth_preview = np.where(depth > 0, 24 + 231 * (1 - np.minimum(depth / 900, 1)), 0).astype(np.uint8)
    Image.fromarray(depth_preview).save(root / 'previews' / f'{key}-depth.png')
    Image.fromarray(PALETTE[semantic]).save(root / 'previews' / f'{key}-semantic.png')
    labels = ids.astype(np.uint32)
    colors = np.stack([(labels * 73 % 200) + 40, (labels * 131 % 200) + 40, (labels * 199 % 200) + 40], axis=-1)
    colors[ids == 0] = PALETTE[0]
    Image.fromarray(colors.astype(np.uint8)).save(root / 'previews' / f'{key}-instances.png')
    json_write(root / 'camera_metadata' / f'{key}.json', camera | {'sensor': 'simulated-pinhole-v1', 'depth_units': 'm', 'invalid_depth': 0})
    json_write(root / 'annotations' / f'{key}.json', frame)
    return frame


def public_frame(frame):
    return {key: frame[key] for key in ('id', 'environment', 'ordinal', 'split', 'camera')}


def coco_document(frames):
    lookup = {label: code for code, label in CLASSES.items()}
    images, annotations = [], []
    for index, frame in enumerate(frames, 1):
        camera = frame['camera']
        images.append(dict(id=index, file_name=f"images/{frame['id']}.png", width=camera['width'], height=camera['height']))
        for entry in frame['facts']['objects']:
            if entry['kind'] in ('terrain', 'water'):
                continue
            x1, y1, x2, y2 = entry['bbox']
            annotations.append(dict(id=len(annotations) + 1, image_id=index, category_id=lookup[entry['kind']], iscrowd=0,
                                    bbox=[x1, y1, x2 - x1, y2 - y1], area=entry['pixels'], instance_id=entry['instance_id']))
    return dict(images=images, annotations=annotations, categories=[dict(id=code, name=name) for code, name in CLASSES.items() if code >= 3])


def export(root: Path, config, planned, frames, questions, truth, check):
    import pyarrow as pa
    import pyarrow.parquet as pq

    jsonl_write(root / 'questions.jsonl', questions)
    jsonl_write(root / 'ground_truth.jsonl', truth)
    json_write(root / 'observations.json', [public_frame(frame) for frame in frames])
    json_write(root / 'annotations' / 'provenance.json', dict(config=config.model_dump(), environments=planned))
    json_write(root / 'annotations' / 'coco.json', coco_document(frames))
    category_counts = dict(Counter(item['category'] for item in questions))
    split_counts = {}
    for split in config.splits.model_dump():
        entries = [frame['id'] for frame in frames if frame['split'] == split]
        keys = [item['id'] for item in questions if item['split'] == split]
        split_counts[split] = dict(frames=len(entries), questions=len(keys))
        json_write(root / 'splits' / f'{split}.json', dict(frame_ids=entries, question_ids=keys))
    files = ['observations', 'questions', 'ground_truth']
    for name, rows in zip(files, ([public_frame(frame) for frame in frames], questions, truth)):
        table = pa.Table.from_pylist([dict(id=row['id'], payload=json.dumps(row, ensure_ascii=False)) for row in rows])
        pq.write_table(table, root / f'{name}.parquet')
    stats = dict(frames=len(frames), questions=len(questions), environments=len(planned), categories=category_counts, splits=split_counts,
                 artifact_bytes=sum(path.stat().st_size for path in root.rglob('*') if path.is_file() and path.suffix != '.zip'))
    json_write(root / 'statistics.json', stats)
    manifest = dict(schema_version='2.0', name=config.name, width=config.resolution, height=config.height,
                    classes=CLASSES, inputs=['images/', 'questions.jsonl'], answers='ground_truth.jsonl',
                    mask_encoding={'semantic': 'uint8 class ID', 'instance': 'uint16 instance ID, local to environment',
                                   'depth': 'float32 NumPy, camera-axis meters, 0 invalid'},
                    statistics='statistics.json', provenance='annotations/provenance.json')
    json_write(root / 'manifest.json', manifest)
    for filename, selected in [('dataset.zip', [p for p in root.rglob('*') if p.is_file() and p.suffix not in ('.zip', '.tmp')]),
                               ('parquet.zip', [root / f'{name}.parquet' for name in files])]:
        temporary = root / f'{filename}.tmp'
        try:
            with ZipFile(temporary, 'w', compression=ZIP_DEFLATED, compresslevel=3) as archive:
                for path in sorted(selected):
                    check()
                    archive.write(path, path.relative_to(root).as_posix())
            check()
            temporary.replace(root / filename)
        finally:
            temporary.unlink(missing_ok=True)
    return stats | {'archive_bytes': (root / 'dataset.zip').stat().st_size}
