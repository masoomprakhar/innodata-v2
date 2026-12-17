# Installation

TerraForge needs Node.js 22 or newer, npm, Python 3.12–3.14, uv, and Chromium. The web app uses WebGL 2. Local capture uses software rendering by default. Install dependencies once, then run the workspace offline using the bundled dataset and baseline controllers.

## Windows

Install Node.js and Python from their official installers and install uv. Use `npm.cmd` and `npx.cmd` if PowerShell blocks the script shims.

```powershell
uv sync --locked --extra learning
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd run build
uv run --no-sync python -m scripts.start_local
```

Set `$env:TERRAFORGE_BROWSER_CHANNEL = 'chrome'` in the startup terminal to use installed Chrome for capture. Open the [TerraForge workspace](http://127.0.0.1:3000) or go directly to [World Studio](http://127.0.0.1:3000/world).

## Linux and Arch Linux

Install Node.js, Python, and uv through the distribution or upstream installers. On Arch, install `nodejs`, `npm`, `chromium` and the usual desktop libraries with `pacman`; use `npx playwright install chromium` to install the Playwright-pinned browser. On supported Debian/Ubuntu systems, `npx playwright install --with-deps chromium` installs system libraries. Arch dependency management is handled by the system package manager.

```bash
uv sync --locked --extra learning
npm ci
npx playwright install chromium
npm run build
uv run --no-sync python -m scripts.start_local
```

## macOS

Install Node.js, Python, and uv with Homebrew or the upstream installers. Run the Linux shell commands without `--with-deps`. The core simulator and recorded demo work on CPU. The learning extra depends on the available PyTorch wheel for the Python version and machine architecture.

## Container deployment

Install Docker Engine with Compose v2. From the repository root, copy `.env.example` to `.env` if you need to override defaults. The default image runs the offline demo and baselines. Set `TERRAFORGE_LEARNING=1` before building to install the locked learning extra.

```bash
docker compose up --build --wait
```

The web and API publish on `127.0.0.1:3000` and `127.0.0.1:8000`. `terraforge-data` stores SQLite, datasets, episodes, and run history across restarts. The API container installs the pinned Chromium browser for capture. Stop with `docker compose down`.

For NVIDIA-capable Linux hosts with NVIDIA Container Toolkit and compatible drivers, add the GPU overlay and select CUDA in Agent Training. The world model in Research Lab currently trains on CPU. [Compose GPU reservations](https://docs.docker.com/compose/how-tos/gpu-support/)

```bash
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up --build --wait
```

## Configuration and persistence

The default native data paths are `terraforge.sqlite3`, `terraforge-datasets/`, and `terraforge-agents/`. Set `TERRAFORGE_DATABASE_URL`, `TERRAFORGE_DATASETS_DIR`, and `TERRAFORGE_AGENTS_DIR` before startup to use a separate workspace. The database initializes its SQLite tables at startup. Keep one API worker per directory. The app exposes local API documentation at [OpenAPI UI](http://127.0.0.1:8000/docs).

External inference is disabled by default. Provider secrets belong in the API process environment. The [Research Lab guide](docs/research-lab.md) describes the optional setup. The native launcher inherits environment variables from the invoking shell. Compose reads its `.env` for variable substitution.
