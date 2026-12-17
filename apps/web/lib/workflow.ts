import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Job } from './task-factory';
import type { Config } from './world';

export type ScenarioSnapshot = { config: Config; elapsed: number };
type Artifact = { id: string; label: string };
type Checkpoint = Artifact & { algorithm: 'bc' | 'ppo' };
type Workflow = {
  scenario: ScenarioSnapshot | null;
  dataset: Artifact | null;
  recording: Artifact | null;
  checkpoint: Checkpoint | null;
  evaluation: Artifact | null;
  benchmark: Artifact | null;
  start: (scenario: ScenarioSnapshot) => void;
  attachDataset: (job: Job) => void;
  attachRecording: (recording: Artifact) => void;
  attachCheckpoint: (checkpoint: Checkpoint) => void;
  attachEvaluation: (evaluation: Artifact) => void;
  attachBenchmark: (benchmark: Artifact) => void;
  clear: () => void;
};

const empty = { scenario: null, dataset: null, recording: null, checkpoint: null, evaluation: null, benchmark: null };

export function missionFromScenario(scenario: ScenarioSnapshot | null) {
  if (!scenario) return {};
  const { preset, seed, parameters } = scenario.config;
  return { preset, seed, water_level: parameters.water_level, scenario_parameters: parameters, scenario_elapsed: scenario.elapsed };
}

export const useWorkflow = create<Workflow>()(persist((set) => ({
  ...empty,
  start: (scenario) => set({ ...empty, scenario }),
  attachDataset: (job) => set((state) => {
    if (state.dataset?.id === job.id) return state;
    const { fixed_world_seed: seed, presets, scenario_parameters: parameters, scenario_elapsed, name } = job.config;
    const scenario = seed != null && parameters && scenario_elapsed != null
      ? { config: { preset: presets[0], seed, parameters }, elapsed: scenario_elapsed } : null;
    return { ...empty, scenario, dataset: { id: job.id, label: name } };
  }),
  attachRecording: (recording) => set({ recording }),
  attachCheckpoint: (checkpoint) => set({ checkpoint, benchmark: null }),
  attachEvaluation: (evaluation) => set({ evaluation }),
  attachBenchmark: (benchmark) => set({ benchmark }),
  clear: () => set(empty),
}), { name: 'terraforge-workflow', storage: createJSONStorage(() => sessionStorage), skipHydration: true }));
