import argparse
import json
import traceback
from pathlib import Path

import numpy as np

from packages.datasets.artifacts import json_write, read_json

from .baselines import POLICIES, Baseline
from .drone import TerraForgeDroneEnv
from .episodes import EpisodeStore, transition, unpack_obs
from .training import TrainConfig, holdout_seeds


def rollout(config, seed, policy, store=None, source=None):
    env = TerraForgeDroneEnv(config)
    try:
        obs, _ = env.reset(seed=seed)
        action_for = Baseline(policy, seed, config.max_steps) if isinstance(policy, str) else policy
        rows = []
        while True:
            pose = env.pose()
            action = int(action_for(obs))
            upcoming, reward, terminated, truncated, info = env.step(action)
            if store:
                rows.append(transition(len(rows), action, obs, pose, upcoming, env.pose(), reward, info, terminated, truncated))
            obs = upcoming
            if terminated or truncated:
                episode = store.save(env, rows, source, policy if isinstance(policy, str) else 'checkpoint') if store else None
                return info, episode
    finally:
        env.close()


def aggregate(items):
    return dict(episodes=len(items), mean_episode_reward=float(np.mean([item['total_reward'] for item in items])),
                success_rate=float(np.mean([item['success'] for item in items])), coverage=float(np.mean([item['coverage'] for item in items])),
                energy=float(np.mean([item['energy'] for item in items])), collisions=sum(item['collisions'] for item in items))


class Run:
    def __init__(self, folder):
        self.folder = folder
        self.meta = read_json(folder / 'run.json')
        self.config = TrainConfig.model_validate(self.meta['config'])
        self.store = EpisodeStore(folder.parent.parent)
        self.metrics = read_json(folder / 'metrics.json') if (folder / 'metrics.json').exists() else []

    def publish(self, **changes):
        self.meta.update(changes)
        json_write(self.folder / 'run.json', self.meta)

    def emit(self, **point):
        self.metrics.append(point)
        json_write(self.folder / 'metrics.json', self.metrics)
        print(json.dumps(point), flush=True)

    def stopping(self):
        return (self.folder / 'stop').exists()

    def evaluate(self, policy, seeds, label, save=False):
        results = []
        for seed in seeds:
            if self.stopping():
                break
            metrics, episode = rollout(self.config.mission, seed, policy, self.store if save else None, 'evaluation')
            results.append(metrics | {'world_seed': seed, 'episode_id': episode['id'] if episode else None})
        if results:
            self.emit(kind='evaluation', policy=label, seeds=[item['world_seed'] for item in results],
                      replay_ids=[item['episode_id'] for item in results if item['episode_id']], **aggregate(results))


def setup_torch(config):
    import torch

    torch.set_num_threads(2)
    torch.manual_seed(config.seed)
    device = 'cuda' if config.device == 'auto' and torch.cuda.is_available() else 'cpu' if config.device == 'auto' else config.device
    if device == 'cuda' and not torch.cuda.is_available():
        raise RuntimeError('CUDA is unavailable in this PyTorch installation. Select CPU or install a CUDA build.')
    return torch, device


