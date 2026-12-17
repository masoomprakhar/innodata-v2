# Kernle AI progress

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
- The [reference archive](docs/sample/kernle-ai-reference.zip) was generated from all three presets. It contains 12 synchronized captures at 256 × 192 and 54 verified questions across all 14 categories. Validation reopened PNG, NumPy, Parquet, COCO, and JSONL data and checked pixel alignment, stable IDs, boxes, and split isolation. Each of the three splits contains four frames from its own preset family.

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

## Step 5 — Product integration, benchmark, and deployment

- Benchmark Arena runs two to four controllers from matched initial observations and provides synchronized RGB, depth, trajectories, telemetry, and exports.
- Scientific Evaluation reads measured outcomes. Dataset Explorer validates multimodal files and provenance. Failure Analysis opens the question’s evidence and seeds new scenarios from eligible development errors. Experiment History compares saved configurations and metrics.
- Guided Demo connects seeded flood generation, human and baseline visual scoring, two flights, a replay branch, targeted validation capture, optional PPO on a separate training scenario, and exports.
- Native startup scripts, Dockerfiles, Compose services, persistent storage, local origin and body limits, request diagnostics, and final submission and presentation documents are included.
- On the matched riverside scenario, fixed sweep completed the mission with 32.8% coverage. Random exploration finished with 16.9% coverage and an incomplete outcome. Targeted PPO completed 64 CPU training steps and succeeded in zero of three held-out missions. Its archived checkpoint reloaded on CPU and the targeted validation export passed integrity checks.
- Twenty-seven Python tests, seven distinct Chrome workflows, frontend lint and type checks, Ruff, and the production build passed. The browser runs covered recorded and live guided demos, separately seeded PPO training, dataset export, and the earlier studios. Docker and GPU runtime verification require Docker on a compatible host. Live external vision providers require configured credentials or model weights.
- The Windows launcher served World Studio, Benchmark Arena, Guided Demo, and the API health endpoint at `http://127.0.0.1:3000`. A local comparison also loaded all four learned controller types and reproduced their shared starting observation.

[Measured results](EXPERIMENT_RESULTS.md) · [Installation](INSTALLATION.md) · [Demo guide](DEMO_GUIDE.md)

## Connected workflow and design system

- The [workspace home](docs/screenshots/workflow.png) maps five stages and their outputs. The shared header links saved work in the current tab. The studio controls, navigation, charts, and guided demo share the new typography, neutral surfaces, numbered sections, rules and buttons. The home image is a local Three.js render of the riverside simulation.
- World Studio passes the selected seed, environment, terrain, weather, water level, and elapsed time to the capture worker. A one-frame request captures the current state. Paired capture includes a dry reference. Mission controls reuse the snapshot. Recordings, checkpoints, dataset questions, evaluations, benchmark playback and failure evidence have direct links.
- The 29 Python tests passed in 69.97 seconds. A mission reconstructed the same layout and flood at 50 simulated seconds with speed 4. Capture tests verified 12.5 seconds at speed 4 after a job resumed and for a single frame. The API restored 30 seconds of rain to a measured surface of 4.27 m. Starlette emitted a test-client deprecation warning about httpx. Ruff, web lint, TypeScript and the production build passed.
- Nine distinct Chrome tests passed across two runs. The eight-test suite completed in 6.3 minutes with local PPO training enabled. A custom world with seed 81237, 12 m water and one elapsed second reached capture, flight, visual evaluation, matched eight-action playback, failure evidence and dataset inspection. Reopening the linked dataset and world restored the saved inputs. The final 46-second run covered the new phone navigation test at 390 × 844 and repeated cooperative research after updating its map legend. All five stages opened and the 3D world rendered at phone width.
- The design uses bundled Inter Variable where the proprietary Alliance fonts are unavailable. Semantic maps and sensor views retain their data colors. Workflow selections are local to the current tab. The artifact files remain in server storage when links are cleared. These checks used local Chrome, software WebGL and CPU learning. Docker, GPU acceleration and external inference were outside this run.


## DESIGN (4) interface update

- Applied the supplied Cal Sans and Inter typography, black actions, neutral text, white canvas, light gray cards, 8 px controls, and 12 px content cards across the homepage and five studios. The homepage shows an actual rendered simulation and opens each of the three presets.
- Bundled Cal Sans locally and used the existing local Inter font. The design retains Kernle AI branding and uses its own workflow structure.
- Python verification completed with 29 passing tests in 61.05 seconds and one existing Starlette test-client deprecation warning. Ruff, frontend lint, type checking, and production compilation passed. Desktop and mobile checks measured 1440 px and 390 px document widths on the homepage, Research Lab, Benchmark Arena, Visual Task Factory, and Agent Training.


## Intercom design reference and workspace navigation

- Applied the latest supplied reference with a #f5f1ec canvas, white cards, warm #d3cec6 borders, charcoal actions, 8 px controls, and 12–16 px cards. Display type uses weight 500. The bundled Inter family implements the reference’s documented free font substitute for proprietary Saans.
- Added a tab-local Continue your work panel that opens the next stage from the selected scenario, dataset, recording, checkpoint, evaluation, or benchmark. Preset cards launch their selected world. Header navigation and artifact links support direct movement between stages.
- Python tests passed with 29 tests in 58.24 seconds. Ruff passed. The existing Starlette test-client deprecation warning was emitted.

- Frontend lint, TypeScript, and production build passed. All nine Chrome workflows passed in 5.6 minutes. The custom scenario test reopened the saved benchmark through Continue your work and then restored its dataset, water level, seed, and simulation time. Desktop and phone screenshots covered all six routes at 1440 px and 390 px with matching document widths. Tests used isolated storage and software WebGL.

## Kernle AI rebrand

- Renamed product-facing titles, documentation, API metadata, downloads, Python distribution metadata, npm workspace package names, and the drone environment to Kernle AI. Preserved the prior Python class name as an import alias.
- Kept established `TERRAFORGE_*` configuration names, local session storage keys, and persisted SQLite and agent data locations to retain compatibility and saved work. Updated the reference archive filename and its links.
- Verification: 29 Python tests passed in 73.82 seconds with one existing Starlette/httpx deprecation warning. Ruff, frontend lint, TypeScript, and the Next.js production build passed. `npm ci --dry-run --offline` and `uv lock --check --offline` passed. A Chrome smoke check confirmed the Kernle AI page title and brand link, a 390 px mobile layout without horizontal overflow, and the World Studio route.
