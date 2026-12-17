# Experiment results

| Experiment | Measured result |
| --- | --- |
| Reference capture | 12 synchronized frames, 54 questions, and 3 isolated preset families |
| Step 3 CPU run | Fixed sweep succeeded in 2 of 3 held-out missions. BC and PPO succeeded in 0 of 3 each. Both checkpoints reloaded. |
| Step 4 CPU run | RGB baseline answered 8 of 54 correctly and abstained on 46. VLA-lite predicted 14 of 24 actions on one held-out demonstration. |
| Step 4 counterfactual and curriculum | Two identical branch executions matched. The adaptive validation job generated 6 frames and 3 questions. |

[Step 3 raw measurements](docs/experiments/step-3-cpu.json) · [Step 4 raw measurements](docs/experiments/step-4-cpu.json)

## Guided demo benchmark

The live riverside demo captured four aligned sensor frames and generated 14 verified questions. The simulated flood increased flooded land from 0.0% to 53.0%, and dataset validation reported no issues.

The riverside benchmark used seed `240517`, a water level of 7.5 m, and a shared 16-action budget. The first sensor observations matched exactly. Each controller has one recorded mission in this comparison.

| Controller | Mission result | Coverage | Reward | Collisions |
| --- | --- | ---: | ---: | ---: |
| Random exploration | Incomplete | 16.9% | 0.88 | 0 |
| Fixed sweep | Success | 32.8% | 28.35 | 0 |

The shared RGB probe answered the final water-visibility question correctly on both captured views. [Benchmark measurement report](docs/experiments/step-5-benchmark.json) · [Playback screenshot](docs/screenshots/benchmark-arena.png)

A separate local smoke comparison loaded behaviour cloning, PPO, VLA-lite, and the world-model planner. The four controllers started from identical observations and reached the eight-action limit. Coverage was 12.2%, 36.9%, 21.6%, and 36.9%, respectively, on one held-out world. [Learned controller report](docs/experiments/step-5-learned-benchmark.json)

The adaptive validation run generated six aligned frames and three verified questions from an active-perception abstention. The exported archive passed dataset and ZIP integrity checks. [Targeted validation dataset](docs/sample/step-5-targeted-validation.zip)

The targeted PPO smoke run completed 64 CPU training steps on one generated training-pool scenario. Its held-out evaluation used three distinct seeds and recorded zero mission successes, 22.8% mean coverage, and mean reward 8.41. The exported checkpoint reloaded and produced a valid action on CPU. [Training measurement report](docs/experiments/step-5-targeted-training.json) · [PPO checkpoint](docs/sample/step-5-targeted-ppo.zip)