def demonstrations(run):
    folder = run.folder / 'demonstrations.json'
    if folder.exists():
        return read_json(folder)
    human = [item for item in run.store.list() if item['source'] == 'human' and item['world_seed'] < 2_000_000_000]
    selected = human[:20] if len(human) >= 2 else []
    if not selected:
        generator = np.random.default_rng(run.config.seed)
        seeds = generator.choice(100_000_000, size=run.config.demos, replace=False)
        for index, seed in enumerate(seeds):
            if run.stopping():
                return None
            _, episode = rollout(run.config.mission, int(seed), 'frontier' if index % 3 else 'sweep', run.store, 'heuristic')
            selected.append(episode)
    shuffled = np.random.default_rng(run.config.seed).permutation(len(selected)).tolist()
    validation_count = max(1, len(selected) // 4)
    cut = dict(train=[selected[i]['id'] for i in shuffled[validation_count:]],
               validation=[selected[i]['id'] for i in shuffled[:validation_count]],
               source=selected[0]['source'], world_seeds=sorted({item['world_seed'] for item in selected}))
    json_write(folder, cut)
    return cut


def behaviour_clone(run):
    from torch.utils.data import DataLoader, TensorDataset
    from torch.utils.tensorboard import SummaryWriter

    from .models import BehaviourPolicy

    torch, device = setup_torch(run.config)
    split = demonstrations(run)
    if split is None:
        return

    def loader(keys, shuffle):
        rows = [row for key in keys for row in run.store.rows(key)]
        obs = [unpack_obs(row['previous']) for row in rows]
        data = [torch.from_numpy(np.stack([view[name] for view in obs])) for name in ('rgb', 'depth', 'sensors')]
        return DataLoader(TensorDataset(*data, torch.tensor([row['action'] for row in rows])), batch_size=32, shuffle=shuffle)

    train, valid = loader(split['train'], True), loader(split['validation'], False)
    model = BehaviourPolicy().to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=run.config.learning_rate)
    checkpoint = run.folder / 'policy.pt'
    current_epoch = steps = 0
    if checkpoint.exists():
        saved = torch.load(checkpoint, map_location=device, weights_only=True)
        model.load_state_dict(saved['model'])
        optimizer.load_state_dict(saved['optimizer'])
        current_epoch, steps = saved['epoch'], saved['steps']
    seeds = holdout_seeds(split['world_seeds'])
    run.publish(device=device, eval_seeds=seeds, training_seeds=split['world_seeds'], demonstration_source=split['source'])

    with SummaryWriter(str(run.folder / 'tensorboard')) as writer:
        for epoch in range(current_epoch + 1, current_epoch + run.config.epochs + 1):
            if run.stopping():
                break
            model.train()
            losses, correct, count = [], 0, 0
            for rgb, depth, sensors, action in train:
                if run.stopping():
                    break
                target = action.to(device)
                output = model(rgb.to(device), depth.to(device), sensors.to(device))
                loss = torch.nn.functional.cross_entropy(output, target)
                optimizer.zero_grad()
                loss.backward()
                optimizer.step()
                losses.append(loss.item() * len(target))
                correct += int((output.argmax(1) == target).sum())
                count += len(target)
            if not count:
                break
            steps += count
            model.eval()
            v_loss, v_correct, v_count = 0., 0, 0
            with torch.inference_mode():
                for rgb, depth, sensors, action in valid:
                    target = action.to(device)
                    output = model(rgb.to(device), depth.to(device), sensors.to(device))
                    v_loss += torch.nn.functional.cross_entropy(output, target, reduction='sum').item()
                    v_correct += int((output.argmax(1) == target).sum())
                    v_count += len(target)
            metrics = dict(train_loss=sum(losses) / count, validation_loss=v_loss / v_count,
                           train_accuracy=correct / count, validation_accuracy=v_correct / v_count)
            for name, value in metrics.items():
                writer.add_scalar(f'bc/{name}', epoch, value)
            run.emit(kind='training', epoch=epoch, steps=steps, episodes=len(split['train']), **metrics)
            temporary = checkpoint.with_suffix('.tmp')
            torch.save(dict(model=model.state_dict(), optimizer=optimizer.state_dict(), epoch=epoch, steps=steps), temporary)
            temporary.replace(checkpoint)
            run.publish(checkpoint=checkpoint.name)
    model.eval()
    run.evaluate(model.predict, seeds, 'bc')


