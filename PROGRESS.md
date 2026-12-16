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

## Later steps

Robot learning, model adapters, and benchmark integration require separate phase approval. The navigation shows the applicable phase for those modules.
