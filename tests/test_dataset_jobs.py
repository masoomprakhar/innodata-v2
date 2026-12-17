import base64
import io
from threading import Event
from time import monotonic, sleep
from zipfile import ZipFile

import pytest
from PIL import Image

from packages.datasets.jobs import JobManager
from packages.datasets.renderer import Cancelled
from packages.simulation.schema import Parameters
from packages.task_factory.schema import DatasetConfig
from scripts.sample_dataset import verify


@pytest.mark.parametrize('snapshot', [False, True])
def test_job_cancels_resumes_and_preserves_completed_frames(tmp_path, snapshot):
    paused_at_second_frame = Event()
    calls = []

    class RendererFixture:
        def __init__(self, cancel, _):
            self.cancel = cancel

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def frame(self, payload):
            calls.append(payload['world']['elapsed'])
            if len(calls) == 2:
                paused_at_second_frame.set()
                if self.cancel.wait(12):
                    raise Cancelled
                raise TimeoutError('The test did not cancel the capture')
            width, height = payload['width'], payload['height']

            def png(background, foreground):
                image = Image.new('RGB', (width, height), background)
                image.paste(foreground, (7, 8, 27, 25))
                stream = io.BytesIO()
                image.save(stream, format='PNG')
                return base64.b64encode(stream.getvalue()).decode()

            kind = payload['world']['layout']['buildings'][0]['kind']
            building_class = dict(house=7, apartment=8, hospital=9, shelter=10, barn=11)[kind]
            return dict(rgb=png((33, 55, 43), (153, 58, 58)), mask=png((65, 156, 1), (1, 0, building_class)),
                        depth=png((160, 134, 1), (144, 95, 1)), camera=dict(width=width, height=height,
                        elapsed=payload['world']['elapsed'], position=[0, 75, 0], view='satellite'))

    manager = JobManager(tmp_path, RendererFixture)
    manager.start()
    try:
        config = DatasetConfig(environments=1, presets=['village'], observations=2, questions=12, resolution=256)
        if snapshot:
            config = DatasetConfig(environments=1, presets=['village'], observations=2, questions=12, resolution=256,
                                   fixed_world_seed=81237, scenario_parameters=Parameters(speed=4), scenario_elapsed=12.5)
        key = manager.create(config)['id']

        def wait_for(status):
            deadline = monotonic() + 24
            while monotonic() < deadline:
                job = manager.get(key)
                if job['status'] == status:
                    return job
                assert job['status'] != 'failed', job['error']
                sleep(.05)
            raise AssertionError(f'Job did not reach {status}: {manager.get(key)}')

        assert paused_at_second_frame.wait(12)
        manager.cancel(key)
        assert wait_for('cancelled')['completed_frames'] == 1
        original = manager.folder(key) / 'images' / 'obs-001-001.png'
        modified = original.stat().st_mtime_ns
        manager.resume(key)
        assert wait_for('completed')['statistics']['questions'] == 12
        elapsed = 12.5 if snapshot else 60
        assert calls == [0, elapsed, elapsed]
        assert original.stat().st_mtime_ns == modified
        artifact = manager.folder(key) / 'dataset.zip'
        assert verify(artifact)['frames'] == 2
        with ZipFile(artifact) as dataset:
            assert 'ground_truth.jsonl' in dataset.namelist()
    finally:
        manager.close()

    restarted = JobManager(tmp_path, RendererFixture)
    restarted.start()
    try:
        assert restarted.get(key)['status'] == 'completed'
        assert len(restarted.frames(key)) == 2
        if snapshot:
            single = restarted.create(config.model_copy(update={'observations': 1, 'questions': 1}))['id']
            deadline = monotonic() + 12
            while monotonic() < deadline and restarted.get(single)['status'] in {'queued', 'running'}:
                sleep(.05)
            assert restarted.get(single)['status'] == 'completed'
            assert calls[-1] == 12.5
    finally:
        restarted.close()
