# Kernle AI architecture

## Connected workspace

The Next.js home page and shared navigation use the same ordered stage definitions in `apps/web/lib/workflow-stages.ts`. The internal `/capture` renderer has no navigation or controls. The design tokens in `apps/web/app/design-system.css` use locally bundled Inter Variable at weight 500 for display text and weight 400 for body text, following the supplied Intercom design reference’s font-substitute guidance. Semantic segmentation, sensors and terrain retain their data colors.

```mermaid
flowchart LR
  W[World Studio] -->|Snapshot| F[Visual Task Factory]
  F -->|Scenario| A[Agent Training]
  F -->|Dataset or question| R[Research Lab]
  A -->|Recording| R
  A -->|Checkpoint| B[Benchmark Arena]
  R -->|Evaluation| B
  B -->|Eligible failures| C[Adaptive curriculum]
  C -->|New job| F
```

The workflow store in `apps/web/lib/workflow.ts` persists the scenario configuration and artifact references in tab-scoped session storage. Pages hydrate the selection before using it to initialize controls. Dataset, episode, run and panel query parameters let the user reopen server records. The store does not contain policy observations, answer keys, credentials or model weights.

For a captured world, the Python worker renders a dry baseline paired with the selected flood snapshot. A single-frame snapshot captures just the selected state. The worker converts elapsed simulation time into step duration using the simulation speed. A mission rebuilds the same terrain and flood in Python. Independently sampled training and held-out evaluation seeds still govern policy experiments. Standalone dataset generation retains its default 60-second step.

```mermaid
flowchart LR
    Studio[Next.js World Studio] -->|HTTP requests| API[FastAPI]
    API -->|versioned world and metrics| Studio
    API -->|WebSocket state revisions| Studio
    API --> Engine[Python simulation]
    Engine --> Layout[Seeded terrain and objects]
    Engine --> Flood[Connected flood and road graph]
    API --> Storage[SQLAlchemy scenario store]
    Studio --> Render[Three.js via React Three Fiber]
```

## Repository boundaries

- `apps/api` owns HTTP, WebSocket subscriptions, active world lifetimes, and persisted scenario metadata.
- `packages/simulation` owns Pydantic schemas, deterministic generation, simulation clock, and derived metrics. `packages/task_factory` derives visual ground truth and questions. `packages/datasets` owns capture scheduling and export. `packages/evaluation` validates and scores predictions. `packages/agents` owns drone physics, embodied observations, recordings, training, and evaluation.
- `apps/web` owns the interactive workspace, placement of the camera, procedural visual meshes, and presentation. Zustand holds client-side interaction state. Recharts renders the actual depth histogram.
- `scripts/export_schema.py` exports the versioned Pydantic world and state contracts to `configs/`. The TypeScript projections used by the renderer are in `apps/web/lib/world.ts`.

## Spatial and time contract

The scene is right-handed and Y-up. X increases east, Z increases south, and 0 m Y is the river reference datum. The origin is at the center of the 640 × 512 m map. The terrain starts at (−320, −256) in X/Z and is sampled at the centers of 8 m cells in row-major order. Row increases south and column increases east. Mesh heights interpolate those samples for visualization. Building yaw rotates around +Y. Three.js cameras share the same coordinate system. Their local −Z axis points forward and camera transform matrices use Three.js column-major storage. The orbit, satellite, and drone presets position and aim perspective cameras over the same world. The drone camera is a viewpoint for this phase.

Simulation time begins at 0 seconds. A step advances by the submitted duration multiplied by simulation speed. The browser controls playback and uses authoritative state revisions to synchronize updates. The `hour` setting controls daylight independently. The state reserves versioned empty agent and sensor arrays for subsequent phases.

## Flood assumptions and thresholds

The riverbed and banks come from a seeded channel plus smoothed elevation noise. A uniform water plane extends to cells below its surface reachable from river source cells through four cardinal neighbors. The water surface is `min(14, water_level + elapsed × rain × 0.018)`, rounded to millimeters. Rain applies a simplified constant contribution across the elapsed interval. This model omits water velocity, hydrographs, drainage, and physical rainfall runoff.

- Land cells have ground elevation greater than 0 m. Flooded area is the count of wet land cells × 64 m². The depth histogram counts wet land cells in the 0–0.25, 0.25–0.5, 0.5–1, 1–2, and 2+ m ranges.
- A building is affected when a positive-area intersection exists between its rotated footprint and a wet cell at least 0.15 m deep. The inspector reports the deepest qualifying intersecting cell.
- A road segment is inundated when a sample every 4 m or less has at least 0.25 m local ground-water depth. Bridges use water depth above the interpolated deck with the same threshold and require connected water underneath. The road graph removes inundated edges and counts connected components, including isolated intersections.
- A shelter is accessible when it is dry and its nearest intersection is in a passable road component with at least one edge and a boundary entry point within 48 m of the map edge.
- The comparison uses the active layout at a 0 m baseline and the current simulated surface. Reference river water remains in the baseline.

## API and persistence

`POST /api/worlds` creates an active world. `GET` and `DELETE /api/worlds/{id}` fetch or delete it. `POST .../step`, `POST .../reset`, and `PATCH .../parameters` change state. The `/state` and `/metrics` suffixes expose smaller results, and `/ws/simulation/{id}` emits versioned state snapshots on revision changes. `POST .../save` records the configuration, initial configuration, and elapsed time. `GET /api/scenarios`, `POST /api/scenarios/{id}/load`, and `DELETE /api/scenarios/{id}` list, restore, and delete persisted snapshots. Loading recomputes the layout and metrics and creates a new active world.

