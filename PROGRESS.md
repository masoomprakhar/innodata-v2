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

## Later steps

Visual Task Factory, robot learning, model adapters, and benchmark integration require separate phase approval. The navigation shows the applicable phase for those modules.
