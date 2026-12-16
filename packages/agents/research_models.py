import hashlib
import json
import re

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from .drone import Action
from .episodes import unpack_obs
from .models import SensorEncoder
from .sensors import FAR

WIDTH = 4
LATENT = WIDTH * WIDTH * 4


def visual_tensor(obs):
    data = np.concatenate([obs['rgb'].astype(np.float32) / 255, obs['depth'] / FAR], axis=-1)
    return torch.from_numpy(np.ascontiguousarray(data.transpose(2, 0, 1))).unsqueeze(0)


def target_latent(observation):
    # A fixed perceptual target makes a constant trainable encoder insufficient.
    return F.adaptive_avg_pool2d(visual_tensor(observation), (WIDTH, WIDTH)).flatten()[None]


class WorldModel(nn.Module):
    def __init__(self):
        super().__init__()
        self.visual = nn.Sequential(nn.Conv2d(4, 16, 3, 2), nn.ReLU(), nn.Conv2d(16, 16, 3, 2), nn.ReLU(),
                                    nn.AdaptiveAvgPool2d(2), nn.Flatten(), nn.Linear(64, LATENT))
        self.actions = nn.Embedding(len(Action), 12)
        self.dynamics = nn.GRUCell(12, LATENT)
        self.next_view = nn.Linear(LATENT, LATENT)
        self.outcomes = nn.Linear(LATENT, 3)

    def advance(self, hidden, action):
        hidden = self.dynamics(self.actions(action), hidden)
        return hidden, self.next_view(hidden), self.outcomes(hidden)


def words(text):
    ids = [1 + int.from_bytes(hashlib.blake2s(word.encode(), digest_size=4).digest(), 'little') % 511
           for word in re.findall(r'\w+', text.lower())[:32]]
    return torch.tensor([ids + [0] * (32 - len(ids))])


class VLA(nn.Module):
    def __init__(self):
        super().__init__()
        self.encoder = SensorEncoder()
        self.instructions = nn.Embedding(512, 20, padding_idx=0)
        self.temporal = nn.GRU(84, 64, batch_first=True)
        self.head = nn.Linear(64, len(Action))

    def forward(self, obs, text):
        rgb = torch.from_numpy(np.stack([view['rgb'] for view in obs])).float() / 255
        depth = torch.from_numpy(np.stack([view['depth'] for view in obs]))
        sensors = torch.from_numpy(np.stack([view['sensors'] for view in obs]))
        meaning = self.instructions(words(text)).sum(1) / max(1, len(re.findall(r'\w+', text)))
        features = self.encoder(rgb, depth, sensors)
        sequence = torch.cat([features, meaning.expand(len(obs), -1)], dim=1).unsqueeze(0)
        return self.head(self.temporal(sequence)[0][0])


def split_episodes(store):
    groups = {}
    for item in store.list():
        if item['source'] in ('human', 'heuristic') and item['world_seed'] < 3_000_000_000:
            groups.setdefault(item['world_seed'], []).append(item)
    seeds = sorted(groups)[-12:]
    if len(seeds) < 3:
        raise ValueError('Record or generate demonstrations on at least three different world seeds in Step 3.')
    heldout = set(seeds[::4])
    train = [item for seed in seeds if seed not in heldout for item in groups[seed][:2]]
    test = [item for seed in seeds if seed in heldout for item in groups[seed][:2]]
    return train, test


def sequences(store, items):
    for item in items:
        rows = store.rows(item['id'])
        for start in range(0, len(rows), 4):
            group = rows[start:start + 4]
            obs = [unpack_obs(row['previous']) for row in group]
            nxt = [unpack_obs(row['next']) for row in group]
            yield group, obs, nxt, item['instruction']


def targets(row):
    metric = json.loads(row['metrics'])['reward_breakdown']
    return torch.tensor([[metric.get('information', 0), row['reward'] / 10,
                          max(0, row['previous']['sensors'][12] - row['next']['sensors'][12]) * 100]])


