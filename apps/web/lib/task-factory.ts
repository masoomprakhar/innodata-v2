export const categoryLabels = {
  counting: 'Counting', classification: 'Classification', localization: 'Localization', spatial: 'Spatial reasoning',
  area: 'Area estimation', comparison: 'Comparison', change: 'Change detection', temporal: 'Temporal reasoning',
  multi_view: 'Multi-view reasoning', active_perception: 'Active perception', uncertainty: 'Uncertainty', navigation: 'Navigation',
  segmentation: 'Segmentation', tracking: 'Tracking',
};
export type Category = keyof typeof categoryLabels;
export type Camera = 'orbit' | 'satellite' | 'drone';
export type Split = 'train' | 'validation' | 'test';
export type Weather = 'clear' | 'haze' | 'rain';
import type { Parameters, Preset } from './world';

export type DatasetConfig = {
  fixed_world_seed?: number | null; scenario_parameters?: Parameters | null; scenario_elapsed?: number | null;
  name: string; environments: number; observations: number; questions: number; presets: Preset[];
  viewpoints: Camera[]; categories: Category[]; weather: Record<Weather, number>; difficulty: ('basic' | 'intermediate' | 'advanced')[];
  resolution: number; seed: number; splits: Record<Split, number>; storage_limit_mb: number;
};
export const initialDataset: DatasetConfig = {
  name: 'Flood assessment', environments: 2, observations: 4, questions: 24, presets: ['village', 'urban'],
  viewpoints: ['satellite', 'orbit'], categories: Object.keys(categoryLabels) as Category[], weather: { clear: 65, haze: 20, rain: 15 },
  difficulty: ['basic', 'intermediate', 'advanced'], resolution: 384, seed: 240517,
  splits: { train: 100, validation: 0, test: 0 }, storage_limit_mb: 256,
};
export type Frame = {
  id: string; environment: string; ordinal: number; split: Split;
  camera: { width: number; height: number; view: Camera; elapsed: number };
};
export type Box = [number, number, number, number];
export type Annotation = { object_id: string; kind: string; bbox: Box; pixels: number; instance_id: number };
export type Question = {
  id: string; category: Category; difficulty: string; question: string; format: string; accepted_format: string;
  frame_ids: string[]; scope: string; split: Split;
  context: { regions?: { label: string; box: Box }[]; labels?: string[]; grid?: number; roads?: { id: string; nodes: number[]; closed: boolean }[] };
};
export type Truth = { answer: string | number | unknown[]; method: string; answerable?: boolean };
export type Score = { correct: boolean; score: number; status: string; metrics: Record<string, number | boolean> };
export type Job = {
  id: string; status: 'queued' | 'running' | 'cancelling' | 'cancelled' | 'failed' | 'completed';
  stage: string; config: DatasetConfig; completed_frames: number; total_frames: number; estimated_bytes: number;
  latest_frame: string | null; created_at: string; error: string | null;
  statistics: { questions: number; frames: number; environments: number; archive_bytes: number; categories: Partial<Record<Category, number>>;
    splits: Record<Split, { frames: number; questions: number }> } | null;
};
export type Modality = 'rgb' | 'depth' | 'semantic' | 'instances';
export const modalities: Record<Modality, string> = { rgb: 'RGB', depth: 'Depth', semantic: 'Semantic', instances: 'Instances' };
export function estimatedBytes(config: DatasetConfig) {
  return config.environments * config.observations * (config.resolution * config.resolution * 0.75 * 28 + 150000) + config.questions * 3200;
}
