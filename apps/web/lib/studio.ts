import { create } from 'zustand';
import type { CameraMode, World } from './world';

type Studio = {
  world: World | null; playing: boolean; mode: CameraMode; altitude: number; selection: string | null;
  comparison: boolean; labels: boolean; resetView: number;
  set: (values: Partial<Omit<Studio, 'set'>>) => void;
};

export const useStudio = create<Studio>((set) => ({
  world: null, playing: false, mode: 'orbit', altitude: 345, selection: null,
  comparison: false, labels: true, resetView: 0, set,
}));
