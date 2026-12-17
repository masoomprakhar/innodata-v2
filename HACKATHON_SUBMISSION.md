# TerraForge — A world engine for Physical AI

## Problem

Visual AI projects need diverse scenes, synchronized observations, and independently checkable answers. Real disaster data is expensive to label and hard to reproduce under controlled changes in viewpoint, visibility, and severity.

## Solution

TerraForge generates seeded flood environments, captures aligned RGB, depth, and masks, and writes verified visual reasoning tasks. A shared simulator lets humans and learned agents fly exploration missions and replay their choices. The adaptive pipeline can generate a harder scenario from a measured development-set failure while reserving independent test scenes.

## Innovations

- Render and simulation evidence verify visual answers automatically.
- Controller comparisons check that every participant receives the same world and initial observation.
- Counterfactual replay restores simulation and RNG state to isolate the effect of changed actions.
- Evaluation outcomes can generate targeted scenarios, with reserved test conditions kept out of the adaptation loop.

## Architecture and stack

```mermaid
flowchart LR
  World[Seeded flood world] --> Sensor[Synchronized observation capture]
  Sensor --> Task[Visual questions and verification]
  World --> Drone[Simulated drone missions]
  Drone --> Learn[BC, PPO, and forecasting]
  Task --> Study[Benchmark and failure analysis]
  Learn --> Study
  Study --> Adapt[Development scenario generation]
  Adapt --> World
```

Python, FastAPI, Gymnasium, NumPy, PyTorch, and Stable-Baselines3 power the simulator and learning tools. Next.js and Three.js render the workspace. Playwright captures the Three.js scene, and Parquet stores demonstration transitions.

## Visual Task Factory and Physical AI

The task factory produces paired images, answer sets, and independent held-out layouts. The virtual drone exercises active perception, collision-aware movement, spatial memory, and flood-site marking in the same seeded scenarios. Both the dataset and the flight recordings can be exported.

## Measured results

The reference dataset has 12 frames and 54 verified questions in 14 categories. The fixed sweep baseline completed 2 of 3 Step 3 held-out missions. The short BC and PPO runs completed training and checkpoint evaluation, with 0 of 3 held-out mission successes for each learned policy. The Step 4 VLA-lite result was 14 correct action predictions among 24 on one held-out demonstration. In the guided matched-seed benchmark, fixed sweep completed the mission at 32.8% coverage and random exploration ended incomplete at 16.9%. [Experiment results](EXPERIMENT_RESULTS.md)

## Limitations, future scope, and startup potential

The flood model and learned controllers are early research components. Larger independent experiments, higher-fidelity imagery and hydrology, and broader provider validation are future work. The initial product opportunity is reproducible synthetic evaluation infrastructure for computer vision and robotics teams. Access to real-world datasets and safety-focused field validation would be separate milestones. [Limitations](LIMITATIONS.md) · [Roadmap](ROADMAP.md)
