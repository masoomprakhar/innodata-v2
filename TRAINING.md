# Training

Install the `learning` extra to activate PyTorch and Stable-Baselines3. [Installation](INSTALLATION.md)

| Workflow | Inputs | Evaluation |
| --- | --- | --- |
| Behaviour cloning | Human or labeled heuristic episodes | Episode-level validation and fixed unseen worlds |
| PPO | Real interactions with the simulated drone | Shared held-out seed sequence and replayable checkpoints |
| VLA-lite and world model | Recorded RGB, depth, sensors, actions, and instructions | Separated world seeds, latent forecasts against persistence, and held-out action accuracy |
| Targeted PPO | Mission created by an adaptive training scenario | Seed recorded independently of the fixed evaluation seeds |

The Step 3 CLI reproduces baseline, BC, and PPO measurements. The Step 4 CLI exercises the world model and curriculum. The guided demo can train a short PPO run on a separate adaptive training scenario and export its held-out results. [Step 3 commands](docs/agent-training.md#train-and-evaluate) · [Step 4 commands](docs/research-lab.md#train-and-explore)
