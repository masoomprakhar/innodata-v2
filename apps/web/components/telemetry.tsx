'use client';

import { Activity, Building2, Droplets, GitFork, MapPin, Route, ShieldPlus, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { World } from '@/lib/world';
import { useStudio } from '@/lib/studio';
import { Button } from './ui/button';

export function MapInset({ world }: { world: World }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { terrain, roads, buildings } = world.layout;
  const { depths } = world.flood;
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    const sx = node.width / terrain.columns;
    const sy = node.height / terrain.rows;
    const point = (x: number, z: number) => [(x - terrain.origin[0]) * sx / terrain.cell, (z - terrain.origin[1]) * sy / terrain.cell] as const;
    for (let i = 0; i < terrain.heights.length; i++) {
      const height = terrain.heights[i];
      ctx.fillStyle = depths[i] > 0 ? (height <= 0 ? '#248178' : '#3aa095') : `hsl(116 14% ${21 + height * 1.15}%)`;
      ctx.fillRect(Math.floor(i % terrain.columns * sx), Math.floor(Math.floor(i / terrain.columns) * sy), Math.ceil(sx) + 1, Math.ceil(sy) + 1);
    }
    ctx.lineWidth = 0.75;
    for (const road of roads) {
      ctx.strokeStyle = road.bridge ? '#c5d4b2' : '#88937b';
      ctx.beginPath();
      ctx.moveTo(...point(...road.points[0]));
      ctx.lineTo(...point(...road.points[1]));
      ctx.stroke();
    }
    for (const b of buildings) {
      const [x, y] = point(b.x, b.z);
      ctx.fillStyle = b.kind === 'shelter' ? '#a8f5de' : b.kind === 'hospital' ? '#f5bbac' : '#c1b69b';
      ctx.fillRect(x - 0.6, y - 0.5, 1.8, 1.3);
    }
  }, [terrain, roads, buildings, depths]);
  return <div className="minimap"><canvas ref={canvas} width={184} height={146} role="img" aria-label="North-up terrain and flood overview" /><span>N</span></div>;
}

export default function Telemetry({ world }: { world: World | null }) {
  const selected = useStudio((s) => s.selection);
  const set = useStudio((s) => s.set);
  const m = world?.flood.metrics;
  const b = world?.layout.buildings.find((item) => item.id === selected);
  const depth = b && world ? world.flood.affected[b.id] ?? 0 : 0;
  const metrics = [
    { label: 'Flooded land', value: m ? `${m.flooded_land_percent.toFixed(1)}%` : '—', detail: m ? `${(m.flooded_land_m2 / 10000).toFixed(2)} ha inundated` : '', icon: Droplets, color: 'aqua' },
    { label: 'Affected buildings', value: m ? `${m.affected_buildings} / ${m.total_buildings}` : '—', detail: 'Footprints intersecting floodwater', icon: Building2, color: 'amber' },
    { label: 'Inundated roads', value: m ? `${m.inundated_roads} / ${m.total_roads}` : '—', detail: m ? `${m.road_components} connected components` : '', icon: Route, color: 'amber' },
    { label: 'Accessible shelters', value: m ? `${m.accessible_shelters} / ${m.total_shelters}` : '—', detail: 'Connected to a dry boundary route', icon: ShieldPlus, color: 'aqua' },
  ];
  const labels = ['<0.25', '0.25–0.5', '0.5–1', '1–2', '2+'];
  const bins = labels.map((label, i) => ({ label, cells: m?.depth_distribution[i] ?? 0 }));
  return <aside className="telemetry panel" aria-label="Live telemetry and object inspector">
    <div className="panel-heading"><Activity size={16} /><h2>Live telemetry</h2><span className="live-dot" title={world ? 'Receiving world state' : 'Waiting for a world'} data-live={!!world} /></div>
    <div className="telemetry-body">
      <div className="metric-grid">
        {metrics.map(({ label, value, detail, icon: Icon, color }) => <div className="metric" key={label}>
          <div className="metric-label"><Icon size={14} className={color} />{label}</div>
          <strong data-testid={label === 'Flooded land' ? 'flooded-land' : undefined}>{value}</strong><p>{detail}</p>
        </div>)}
      </div>
      <section className="distribution">
        <h3><Droplets size={14} /> Water depth <span>{m ? `${m.max_depth.toFixed(2)} m max` : '—'}</span></h3>
        <div className="histogram" role="img" aria-label={`Flooded land cell counts by depth: ${bins.map((bin) => `${bin.label} m, ${bin.cells}`).join('; ')}`}>
          <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 236, height: 80 }}>
            <BarChart data={bins} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#aaaaaa' }} fontSize={9} stroke="#767676" tickMargin={7} interval={0} />
              <YAxis hide allowDecimals={false} />
              <Tooltip cursor={{ fill: '#f7f7f7' }} contentStyle={{ background: '#ffffff', border: '1px solid #aaaaaa', fontSize: 11, color: '#1e2124' }} />
              <Bar dataKey="cells" name="Cells" fill="#1e2124" radius={[2, 2, 0, 0]} isAnimationActive={false} maxBarSize={31} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p>Depth in meters · flooded land cells</p>
      </section>
      <section className="inspector">
        <h3><MapPin size={14} /> Object inspector {b && <Button variant="icon" aria-label="Clear selection" onClick={() => set({ selection: null })}><X size={14} /></Button>}</h3>
        <select aria-label="Inspect building" value={selected ?? ''} onChange={(event) => set({ selection: event.target.value || null })} disabled={!world}>
          <option value="">Select a building</option>
          {world?.layout.buildings.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.kind}</option>)}
        </select>
        {b ? <dl className="object-data">
          <dt>Type</dt><dd>{b.kind}</dd><dt>Location (X, Z)</dt><dd>{b.x.toFixed(1)}, {b.z.toFixed(1)} m</dd>
          <dt>Elevation</dt><dd>{b.base.toFixed(2)} m</dd><dt>Height</dt><dd>{b.height.toFixed(1)} m</dd>
          <dt>Flood status</dt><dd className={depth ? 'amber' : 'aqua'}>{depth ? `${depth.toFixed(2)} m affected` : 'Dry'}</dd>
        </dl> : <p>Pick a building in the viewport to inspect its elevation and flood status.</p>}
      </section>
    </div>
    <div className="telemetry-footer"><GitFork size={13} /> Schema {world?.schema_version ?? '1.0'} <span>METRIC UNITS</span></div>
  </aside>;
}
