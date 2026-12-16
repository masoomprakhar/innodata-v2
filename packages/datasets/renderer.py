import json
import os
import subprocess
from pathlib import Path
from queue import Empty, Queue
from threading import Thread
from time import monotonic

ROOT = Path(__file__).resolve().parents[2]


class Cancelled(Exception):
    pass


class Renderer:
    def __init__(self, cancel, path):
        self.cancel = cancel
        self.log_path = path
        self.responses = Queue()
        self.ready = False

    def __enter__(self):
        self.log = self.log_path.open('ab')
        try:
            self.process = subprocess.Popen(
                ['node', str(ROOT / 'scripts/render-worker.mjs')], cwd=ROOT,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.log, encoding='utf-8',
                env=os.environ | {'TERRAFORGE_RENDER_HANDSHAKE': '1'},
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0,
            )
        except BaseException:
            self.log.close()
            raise
        self.reader = Thread(target=self._read, daemon=True)
        self.reader.start()
        return self

    def _read(self):
        try:
            for line in self.process.stdout:
                self.responses.put(line)
        finally:
            self.responses.put(None)

    def frame(self, payload):
        if not self.ready:
            self.ready = self._response(100).get('ready') is True
            if not self.ready:
                raise RuntimeError('The capture worker did not initialize properly')
        if self.cancel.is_set():
            raise Cancelled
        try:
            self.process.stdin.write(json.dumps(payload, separators=(',', ':')) + '\n')
            self.process.stdin.flush()
        except (BrokenPipeError, OSError):
            pass  # The worker can report a startup error before closing stdin.
        return self._response(100)['frame']

    def _response(self, timeout):
        deadline = monotonic() + timeout
        while monotonic() < deadline:
            if self.cancel.is_set():
                raise Cancelled
            try:
                response = self.responses.get(timeout=0.25)
            except Empty:
                continue
            if response is None:
                raise RuntimeError('Capture worker stopped. Install Chromium with npx playwright install chromium or set TERRAFORGE_BROWSER_CHANNEL.')
            result = json.loads(response)
            if 'error' in result:
                raise RuntimeError(result['error'])
            return result
        raise TimeoutError('The capture worker did not respond within 100 seconds.')

    def __exit__(self, *_):
        try:
            self.process.stdin.close()
        except OSError:
            pass
        try:
            self.process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait(timeout=5)
        self.reader.join(timeout=2)
        self.process.stdout.close()
        self.log.close()
