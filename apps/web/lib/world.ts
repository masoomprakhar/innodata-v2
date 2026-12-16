export type Preset = 'village' | 'urban' | 'floodplain';
export type Parameters = {
  water_level: number; rain: number; fog: number; hour: number; density: number; elevation: number; speed: number;
};
export type Config = { preset: Preset; seed: number; parameters: Parameters };
export type Point = [number, number];
export type Terrain = { columns: number; rows: number; cell: number; origin: Point; heights: number[]; source: number[] };
export type Building = {
  id: string; kind: 'house' | 'apartment' | 'hospital' | 'shelter' | 'barn';
  x: number; z: number; width: number; length: number; height: number; base: number; yaw: number; style: number; node: number;
};
export type Layout = {
  terrain: Terrain;
  buildings: Building[];
  roads: { id: string; points: [Point, Point]; deck: Point; nodes: Point; bridge: boolean }[];
  trees: { x: number; z: number; base: number; size: number; style: number }[];
  plots: { bounds: [number, number, number, number]; style: number }[];
  agents: { id: string; position: [number, number, number]; yaw: number; sensors: string[] }[];
  sensors: { id: string; kind: 'rgb' | 'depth' | 'imu'; fov_degrees: number | null }[];
};
export type Metrics = {
  flooded_land_percent: number; flooded_land_m2: number; land_m2: number; affected_buildings: number;
  total_buildings: number; inundated_roads: number; total_roads: number; road_components: number;
  accessible_shelters: number; total_shelters: number; max_depth: number; depth_distribution: number[];
};
export type Flood = { surface: number; depths: number[]; affected: Record<string, number>; inundated: string[]; accessible: string[]; metrics: Metrics };
export type State = { schema_version: '1.0'; id: string; revision: number; config: Config; elapsed: number; flood: Flood };
export type World = State & { layout: Layout; baseline: Flood };
export type Scenario = { id: string; name: string; saved_at: string; preset: Preset; seed: number };
export type CameraMode = 'orbit' | 'satellite' | 'drone';

export const presets = {
  village: 'Riverside Indian Village', urban: 'Dense Urban Settlement', floodplain: 'Agricultural Floodplain',
} satisfies Record<Preset, string>;
export const defaultParameters: Parameters = { water_level: 3.8, rain: 0.25, fog: 0.12, hour: 15, density: 0.62, elevation: 1, speed: 1 };
export const defaultConfig: Config = { preset: 'village', seed: 240517, parameters: defaultParameters };

export function elevationAt(terrain: Terrain, x: number, z: number) {
  const { columns, rows, origin, cell, heights } = terrain;
  const column = Math.min(columns - 1, Math.max(0, (x - origin[0]) / cell - 0.5));
  const row = Math.min(rows - 1, Math.max(0, (z - origin[1]) / cell - 0.5));
  const left = Math.floor(column), right = Math.min(columns - 1, left + 1);
  const top = Math.floor(row), bottom = Math.min(rows - 1, top + 1);
  const a = heights[top * columns + left] * (1 - column + left) + heights[top * columns + right] * (column - left);
  const b = heights[bottom * columns + left] * (1 - column + left) + heights[bottom * columns + right] * (column - left);
  return a * (1 - row + top) + b * (row - top);
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method, cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const issue = Array.isArray(data?.detail) ? data.detail[0]?.msg : data?.detail;
    throw new Error(typeof issue === 'string' ? issue : `Request failed (${response.status})`);
  }
  return response.status === 204 ? undefined as T : response.json();
}
