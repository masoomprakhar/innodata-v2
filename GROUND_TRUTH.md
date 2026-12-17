# Ground truth

The simulator records render-time visibility, geometric relationships, and network connectivity. Vision tasks compute answers from semantic masks, instance masks, registered frame changes, and supplied graph evidence. Evaluation receives only question context and referenced RGB images. The scoring pipeline compares a parsed prediction with independently generated truth and tracks abstentions and malformed answers. [Visual Task Factory evidence rules](docs/visual-task-factory.md#evidence-and-verification)

Drone mission success, coverage, collisions, and marks come from the authoritative simulation. Benchmark action policies receive only their own observations. The optional final water probe compares a prediction from the camera image with the ray renderer’s visible water surface. The common RGB probe is labeled separately from a controller’s own action decisions.
