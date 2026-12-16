import type { Preset, World } from './world';

export type Point3 = [number, number, number];
export type Pose = { position: Point3; relative_position: Point3; yaw: number; pitch: number; velocity: Point3; acceleration: Point3; battery: number; fov: number; imu: number[] };
export type Diagnostics = { steps: number; elapsed: number; coverage: number; observed_regions: number; assessments: number;
  collisions: number; energy: number; total_reward: number; outcome: string; reward_breakdown: Record<string, number>; success: boolean };
export type Images = { rgb: string; depth: string };
export type Frame = { images: Images; pose: Pose };
export type Transition = { index: number; timestamp: number; action: number; action_name: string; reward: number;
  terminated: boolean; truncated: boolean; intervention: boolean; pose: Pose; metrics: Diagnostics };
export type Flight = Frame & { id: string; instruction: string; metrics: Diagnostics; paused: boolean; recording: boolean; recorded_steps: number;
  trajectory: Transition[]; initial_pose: Pose; world?: World; episode?: Episode };
export type Mission = { preset: Preset; seed: number; water_level: number; max_steps: number; required_cells: number; required_assessments: number;
  speed?: number; acceleration?: number; climb_speed?: number; max_altitude?: number; fov?: number; noise?: number };
export type Episode = { id: string; source: string; policy: string | null; created_at: string; instruction: string; steps: number;
  world_seed: number; config: Mission; metrics: Diagnostics; initial_pose: Pose; recorded_reward: number; expert_interventions: number; trajectory?: Transition[] };
export type Algorithm = 'bc' | 'ppo' | 'baselines' | 'evaluate';
export type Training = { algorithm: Algorithm; seed: number; device: 'cpu' | 'auto' | 'cuda'; epochs: number; timesteps: number;
  environments: number; demos: number; learning_rate: number; mission: Mission };
export type Metric = { kind: 'training' | 'evaluation'; steps?: number; episodes?: number; epoch?: number; policy?: string;
  mean_episode_reward?: number; success_rate?: number; coverage?: number; energy?: number; collisions?: number;
  train_loss?: number; validation_loss?: number; loss?: number; validation_accuracy?: number; seeds?: number[]; replay_ids?: string[] };
export type Run = { id: string; config: Training; status: string; checkpoint: string | null; error: string | null;
  device?: string; demonstration_source?: string; eval_seeds?: number[]; created_at: string; metrics?: Metric[]; logs?: string };

export const actionControls = [
  { title: 'Forward', key: 'W', action: 0 }, { title: 'Back', key: 'S', action: 1 }, { title: 'Left', key: 'A', action: 2 },
  { title: 'Right', key: 'D', action: 3 }, { title: 'Ascend', key: 'R', action: 4 }, { title: 'Descend', key: 'F', action: 5 },
  { title: 'Yaw left', key: 'Q', action: 6 }, { title: 'Yaw right', key: 'E', action: 7 }, { title: 'Observe', key: 'Space', action: 8 },
  { title: 'Mark assessed', key: 'M', action: 9 }, { title: 'Finish mission', key: 'Enter', action: 10 },
];
export const defaultMission: Mission = { preset: 'village', seed: 240517, water_level: 7.5, max_steps: 64, required_cells: 16, required_assessments: 1 };
export const defaultTraining: Training = { algorithm: 'bc', device: 'cpu', epochs: 3, timesteps: 128, environments: 1, demos: 4,
  seed: 137, learning_rate: 0.0003, mission: { ...defaultMission, max_steps: 32 } };
export const algorithmNames: Record<Algorithm, string> = { bc: 'Behaviour cloning', ppo: 'PPO', baselines: 'Rule-based baselines', evaluate: 'Checkpoint evaluation' };
