# TerraForge progress

## Step 1 — Foundation and interactive 3D world

- Seeded presets for Riverside Indian Village, Dense Urban Settlement, and Agricultural Floodplain.
- Authoritative elevation and connected flood model, geospatial metrics, road graph, and shelter reachability.
- App Router workspace with camera views, live controls, telemetry, a depth histogram, inspection, timeline playback, and before-and-after comparison.
- FastAPI HTTP and WebSocket state updates, SQLite scenario save/load/delete, and JSON world export.
- npm and uv lockfiles and versioned world/state schemas.

See `README.md` for setup and verification commands and `ARCHITECTURE.md` for thresholds, coordinate conventions, storage, and rendering limitations.

### Verification

- Eight Python tests passed, covering deterministic generation of all three presets, flood connectivity and area, reset, API validation, WebSocket updates, and SQLite persistence across application restarts.
- Ruff, ESLint, TypeScript, the production Next.js build, and the offline uv lockfile check passed.
- The Playwright workflow passed in Chrome with software WebGL at 1440 × 900 and no browser console errors. It exercised live flood metrics, building inspection, all three camera modes and presets, comparison, playback, save, load, reset, and JSON download. See [World Studio](docs/screenshots/world-studio.png) and [flood comparison](docs/screenshots/flood-comparison.png).

The model uses a connected uniform water surface, a single API worker, and a fixed-size terrain grid. The drone view is a camera preset. SQLite was exercised locally. PostgreSQL deployment remains unverified.

## Step 2 — Visual Task Factory

- Headless Playwright capture reuses the Three.js scene for aligned RGB, linear depth, semantic IDs, and stable instance IDs. Python independently derives visibility facts and boxes, validates mask alignment, and combines those observations with authoritative world and graph data.
- The factory creates deterministic tasks across fourteen categories, runs generation jobs with checkpoints and cancellation, and keeps verified answers separate from standard model inputs. Family-isolated splits report achieved proportions.
- The workspace includes a live observation preview, sensor modality tabs, annotation overlays, question evidence, a human challenge, generation history, and ZIP, COCO, JSONL, PNG, NumPy, and Parquet exports.
- Fourteen Python tests passed, including known-scene visibility, math and scoring, split isolation, and dataset export reload after cancellation and resume. ESLint, TypeScript, Ruff, and the dependency lock check passed.
- Both Chrome workflows passed. Playwright verified the existing World Studio controls and the factory’s four-frame capture, modality switching, human scoring, answer reveal, export, and generation history. Both browser runs reported no console errors.
- The [reference archive](docs/sample/terraforge-reference.zip) was generated from all three presets. It contains 12 synchronized captures at 256 × 192 and 54 verified questions across all 14 categories. Validation reopened PNG, NumPy, Parquet, COCO, and JSONL data and checked pixel alignment, stable IDs, boxes, and split isolation. Each of the three splits contains four frames from its own preset family.

See [dataset contract](docs/visual-task-factory.md) for evidence and format details. Capture treats water as opaque and uses a simulated pinhole camera and geometry-based visibility. Human scoring is available in this phase.

## Step 3 — Physical AI and robot learning

- The virtual drone supports acceleration-limited motion, collision and battery modeling, a simulated IMU, and pinhole RGB and depth. Teleoperation and Gymnasium share one environment. Policy observations contain only the rendered sensors and the normalized agent-visible state.
- Flight Studio records, pauses, saves, and replays human demonstrations. Replay shows the path, camera frames, action history, mission state, and reward terms. Episodes persist with JSON metadata and paired Parquet transitions.
- Background jobs support behaviour cloning, PPO, and rule-based evaluation. The dashboard reads measured training progress and held-out outcomes, and exposes checkpoints, resume, stop, and evaluation controls.
- Gymnasium validation and eighteen Python tests passed. The CPU smoke run completed three behaviour-cloning epochs on four heuristic demonstrations, with three training episodes and one validation episode. PPO completed 128 timesteps in two vectorized environments. Both checkpoints reloaded and were evaluated on the same three held-out seeds. The fixed sweep completed two of three missions. The random baseline, frontier baseline, BC, and PPO each completed zero of three missions in this short run.
- A follow-up check resumed the PPO checkpoint from 128 through 256 timesteps and verified cooperative stopping on a separate run.
- All three Chrome workflows passed, including flight by keyboard and mouse, demonstration export, replay, and baseline evaluation. World Studio and Visual Task Factory regression checks passed. Ruff, ESLint, TypeScript, and the production build also passed.

See [training and reproduction commands](docs/agent-training.md). The smoke experiment verifies execution, checkpoint reload, and evaluation on three held-out worlds.

## Step 4 — Vision-language-action and world models

- Research Lab runs visual question evaluation with a local RGB heuristic and optional vision providers. The Visual Task Factory can open evaluation for the currently selected question. External inference requires server configuration and per-run consent.
- The local PyTorch pipeline trains an action-conditioned recurrent world model and an instruction-conditioned VLA-lite policy on recorded trajectories. A planner ranks actions using latent forecasts and compares them with realized simulation observations. Existing BC and PPO checkpoints remain separate controllers.
- Counterfactual replay restores the simulation and RNG before evaluating an alternate action sequence. The adaptive curriculum uses measured failures from training and validation items, with separate seed pools and frozen test isolation. A cooperative simulation reports shared coverage, overlap, and dropout under a bounded communication budget.
- Twenty-three Python tests, all four Chrome workflows, the production build, and lint and type checks passed. A separate browser check loaded the planner’s ranked actions, verified observation frames, and spatial map from a completed local run.
- The CPU run evaluated 54 visual questions, trained on three episodes and validated on one, and ran both the learned planner and VLA-lite. The same counterfactual branch reproduced exactly. Three simulated drones sent 24 shared-cell messages during the dropout run. The curriculum used 24 eligible abstentions to generate six frames and three active-perception questions in the adaptive validation pool. [Measured results](docs/experiments/step-4-cpu.json)

See [Research Lab setup and experiment details](docs/research-lab.md). Cloud credentials and optional local foundation-model weights were unavailable for the live run. Local heuristic and trained policy paths use simulated sensor data and run without provider keys.

## Later steps

Final integration and benchmark deployment require separate phase approval.
