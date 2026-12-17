import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path
from time import sleep

ROOT = Path(__file__).resolve().parents[1]


def main():
    cli = argparse.ArgumentParser(description='Run the TerraForge API and web application locally')
    cli.add_argument('--dev', action='store_true', help='Run Next development mode instead of the built web app')
    args = cli.parse_args()
    node = shutil.which('node')
    if not node or not (ROOT / 'node_modules/next/dist/bin/next').is_file():
        cli.error('Install Node.js and run npm ci first')
    if not args.dev and not (ROOT / 'apps/web/.next/BUILD_ID').is_file():
        cli.error('Run npm run build first, or use --dev')
    env = os.environ | {'NEXT_TELEMETRY_DISABLED': '1'}
    commands = [[sys.executable, '-m', 'uvicorn', 'apps.api.main:app', '--host', '127.0.0.1', '--port', '8000', '--timeout-graceful-shutdown', '20'],
                [node, 'node_modules/next/dist/bin/next', 'dev' if args.dev else 'start', 'apps/web', '--hostname', '127.0.0.1']]
    processes = []
    try:
        for command in commands:
            processes.append(subprocess.Popen(command, cwd=ROOT, env=env))
        print('TerraForge http://127.0.0.1:3000 · Ctrl+C to stop', flush=True)
        while all(child.poll() is None for child in processes):
            sleep(.5)
        return next((child.returncode for child in processes if child.returncode is not None), 1)
    except KeyboardInterrupt:
        return 0
    finally:
        for child in reversed(processes):
            if child.poll() is None:
                child.terminate()
        for child in reversed(processes):
            try:
                child.wait(timeout=25)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


if __name__ == '__main__':
    raise SystemExit(main())
