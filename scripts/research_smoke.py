import argparse
import json
from pathlib import Path
from time import monotonic, sleep
from urllib.error import URLError
from urllib.request import Request, urlopen

from packages.datasets.artifacts import json_write


def smoke(origin, output, reuse=False):
    def request(path, body=None):
        headers = {'Content-Type': 'application/json'}
        with urlopen(Request(origin.rstrip('/') + '/api' + path, json.dumps(body).encode() if body is not None else None, headers), timeout=15) as response:
            return json.load(response)

    def wait(path):
        deadline = monotonic() + 240
        while monotonic() < deadline:
            try:
                state = request(path)
            except (TimeoutError, URLError):
                sleep(1)
                continue
            if state['status'] == 'completed':
                return state
            if state['status'] in ('failed', 'cancelled'):
                raise RuntimeError(state.get('error') or state['status'])
            sleep(1)
        raise TimeoutError(path)

    def experiment(kind, body, match=None):
        if reuse and match:
            for item in request('/research/runs'):
                if item['kind'] == kind and item['status'] == 'completed':
                    saved = request(f'/research/runs/{item["id"]}')
                    if match(saved['result']):
                        return saved
        job = request('/research/' + kind, body)
        print(f'{kind}: {job["id"]}', flush=True)
        return wait(f'/research/runs/{job["id"]}')

    sample = next(job for job in request('/visual/jobs') if job['status'] == 'completed' and job['statistics']['questions'] == 54)
    evaluation = experiment('evaluation', dict(dataset=sample['id'], provider='heuristic'),
                            lambda row: row['provider'] == 'heuristic' and row['summary']['predictions'] == 54)
    training = experiment('training', dict(epochs=8), lambda row: row['epochs'] == 8)
    mission = experiment('mission', dict(mode='planner', mission={'max_steps': 8}, horizon=2), lambda row: row['mode'] == 'planner' and len(row['trace']) == 8)
    vla = experiment('mission', dict(mode='vla', mission={'max_steps': 8}), lambda row: row['mode'] == 'vla' and len(row['trace']) <= 8)
    branch_body = dict(episode=mission['result']['episode'], frame=2, actions=[7, 0, 8])
    branch = experiment('branch', branch_body)
    replay = experiment('branch', branch_body)
    if branch['result'] != replay['result']:
        raise AssertionError('The repeated counterfactual branch differed')
    team = experiment('cooperation', dict(mission={'max_steps': 8}, drones=3, messages=24, dropout=True),
                      lambda row: len(row['history']) == 8 and len(row['drones']) == 3 and row['drones'][-1]['status'] == 'dropped')
    scenario = request('/research/curriculum', dict(evaluation=evaluation['id'], difficulty=6, pool='adaptive_validation'))
    targeted = wait(f'/visual/jobs/{scenario["dataset"]}')
    report = dict(visual_evaluation=evaluation['result']['summary'], training=training['result'], planner=mission['result']['metrics'],
                  planning_steps=sum(bool(row['candidates']) for row in mission['result']['trace']), vla=vla['result']['metrics'],
                  branch={key: branch['result'][key] for key in ('coverage_difference', 'reward_difference')}, branch_reproducible=True,
                  cooperation=team['result']['history'][-1], curriculum=dict(category=scenario['category'], pool=scenario['pool'],
                  evidence=scenario['evidence'], seed=scenario['seed'], frames=targeted['statistics']['frames'], questions=targeted['statistics']['questions']))
    output.parent.mkdir(parents=True, exist_ok=True)
    json_write(output, report)
    print(json.dumps(report, indent=2), flush=True)


def main():
    parser = argparse.ArgumentParser(description='Run offline Step 4 research checks against TerraForge')
    parser.add_argument('--api', default='http://127.0.0.1:8000')
    parser.add_argument('--output', type=Path, default=Path('.cache/research-smoke.json'))
    parser.add_argument('--reuse', action='store_true', help='Reuse matching completed runs in the current local workspace')
    args = parser.parse_args()
    smoke(args.api, args.output, args.reuse)


if __name__ == '__main__':
    main()
