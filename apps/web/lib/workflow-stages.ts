export const stages = [
  { path: '/world', title: 'World Studio', verb: 'Simulate', detail: 'Build a seeded environment and configure the flood.', output: 'Scenario' },
  { path: '/visual-task-factory', title: 'Visual Task Factory', verb: 'Capture', detail: 'Capture aligned sensors, generate questions, and verify answers.', output: 'Dataset' },
  { path: '/agent-training', title: 'Agent Training', verb: 'Train', detail: 'Fly missions, collect demonstrations, and train policies.', output: 'Recording or checkpoint' },
  { path: '/research', title: 'Research Lab', verb: 'Evaluate', detail: 'Score answers, replay decisions, and generate targeted scenarios.', output: 'Evaluation' },
  { path: '/lab', title: 'Benchmark Arena', verb: 'Compare', detail: 'Synchronize flights, inspect failure evidence, and export results.', output: 'Benchmark' },
] as const;
