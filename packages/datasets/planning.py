from collections import Counter
from random import Random


def plan_environments(config):
    rng = Random(config.seed)
    families = config.presets.copy()
    rng.shuffle(families)
    weights = {name: fraction for name, fraction in config.splits.model_dump().items() if fraction}
    splits = sorted(weights, key=lambda name: -weights[name])
    assignment = dict(zip(families, splits))
    for family in families[len(splits):]:
        counts = Counter(assignment.values())
        assignment[family] = max(splits, key=lambda name: weights[name] / 100 - counts[name] / len(families))
    counts = Counter(assignment.values())
    individual = Counter(families)
    while len(families) < config.environments:
        split = max(splits, key=lambda name: weights[name] * config.environments / 100 - counts[name])
        family = min((key for key in assignment if assignment[key] == split), key=individual.get)
        families.append(family)
        individual[family] += 1
        counts[split] += 1
    seeds = set()
    planned = []
    for index, preset in enumerate(families):
        seed = config.fixed_world_seed if config.fixed_world_seed is not None else config.seed if config.curriculum_pool else rng.getrandbits(32)
        while seed in seeds:
            seed = rng.getrandbits(32)
        seeds.add(seed)
        weather_names = sorted(config.weather)
        weather = rng.choices(weather_names, weights=[config.weather[name] for name in weather_names])[0]
        planned.append(dict(id=f'env-{index + 1:03}', preset=preset, seed=seed, weather=weather, split=assignment[preset]))
    return planned
