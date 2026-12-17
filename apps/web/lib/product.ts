import type { Diagnostics, Images, Pose, Transition } from './agents';
import type { api } from './world';

export type ResearchResult<T> = { id: string; kind: string; created_at: string; status: string; result?: T; error?: string; progress?: number; total?: number };
export type Experiment = { id: string; kind: string; status: string; created_at: string; title: string };
export type VisualRow = { id: string; question: string; category: string; split: string; difficulty: string; prediction: string | null;
  expected?: unknown; correct: boolean; failure: string | null; confidence: number | null; frame_ids: string[] };
export type Evaluation = { provider: string; dataset?: string; items: VisualRow[]; summary: { accuracy: number; predictions: number } };
export type BenchmarkAgent = { agent: string; label: string; episode: string; initial: { pose: Pose; observation: Images }; metrics: Diagnostics;
  trajectory: Transition[]; elapsed_ms: number; decisions: ({ confidence: number } | null)[];
  visual?: { prediction: string; expected: string; question: string; correct: boolean; confidence: number; method: string }; memory: { cells: { x: number; z: number }[] } };
export type Benchmark = { name: string; mission: { seed: number; max_steps: number; preset: string }; agents: BenchmarkAgent[]; recorded: boolean };
export type MetricGroup = { group: string; value: string; sample_count: number; accuracy: number; interval: [number, number] | null };
export type Science = { visual: { provider: string; dataset?: string; id: string; generalization_gap: number | null; stats: { sample_count: number;
  accuracy: number | null; interval: [number, number] | null; confusion: Record<string, number>; groups: MetricGroup[];
  false_positive_rate: number | null; false_negative_rate: number | null; ece: number | null;
  calibration: { count: number; accuracy: number; confidence: number; bucket: number }[] } }[];
  flights: { id: string; agent: string; name: string; metrics: Diagnostics; elapsed_ms: number; observed: { x: number; z: number }[] }[];
  completion: { agent: string; name: string; samples: number; successes: number; interval: [number, number] | null }[];
  curves: { id: string; model: string; points: { steps: number; mean_episode_reward?: number; validation_accuracy?: number; train_loss?: number }[];
    held_out: { episodes: number; success_rate: number; coverage: number; mean_episode_reward: number } | null }[];
  learning: { id: string; latent_mse: (number | null)[]; persistence_mse: (number | null)[] }[] };

export const labels: Record<string, string> = { human: 'Human recording', random: 'Random', sweep: 'Fixed sweep', frontier: 'Frontier',
  bc: 'Behaviour cloning', ppo: 'PPO', prompted: 'Prompted VLM', vla: 'VLA-lite', planner: 'World-model planner' };
export const percent = (value?: number | null) => value === undefined || value === null ? '—' : `${(value * 100).toFixed(1)}%`;
export const number = (value?: number | null) => value === undefined || value === null ? '—' : value.toFixed(2);
export const print = (value: unknown) => typeof value === 'string' ? value : value === undefined ? '—' : JSON.stringify(value);
export type Api = typeof api;

export async function wait<T extends { status: string; error?: string | null }>(request: () => Promise<T>, update?: (data: T) => void): Promise<T> {
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    const value = await request();
    update?.(value);
    if (value.status === 'completed') return value;
    if (['failed', 'cancelled', 'stopped'].includes(value.status)) throw new Error(value.error || `Run ${value.status}`);
    await new Promise((resolve) => setTimeout(resolve, 950));
  }
  throw new Error('This run is still in progress. Reopen it from Experiment History.');
}