def train_models(store, path, epochs, publish):
    torch.set_num_threads(2)
    torch.manual_seed(414)
    train, holdout = split_episodes(store)
    world, vla = WorldModel(), VLA()
    optimizer = torch.optim.Adam(list(world.parameters()) + list(vla.parameters()), lr=.002)
    train_rows = list(sequences(store, train))
    valid_rows = list(sequences(store, holdout))
    for epoch in range(epochs):
        loss_sum = 0.
        for rows, obs, nxt, text in train_rows:
            hidden = world.visual(visual_tensor(obs[0]))
            loss = F.mse_loss(hidden, target_latent(obs[0]))
            actions = torch.tensor([row['action'] for row in rows])
            loss = loss + F.cross_entropy(vla(obs, text), actions)
            for row, view in zip(rows, nxt):
                hidden, estimate, outcome = world.advance(hidden, torch.tensor([row['action']]))
                loss = loss + F.mse_loss(estimate, target_latent(view)) + .45 * F.mse_loss(outcome, targets(row))
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            loss_sum += loss.item()
        publish(epoch=epoch + 1, train_loss=loss_sum / len(train_rows))
    errors = [[] for _ in range(4)]
    persistence = [[] for _ in range(4)]
    info_errors, reward_errors = [], []
    good = count = 0
    with torch.inference_mode():
        for rows, obs, nxt, text in valid_rows:
            hidden = world.visual(visual_tensor(obs[0]))
            baseline = target_latent(obs[0])
            actions = torch.tensor([row['action'] for row in rows])
            good += int((vla(obs, text).argmax(1) == actions).sum())
            count += len(rows)
            for step, (row, view) in enumerate(zip(rows, nxt)):
                hidden, estimate, outcome = world.advance(hidden, torch.tensor([row['action']]))
                actual = target_latent(view)
                errors[step].append(F.mse_loss(estimate, actual).item())
                persistence[step].append(F.mse_loss(baseline, actual).item())
                info_errors.append(abs(outcome[0, 0].item() - targets(row)[0, 0].item()))
                reward_errors.append(10 * abs(outcome[0, 1].item() - targets(row)[0, 1].item()))
    report = dict(epochs=epochs, train_episodes=len(train), heldout_episodes=len(holdout),
                  train_seeds=sorted({item['world_seed'] for item in train}), heldout_seeds=sorted({item['world_seed'] for item in holdout}),
                  latent_mse=[float(np.mean(bucket)) if bucket else None for bucket in errors],
                  persistence_mse=[float(np.mean(bucket)) if bucket else None for bucket in persistence],
                  horizon_counts=list(map(len, errors)), information_mae=float(np.mean(info_errors)),
                  reward_mae=float(np.mean(reward_errors)), vla_accuracy=good / count, validation_actions=count)
    temporary = path.with_suffix('.tmp')
    torch.save(dict(world=world.state_dict(), vla=vla.state_dict()), temporary)
    temporary.replace(path)
    return report


def load_models(path):
    torch.set_num_threads(2)
    try:
        saved = torch.load(path, map_location='cpu', weights_only=True)
    except FileNotFoundError:
        raise ValueError('Train the world model and VLA-lite checkpoint first.') from None
    world, vla = WorldModel(), VLA()
    world.load_state_dict(saved['world'])
    vla.load_state_dict(saved['vla'])
    return world.eval(), vla.eval()


@torch.inference_mode()
def rank_actions(model, observation, horizon=2, can_finish=False):
    hidden = model.visual(visual_tensor(observation))
    movement = [action for action in Action if action != Action.FINISH_MISSION]
    allowed = list(Action) if can_finish else movement
    ranked = []
    for action in allowed:
        state, vector, estimate = model.advance(hidden, torch.tensor([action]))
        information, reward, energy = estimate[0].tolist()
        progress = max(0, information)
        score = .65 * progress + reward - .20 * max(0, energy)
        for _ in range(1, horizon if action != Action.FINISH_MISSION else 1):
            options = [model.advance(state, torch.tensor([choice])) for choice in movement]
            state, _, forecast = max(options, key=lambda row: (.65 * row[2][0, 0] + row[2][0, 1] - .2 * row[2][0, 2]).item())
            score += .6 * (.65 * max(0, forecast[0, 0].item()) + forecast[0, 1].item() - .20 * max(0, forecast[0, 2].item()))
        ranked.append(dict(action=action.name, score=score, information=information, progress=progress, reward=reward * 10,
                           energy_percent=max(0, energy), embedding=vector[0].tolist()))
    return sorted(ranked, key=lambda row: -row['score'])
