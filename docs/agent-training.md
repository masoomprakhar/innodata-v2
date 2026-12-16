# Agent Training

## Fly and record

Open **Agent Training** in World Studio. Set the flood level and mission goals, launch, and choose **Record demonstration**. The controls also respond to the keyboard. `W`, `A`, `S`, and `D` move in the drone’s horizontal axes. `R` and `F` change altitude. `Q` and `E` turn. Space observes, `M` marks the nearest visible site at the camera reticle, and Enter finishes the mission. Use the on-screen action buttons or third-person orbit with the mouse. Pause freezes the simulation and recording together. Save the demonstration to keep the recorded action sequence, then review it in Replay. Flag expert corrections to retain the intervention marker in the exported transition.

The demonstration ZIP holds `episode.json`, `trajectory.json`, and `transitions.parquet`. Each Parquet row contains the previous and next RGB bytes, little-endian float32 depth bytes, normalized sensor vectors, camera poses, discrete action, instruction, episode ID, timestamp, reward, terminal flags, and intervention flag. The RGB arrays are HWC uint8 at 48 × 64 pixels. Depth uses the same resolution and packs a single channel. The first row starts at the camera pose where recording began. A live session can record part of a longer flight, with both recorded reward and cumulative mission metrics available during review.

## Motion, camera, and reward

- The coordinate system is right-handed, with X east, Y up, and Z south. Yaw zero points north. The clock advances one simulated second per action. Motion approaches a desired velocity with a maximum acceleration, then sweeps in increments of at most 1.25 m against a rasterized surface. The demo uses a fixed pitch and precomputed flood surface for the flight. It uses camera-forward depth in meters, with 0 for no return, and bounded observation sizes for CPU training.
- Observation keys are `rgb`, `depth`, and `sensors`. The sensor vector has three normalized relative position values, three velocity values, three noisy acceleration values, sine and cosine of yaw, a noisy normalized yaw rate, battery fraction, elapsed budget fraction, and two normalized mission targets. The full mission text and pose are available in demonstrations, teleoperation, and replay metadata. Private visibility IDs and flood assessments are used exclusively for simulation and reward calculation. The chase camera is a review tool.
- Rewards combine new camera-visible 32 m regions, capped first-time information gain, verified flooded-site marks, mission completion, and penalties for energy, repeated observation, collision, and incorrect or duplicate marks. Once a region is seen it earns no additional discovery reward. Finishing completes the mission only when its survey and assessment targets are met.

## Train and evaluate

```text
uv sync --locked --extra learning
uv run --extra learning python -m scripts.train_agents smoke --data-dir .cache/agent-smoke --report .cache/agent-smoke.json
uv run --extra learning python -m scripts.train_agents bc --epochs 25 --demos 12 --episode-steps 64
uv run --extra learning python -m scripts.train_agents ppo --steps 20000 --environments 4 --episode-steps 64
```

Train from the web dashboard or by CLI. Use a distinct data directory for concurrent dashboards and CLI experiments. Behaviour cloning uses a visual CNN and a sensor encoder with feature fusion, trained with cross-entropy. It uses human demonstrations when at least two are saved in the selected directory, and otherwise generates labeled heuristic demonstrations. It validates against separate episodes, then evaluates its saved policy on fixed unseen layout seeds. PPO uses an actor–critic trained independently with the Stable-Baselines3 multi-input API, a vectorized environment, and TensorBoard logging. Its step budget rounds up to a full rollout when a run finishes normally. The checkpoint stores learned parameters and optimizer state. A resumed run starts fresh rollout episodes. Use the dashboard to inspect actual metrics, stop cooperatively, resume training, or trigger new held-out evaluation and replay. [Gymnasium Env API](https://gymnasium.farama.org/api/env/) · [Stable-Baselines3 PPO](https://stable-baselines3.readthedocs.io/en/master/modules/ppo.html)

To use a GPU, install a PyTorch build appropriate to the local hardware and select CUDA or Auto. The default smoke run is CPU. [PyTorch installation](https://pytorch.org/get-started/locally/)

The optional LeRobot adapter writes local files through the installed LeRobotDataset v3 package. Run `python -m scripts.export_lerobot --episode <episode-id> --output <new-directory>` from an environment with LeRobot v3 support and TerraForge dependencies. The built-in ZIP is the format covered by the local replay and export tests. [LeRobotDataset v3](https://huggingface.co/docs/lerobot/lerobot-dataset-v3)

## CPU smoke measurements

PyTorch 2.15.0 CPU, Gymnasium 1.4.0, and Stable-Baselines3 2.9.2 ran on Windows with 24 actions per mission. Behaviour cloning trained for three epochs and reached 8.3% action accuracy on the 24 transitions in its single validation episode. PPO ran 128 steps with two vectorized environments. The checkpoints were loaded in new processes and produced the same evaluation results on the fixed held-out seeds.

| Policy | Successful missions | Mean reward | Mean coverage |
| --- | ---: | ---: | ---: |
| Random | 0 / 3 | 11.26 | 32.1% |
| Fixed sweep | 2 / 3 | 29.70 | 40.5% |
| Frontier | 0 / 3 | 21.71 | 39.0% |
| Behaviour cloning | 0 / 3 | -25.01 | 12.2% |
| PPO | 0 / 3 | 23.38 | 41.5% |

The local [measurement report](experiments/step-3-cpu.json) records the actual seeds, losses, coverage, energy, collisions, and run identifiers. The sample is too small to draw general conclusions about learned policies.
