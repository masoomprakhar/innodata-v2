# TerraForge development guide

- Read `ARCHITECTURE.md` and `PROGRESS.md` before changing simulation behavior or starting a later phase.
- Run commands from the monorepo root. Use `uv sync --locked` and `npm ci` to reproduce the dependency environment.
- Treat Python as the authority for layouts, simulation states, and verified metrics. Frontend interpolation and shaders are render transforms.
- Keep units in meters and seconds. Preserve the schema and coordinate contract or version incompatible changes.
- Run the Python tests, Ruff, web lint, type checking, production build, and affected browser tests before marking a phase complete. Report measured results and limitations in `PROGRESS.md`.
