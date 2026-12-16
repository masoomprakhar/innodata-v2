from uuid import UUID

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from packages.datasets.artifacts import jsonl_read, read_json
from packages.datasets.jobs import JobManager
from packages.evaluation.scoring import score
from packages.task_factory.schema import DatasetConfig, Submission

FRAME_FILES = {
    'rgb': ('images', '.png'), 'depth': ('previews', '-depth.png'), 'semantic': ('previews', '-semantic.png'),
    'instances': ('previews', '-instances.png'), 'depth-npy': ('depth', '.npy'),
    'semantic-png': ('semantic_masks', '.png'), 'instances-png': ('instance_masks', '.png'),
}
EXPORTS = {'zip': 'dataset.zip', 'coco': 'annotations/coco.json', 'parquet': 'parquet.zip',
           'jsonl': 'questions.jsonl', 'manifest': 'manifest.json'}


def router(manager: JobManager):
    routes = APIRouter(prefix='/api/visual', tags=['Visual Task Factory'])

    def job(key):
        try:
            return manager.get(key.hex)
        except KeyError as error:
            raise HTTPException(404, 'Dataset job not found') from error

    def completed(key):
        state = job(key)
        if state['status'] != 'completed':
            raise HTTPException(409, 'The dataset must finish before questions or export are available')
        return manager.folder(key.hex)

    def action(call, *args):
        try:
            return call(*args)
        except ValueError as error:
            raise HTTPException(409, str(error)) from error

    def find_question(rows, key):
        match = next((row for row in rows if row['id'] == key), None)
        if match is None:
            raise HTTPException(404, 'Question not found')
        return match

    @routes.get('/jobs')
    def jobs():
        return manager.list()

    @routes.post('/jobs', status_code=202)
    def create(config: DatasetConfig):
        return action(manager.create, config)

    @routes.get('/jobs/{key}')
    def status(key: UUID):
        return job(key)

    @routes.post('/jobs/{key}/cancel')
    def cancel(key: UUID):
        job(key)
        return action(manager.cancel, key.hex)

    @routes.post('/jobs/{key}/resume')
    def resume(key: UUID):
        job(key)
        return action(manager.resume, key.hex)

    @routes.get('/jobs/{key}/frames')
    def frames(key: UUID):
        job(key)
        return manager.frames(key.hex)

    @routes.get('/jobs/{key}/frames/{frame}/asset/{mode}')
    def asset(key: UUID, frame: str, mode: str):
        job(key)
        if mode not in FRAME_FILES or len(frame) != 11 or not frame.startswith('obs-') or not frame[4:7].isdigit() or frame[7] != '-' or not frame[8:].isdigit():
            raise HTTPException(404, 'Observation asset not found')
        root = manager.folder(key.hex)
        annotation = root / 'annotations' / f'{frame}.json'
        if not annotation.is_file():
            raise HTTPException(404, 'Observation frame not found')
        folder, suffix = FRAME_FILES[mode]
        return FileResponse(root / folder / f'{frame}{suffix}')

    @routes.get('/jobs/{key}/frames/{frame}/annotations')
    def annotations(key: UUID, frame: str):
        job(key)
        if frame not in {item['id'] for item in manager.frames(key.hex)}:
            raise HTTPException(404, 'Observation frame not found')
        facts = read_json(manager.folder(key.hex) / 'annotations' / f'{frame}.json')['facts']
        return {'objects': facts['objects']}

    @routes.get('/jobs/{key}/questions')
    def questions(key: UUID):
        return jsonl_read(completed(key) / 'questions.jsonl')

    @routes.get('/jobs/{key}/questions/{question}/answer')
    def answer(key: UUID, question: str):
        return find_question(jsonl_read(completed(key) / 'ground_truth.jsonl'), question)

    @routes.post('/jobs/{key}/questions/{question}/score')
    def evaluate(key: UUID, question: str, body: Submission):
        truth = find_question(jsonl_read(completed(key) / 'ground_truth.jsonl'), question)
        return score(body.answer, truth, body.confidence)

    @routes.get('/jobs/{key}/export/{kind}')
    def download(key: UUID, kind: str):
        root = completed(key)
        if kind not in EXPORTS:
            raise HTTPException(404, 'Export format not found')
        relative = EXPORTS[kind]
        return FileResponse(root / relative, filename=relative.split('/')[-1])

    return routes
