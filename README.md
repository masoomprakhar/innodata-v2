# Kernle AI

Kernle AI is a local research workspace for procedural disaster environments and Physical AI. Create a reproducible flood, capture sensor data, train agents, evaluate visual answers, and compare flights on the same terrain.

![Kernle AI workflow](docs/screenshots/workflow.png)

## Follow a scenario through all five stages

| Stage | Action | What carries forward |
| --- | --- | --- |
| [01 World Studio](http://127.0.0.1:3000/world) | Set the seed and weather, advance time, then select **Capture this world**. | Preset, seed, terrain parameters, weather, water level, and elapsed simulation time |
| [02 Visual Task Factory](http://127.0.0.1:3000/visual-task-factory) | Generate a dataset, then choose **Continue to training** or **Evaluate dataset**. | Dataset ID, verified questions and the selected scenario |
| [03 Agent Training](http://127.0.0.1:3000/agent-training) | Fly and save a demonstration. Choose **Continue to research** or compare a trained checkpoint. | Recording for replay or policy for comparison |
| [04 Research Lab](http://127.0.0.1:3000/research) | Run a visual evaluation. Select **Inspect failures** or **Continue to benchmark**. | Evaluation ID and the dataset used for scoring |
| [05 Benchmark Arena](http://127.0.0.1:3000/lab) | Compare controllers on a shared mission. Review synchronized playback, evidence and exports. | Saved benchmark and experiment history |

The workspace bar reopens linked artifacts. Its selection survives a refresh in the same tab. **Clear workspace** removes those links and leaves saved files and history intact. Capturing another world starts a new selection. The [guided demo](http://127.0.0.1:3000/lab?panel=demo) also supports a recorded dataset for a quick walkthrough.

## Run locally

Install Node.js 22 or later, npm, Python 3.12–3.14, and uv. From the project root, install both lockfiles and start the API.

```text
uv sync --locked
npm ci
uv run uvicorn apps.api.main:app --host 127.0.0.1 --port 8000
```

Start the web app in a second terminal.

```text
npm run dev
```

Open the [Kernle AI workspace](http://127.0.0.1:3000) or go directly to [World Studio](http://127.0.0.1:3000/world). The [API reference](http://127.0.0.1:8000/docs) lists the versioned models and route payloads. The demo runs locally with procedural geometry and a bundled font. A WebGL 2-capable browser displays the scene. Software rendering works for browser tests.

[World Studio screenshot](docs/screenshots/world-studio.png) · [Flood comparison screenshot](docs/screenshots/flood-comparison.png)

## Use World Studio

Choose a preset, adjust the water level, and watch the flooded-land and road metrics. Change the seed and regenerate to create a reproducible layout. Drag to orbit, scroll to zoom, or switch to Satellite or Drone. Pick a building in the viewport or inspector. The comparison view shows the same scene at both the river baseline and the current water level. Use the timeline to step, play, pause, or reset. Use Save scenario and Scenarios to persist and restore work. Export downloads a JSON snapshot with terrain, configuration, and metrics.

## Verify

```text
uv run pytest
uv run ruff check apps packages tests scripts
npm run lint
npm run typecheck
npm run build
npx playwright install chromium
npm run test:browser
```

Playwright starts both servers and uses a temporary in-memory database. Keep ports 3000 and 8000 free during the browser test. Set `TERRAFORGE_BROWSER_CHANNEL=chrome` to run against an installed Google Chrome instead. On PowerShell, use `$env:TERRAFORGE_BROWSER_CHANNEL = 'chrome'`.

World Studio is experimental and unsuitable for real emergency forecasting.

## Visual Task Factory

Install the headless browser once with `npx playwright install chromium`. When using installed Chrome, set `TERRAFORGE_BROWSER_CHANNEL=chrome` in the API server’s environment before starting it. The API launches a local capture worker against the running web app. Software WebGL is the default. Set `TERRAFORGE_CAPTURE_GPU=1` to try the browser’s native graphics path.

Open [Visual Task Factory](http://127.0.0.1:3000/visual-task-factory). Select your presets, viewpoint and question filters, then generate a dataset. Review frames as they complete, switch sensor modalities, or try the human challenge. Generation History supports reopening saved jobs. Interrupted jobs can resume from verified frames.

Use `uv run python -m scripts.sample_dataset` with both services running to regenerate the reference sample, or `uv run python -m scripts.sample_dataset --verify-only` to validate the bundled archive. See [dataset format](docs/visual-task-factory.md) for the file contract and evidence rules.

[Reference dataset ZIP](docs/sample/kernle-ai-reference.zip) · [Visual Task Factory screenshot](docs/screenshots/visual-task-factory.png)

## Agent Training

Open [Agent Training](http://127.0.0.1:3000/agent-training) to fly a simulated mission, record a demonstration, replay its actions, or start a training run. Install the optional learning dependencies with `uv sync --locked --extra learning` before starting the API for PyTorch or PPO. The flight simulator and rule-based baselines use the core install.

Run `uv run --extra learning python -m scripts.train_agents smoke --data-dir .cache/agent-smoke --report .cache/agent-smoke.json` to reproduce a small experiment with all three baselines, behaviour cloning, PPO, and checkpoint reload evaluation. See [agent training and data formats](docs/agent-training.md) for observations, controls, and longer runs.

[Flight Studio screenshot](docs/screenshots/agent-flight-studio.png) · [Training dashboard screenshot](docs/screenshots/agent-training.png) · [CPU measurements](docs/experiments/step-3-cpu.json)

## Research Lab

Open [Research Lab](http://127.0.0.1:3000/research). Evaluate a dataset or a single visual question, train the predictive world model and VLA-lite on local demonstrations, run a simulated agent, branch a recording, generate failure-targeted scenarios, or compare cooperative coverage and dropout. The offline baseline and simulation work without provider keys. Use the learning extra for PyTorch checkpoints. See [setup and experiment details](docs/research-lab.md).

[Research Lab screenshot](docs/screenshots/research-lab.png) · [CPU measurements](docs/experiments/step-4-cpu.json)

## Benchmark Arena and delivery

Open [Benchmark Arena](http://127.0.0.1:3000/lab) for synchronized controller comparisons, scientific evaluation, failure analysis, dataset validation, and experiment history. The [guided demo](http://127.0.0.1:3000/lab?panel=demo) connects the workflow from a riverside flood to recorded playback and dataset export.

[Benchmark Arena screenshot](docs/screenshots/benchmark-arena.png) · [Scientific Evaluation screenshot](docs/screenshots/scientific-evaluation.png) · [Targeted validation dataset](docs/sample/step-5-targeted-validation.zip)

- [Installation and Compose](INSTALLATION.md)
- [API reference](API_REFERENCE.md) · [Architecture](ARCHITECTURE.md)
- [Simulation](SIMULATION.md) · [Ground truth](GROUND_TRUTH.md) · [Dataset format](DATASET_FORMAT.md)
- [Training](TRAINING.md) · [Evaluation](EVALUATION.md) · [Measured results](EXPERIMENT_RESULTS.md)
- [Demo guide](DEMO_GUIDE.md) · [Submission](HACKATHON_SUBMISSION.md) · [Pitch outline](PITCH_DECK_OUTLINE.md)
- [Limitations](LIMITATIONS.md) · [Roadmap](ROADMAP.md)

Existing TERRAFORGE_* configuration variables and local data stores remain supported, preserving settings and saved work from earlier releases.