Active worlds are process-local and protected by a lock. Run one API worker for Step 1. SQLite is the default persistent store. The SQLAlchemy models use portable column types for a future PostgreSQL deployment, which still requires a driver and deployment testing. `TERRAFORGE_DATABASE_URL` sets the API database URL. `TERRAFORGE_API_ORIGIN` sets the Next.js server API target and `NEXT_PUBLIC_TERRAFORGE_WS_ORIGIN` sets the browser WebSocket target. The defaults are loopback services on ports 3000 and 8000.

## Step 2 capture and verification

```mermaid
flowchart LR
    Config[Factory job] --> Python[Seeded Python simulation]
    Python --> Worker[Playwright and shared Three.js scene]
    Worker --> Frames[RGB, depth and masks]
    Frames --> Verifier[Python mask and graph verification]
    Python --> Verifier
    Verifier --> Questions[Model-facing questions]
    Verifier --> Truth[Separate answers and annotations]
    Questions --> Export[Dataset exports]
    Truth --> Export
```

The API starts one renderer job at a time. Each job owns an isolated disk directory and a headless browser page. The worker receives immutable world snapshots over stdin and returns PNG readbacks over stdout. It uses the same mesh components as World Studio and freezes water animation at the authoritative simulation timestamp. The RGB pass and the raw sensor pass use the same camera and geometry. The raw pass writes IDs and camera-space depth to separate render-target attachments with antialiasing, lighting, color transforms, and postprocessing disabled. Label textures use rows of bounded width so dense instance groups fit WebGL texture limits. Python decodes the plain RGBA bytes, checks pixel alignment, computes counts and boxes, and converts millimeter depth to meters.

The worker uses `TERRAFORGE_CAPTURE_ORIGIN` to locate the web app and `TERRAFORGE_BROWSER_CHANNEL` to select an installed Chromium browser. `TERRAFORGE_DATASETS_DIR` controls the job store. The default worker processes one job with three available queue slots. Resume skips frames with committed annotations and rebuilds unfinished exports. Jobs have frame count and storage bounds. Run a single API process per job-store directory.

See [Visual Task Factory dataset format](docs/visual-task-factory.md) for observation scope, split isolation, export details, and limitations.

## Step 3 drone simulation and learning

```mermaid
flowchart LR
    World[Authoritative world snapshot] --> Drone[Python drone environment]
    Drone --> Sensor[Unlabelled RGB, depth, and motion]
    Sensor --> Flight[Browser flight studio]
    Sensor --> Policy[PyTorch BC / SB3 PPO]
    Flight --> Actions[Discrete mission actions]
    Policy --> Actions
    Actions --> Drone
    Drone --> Records[Replay and training metrics]
```

The Teleoperation API and Gymnasium call the same `KernleDroneEnv` with the same actions, motion, rewards, and lightweight pinhole observations. The browser’s third-person camera uses the shared Three.js world scene and the authoritative drone trajectory for review. Its terrain and annotation data are separate from the drone’s policy observation contract. RGB and depth in flight, recording, replay, and learning come from the Python sensor renderer. Terrain, connected water from Step 1, roads, roofs, and vegetation are rasterized to a 4 m surface for ray marching and collision checks.

Live missions are held in the API process. Completed episode files contain paired observations, camera transforms, actions, and diagnostic rewards. Training and model evaluation run in an isolated local Python subprocess. The API reads atomically published metrics and sends a cooperative stop signal. Each checkpoint algorithm owns its own model and optimizer or SB3 state. `TERRAFORGE_AGENTS_DIR` controls the local run and episode store. Use one API or CLI run manager per directory.

See [training contract and experiments](docs/agent-training.md) for the observation schema, reproducibility commands, and limitations.

## Step 4 research experiments

The Research Lab submits bounded background jobs through `/api/research`. Provider adapters receive only participant-facing observations and task context. Python validates model outputs before scoring answers or executing an action in `KernleDroneEnv`. The world model and VLA-lite share recorded sensor data through the Parquet reader and use held-out world seeds. The learned planner uses an action-conditioned latent rollout and compares predicted outcomes with verified simulation transitions. Counterfactual replay restores snapshots across alternative sequences. The curriculum reads only eligible non-test predictions, records its source, and launches a targeted capture job. See [Research Lab](docs/research-lab.md) for model setup and experiment boundaries.

## Final product integration

```mermaid
flowchart LR
  Web[World Studio and Lab] --> API[Local FastAPI]
  API --> Capture[Chromium capture worker]
  API --> Agents[Flight and training workers]
  API --> Bench[Matched-seed benchmark runner]
  Capture --> Disk[Datasets, reports, and episodes]
  Agents --> Disk
  Bench --> Disk
  Disk --> Science[Replay, integrity checks, and scientific evaluation]
```

The Benchmark Arena runs independent controllers with one immutable scenario specification and compares their ground-truth initial observations. Its playback fetches actual sensor frames at a common step. Scientific statistics use stored outcomes and provenance. The guided demo uses a bundled recorded dataset or generates a new dataset from the current seed, then records the actual benchmark and counterfactual results. Adaptation targets only eligible development failures.

The loopback API enforces a bounded request body and allowed origins for writes and WebSocket connections. Background runs publish file-backed progress, can stop cooperatively, and clean up on service shutdown. Mutable artifacts live outside the application directories. Normal operation retains saved results for reproducibility. Deployment health and storage settings are in [Installation](INSTALLATION.md).

## Render implementation and limits

Trees, roofs, building bodies, crops, and road details use instanced geometry. The terrain and water render in single meshes per layer. Water depth and connectivity come directly from the API. The GPU shader animates a visual ripple pattern. The built-in presets represent fictional sites. Rendering cost scales with the number of instances and simultaneous viewports. The bounded scene uses fixed geometry detail for Step 1. All visuals are procedural and all fonts are bundled via npm.
