import argparse
import json
from pathlib import Path
from time import sleep

from packages.agents.drone import MissionConfig
from packages.agents.studio import AgentStudio
from packages.agents.training import TrainConfig
from packages.datasets.artifacts import json_write, read_json


def wait(studio, identifier):
    while True:
        state = studio.run(identifier)
        if state['status'] in ('completed', 'failed', 'stopped'):
            if state['status'] == 'failed':
                raise RuntimeError(f"{state['config']['algorithm']} failed: {state['error']}. See {studio.runs / identifier / 'training.log'}")
            path = studio.runs / identifier / 'metrics.json'
            return state | {'measurements': read_json(path) if path.exists() else []}
        sleep(.6)


def main():
    parser = argparse.ArgumentParser(description='Run local TerraForge drone experiments')
    parser.add_argument('mode', choices=['bc', 'ppo', 'baselines', 'smoke'])
    parser.add_argument('--data-dir', type=Path)
    parser.add_argument('--report', type=Path)
    parser.add_argument('--device', choices=['auto', 'cpu', 'cuda'], default='cpu')
    parser.add_argument('--epochs', type=int, default=3)
    parser.add_argument('--steps', type=int, default=128)
    parser.add_argument('--episode-steps', type=int, default=24)
    parser.add_argument('--environments', type=int, default=2)
    parser.add_argument('--demos', type=int, default=4)
    args = parser.parse_args()
    studio = AgentStudio(args.data_dir)
    studio.start()
    try:
        results = []
        for algorithm in (['baselines', 'bc', 'ppo'] if args.mode == 'smoke' else [args.mode]):
            config = TrainConfig(algorithm=algorithm, device=args.device, epochs=args.epochs, timesteps=args.steps,
                                 environments=args.environments, demos=args.demos, mission=MissionConfig(max_steps=args.episode_steps))
            run = studio.start_run(config)
            print(f"Started {algorithm} {run['id']}", flush=True)
            finished = wait(studio, run['id'])
            results.append(finished)
            print(f"Finished {algorithm} with status {finished['status']}", flush=True)
            if args.mode == 'smoke' and finished['checkpoint']:
                reloaded = studio.evaluate_run(run['id'])
                results.append(wait(studio, reloaded['id']))
                print(f"Reloaded and evaluated {algorithm} checkpoint", flush=True)
        if args.report:
            args.report.parent.mkdir(parents=True, exist_ok=True)
            json_write(args.report, results)
        else:
            print(json.dumps(results, indent=2))
    finally:
        studio.close()


if __name__ == '__main__':
    main()
