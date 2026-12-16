# TerraForge development guide

- Read `ARCHITECTURE.md` and `PROGRESS.md` before changing simulation behavior or starting a later phase.
- Run commands from the monorepo root. Use `uv sync --locked` and `npm ci` to reproduce the dependency environment.
- Treat Python as the authority for layouts, simulation states, and verified metrics. Frontend interpolation and shaders are render transforms.
- Keep drone motion, observations, and action semantics shared between browser flight and Gymnasium. Keep the simulator’s instance IDs, terrain data, and assessment labels outside policy observations.
- Use a separate agent data directory for tests. Keep demonstrations separated by episode, evaluate on seeds excluded from training, and report sample counts and measured task outcomes.
- Keep provider prompts restricted to participant inputs. Require an explicit opt-in before external inference. Keep frozen test results out of adaptive scenario generation.
- Keep units in meters and seconds. Preserve the schema and coordinate contract or version incompatible changes.
- Run the Python tests, Ruff, web lint, type checking, production build, and affected browser tests before marking a phase complete. Report measured results and limitations in `PROGRESS.md`.
