# API reference

The local FastAPI server exposes the canonical request and response schemas in [OpenAPI](http://127.0.0.1:8000/docs). The web application proxies HTTP requests through port 3000. World updates use a separate WebSocket at `/ws/simulation/{world_id}`.

| Prefix | Operations |
| --- | --- |
| `/api/worlds`, `/api/scenarios` | Generate and configure worlds, read metrics, advance time, and save or reopen scenarios |
| `/api/visual/jobs` | Create, poll, pause or resume dataset generation, get frames and annotations, score answers, and export archives |
| `/api/agents/flights`, `/episodes`, `/runs` under `/api/agents` | Pilot a drone, record and replay episodes, and manage training or evaluation |
| `/api/research` | Model availability, visual evaluation, world-model training, experiments, counterfactual branching, and curriculum |
| `/api/product/reference` | Activate the bundled recorded dataset in the local library |
| `/api/product/benchmark` | Submit a matched mission for two to four controllers |
| `/api/product/science` | Query measured visual, flight, and training statistics |
| `/api/product/datasets/{id}` | Inspect version and provenance, validate assets, and start training on an eligible adaptive scenario |
| `/api/product/experiments` | List experiment metadata and download JSON or CSV reports |
| `/api/product/failures/{run}/{question}` | Resolve verification evidence for a recorded visual failure |

Background work returns an identifier for polling. Benchmark jobs are polled through `/api/research/runs/{id}`. Use `/api/research/runs/{id}/cancel` for cooperative cancellation. HTTP responses carry `X-Request-ID` for local diagnostics. Workspaces bind to loopback by default and restrict cross-origin mutations. Optional provider access requires server configuration and per-request consent.