def reinforce(run):
    from stable_baselines3 import PPO
    from stable_baselines3.common.callbacks import BaseCallback
    from stable_baselines3.common.vec_env import DummyVecEnv, VecMonitor

    from .ppo import DroneExtractor

    _, device = setup_torch(run.config)
    fixed = run.config.training_world_seed
    seeds = [fixed] if fixed is not None else [int(value) for value in np.random.default_rng(run.config.seed).choice(99_000_000, size=12, replace=False)]
    holdout = holdout_seeds(seeds)
    config = run.config

    def make(index):
        return lambda: TerraForgeDroneEnv(config.mission, world_seeds=seeds[index::config.environments] or seeds)

    env = VecMonitor(DummyVecEnv([make(index) for index in range(config.environments)]))
    checkpoint = run.folder / 'policy.zip'
    run.publish(device=device, training_seeds=seeds, eval_seeds=holdout)

    class Updates(BaseCallback):
        def __init__(self):
            super().__init__()
            self.completed = []
            self.episode_count = max((item.get('episodes', 0) for item in run.metrics if item['kind'] == 'training'), default=0)

        def _on_step(self):
            for done, info in zip(self.locals['dones'], self.locals['infos']):
                if done:
                    self.completed.append(info)
                    self.episode_count += 1
            return not run.stopping()

        def _on_rollout_end(self):
            aggregate_metrics = aggregate(self.completed[-30:]) if self.completed else {}
            aggregate_metrics.pop('episodes', None)
            self.logger.record('terraforge/coverage', aggregate_metrics.get('coverage', 0))
            losses = {name: float(self.logger.name_to_value[f'train/{name}']) for name in ('loss', 'value_loss', 'policy_gradient_loss')
                      if f'train/{name}' in self.logger.name_to_value}
            run.emit(kind='training', steps=self.num_timesteps, episodes=self.episode_count, **aggregate_metrics, **losses)

        def _on_rollout_start(self):
            if self.n_calls:
                save(self.model)
            if self.n_calls and self.n_calls % 1024 == 0:
                run.evaluate(lambda obs: self.model.predict(obs, deterministic=True)[0].item(), holdout, 'ppo')

    def save(model):
        temporary = checkpoint.with_name('policy.tmp.zip')
        model.save(temporary)
        temporary.replace(checkpoint)
        run.publish(checkpoint=checkpoint.name)

    try:
        if checkpoint.exists():
            model = PPO.load(checkpoint, env=env, device=device)
        else:
            model = PPO('MultiInputPolicy', env, policy_kwargs={'features_extractor_class': DroneExtractor}, seed=config.seed,
                        n_steps=32, n_epochs=2, batch_size=32, device=device, learning_rate=config.learning_rate,
                        tensorboard_log=str(run.folder / 'tensorboard'))
        model.learn(config.timesteps, callback=Updates(), reset_num_timesteps=False)
        save(model)
        run.evaluate(lambda obs: model.predict(obs, deterministic=True)[0].item(), holdout, 'ppo')
    finally:
        env.close()


def checkpoint_evaluation(run):
    key = run.meta['parent']
    folder = run.folder.parent / key
    origin = read_json(folder / 'run.json')
    algorithm = origin['config']['algorithm']
    checkpoint = folder / {'bc': 'policy.pt', 'ppo': 'policy.zip'}[algorithm]
    torch, device = setup_torch(run.config)
    if algorithm == 'bc':
        from .models import BehaviourPolicy

        model = BehaviourPolicy().to(device)
        model.load_state_dict(torch.load(checkpoint, map_location=device, weights_only=True)['model'])
        model.eval()
        policy = model.predict
    else:
        from stable_baselines3 import PPO

        model = PPO.load(checkpoint, device=device)

        def policy(obs):
            return model.predict(obs, deterministic=True)[0].item()

    seeds = origin['eval_seeds']
    run.publish(device=device, eval_seeds=seeds)
    run.evaluate(policy, seeds, algorithm, save=True)


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('run', type=Path)
    run = Run(cli.parse_args().run.resolve())
    run.publish(status='running', error=None)
    try:
        algorithm = run.config.algorithm
        if algorithm == 'baselines':
            for policy in POLICIES:
                run.evaluate(policy, holdout_seeds(set()), policy, save=True)
        else:
            {'bc': behaviour_clone, 'ppo': reinforce, 'evaluate': checkpoint_evaluation}[algorithm](run)
        run.publish(status='stopped' if run.stopping() else 'completed')
    except Exception as error:
        run.publish(status='failed', error=str(error)[:2000])
        traceback.print_exc()
        raise SystemExit(1) from error


if __name__ == '__main__':
    main()
