# Limitations

- The flood, vegetation, collision, and sensing models are simplified research tools. This workspace is unsuitable for operational flood forecasting, real drone control, or rescue decisions.
- A local deployment currently uses a single API worker and local SQLite and filesystem storage. Scenario records are persisted. Active unsaved flights are process-local.
- The CPU demonstration is small. The trained policies and learned world model demonstrate the execution pipeline and have limited evidence of generalization.
- Credentials and weights are optional for OpenAI, Gemini, and Hugging Face/Qwen. Live foundation-model results depend on the configured provider and model. The offline RGB heuristic and local checkpoints are explicitly labeled.
- Human benchmarking replays a complete recording on the same scenario. Simulated drones share observations and communication budgets without modeling inter-drone collision physics.
- RGB probes answer a narrow visibility question. A policy without a language output has no native visual question score.
- Native Windows execution and the CPU browser workflow were verified. The container configurations and GPU profile require a Docker-capable host for runtime verification.
