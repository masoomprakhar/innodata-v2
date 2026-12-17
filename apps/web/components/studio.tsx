'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  Activity, AlertTriangle, ArrowDownToLine, Box, BrainCircuit, Camera, ChevronDown, ChevronRight, CloudRain, Crosshair,
  Database, FlaskConical, FolderOpen, Gauge, History, Layers3, Maximize, Mountain, Orbit, Pause, Play,
  PanelLeftClose, PanelRightClose, Plus, RefreshCw, RotateCcw, Save, ScanLine, Settings2, SlidersHorizontal, SplitSquareHorizontal, StepForward,
  Sun, Trash2, Trophy, Wind, X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useStudio } from '@/lib/studio';
import { api, defaultConfig, presets, type CameraMode, type Config, type Parameters, type Preset, type Scenario, type State, type World } from '@/lib/world';
import Telemetry, { MapInset } from './telemetry';
import { Button } from './ui/button';

const View = dynamic(() => import('./world-view'), { ssr: false, loading: () => <div className="viewport-message">Loading 3D renderer…</div> });
const modules = [
  { name: 'World Studio', icon: Layers3 }, { name: 'Simulation Lab', icon: FlaskConical },
  { name: 'Visual Task Factory', icon: ScanLine, phase: 2 }, { name: 'Agent Training', icon: Crosshair, phase: 3 },
  { name: 'Research Lab', icon: BrainCircuit, phase: 4 },
  { name: 'Benchmark Arena', icon: Trophy, phase: 5 }, { name: 'Dataset Explorer', icon: Database, phase: 2 },
  { name: 'Experiment History', icon: History, phase: 5 }, { name: 'Settings', icon: Settings2 },
];
const cameras = [{ mode: 'orbit', name: 'Orbit', icon: Orbit }, { mode: 'satellite', name: 'Satellite', icon: Layers3 },
  { mode: 'drone', name: 'Drone', icon: Camera }] as const;
const cameraAltitudes: Record<CameraMode, number> = { orbit: 345, satellite: 597, drone: 83 };

function Slider({ label, value, min, max, step, format, onChange, icon }: {
  label: string; value: number; min: number; max: number; step: number; format: (value: number) => string;
  onChange: (value: number) => void; icon?: ReactNode;
}) {
  return <label className="slider-label"><span>{icon}{label}<output>{format(value)}</output></span>
    <input aria-label={label} type="range" min={min} max={max} step={step} value={value}
      style={{ background: `linear-gradient(to right, #46cfb0 ${(value - min) / (max - min) * 100}%, #25363e 0%)` }}
      onChange={(event) => onChange(event.target.valueAsNumber)} />
  </label>;
}

const ratio = (v: number) => `${Math.round(v * 100)}%`;
const meters = (v: number) => `${v.toFixed(1)} m`;
const multiplier = (v: number) => `${v.toFixed(2).replace(/0$/, '').replace(/\.0$/, '')}×`;
const clockHour = (v: number) => `${String(Math.floor(v)).padStart(2, '0')}:${v % 1 ? '30' : '00'}`;
const clockTime = (v: number) => [Math.floor(v / 3600), Math.floor(v / 60) % 60, Math.floor(v) % 60].map((n) => String(n).padStart(2, '0')).join(':');
const sessionKey = 'terraforge-active-world';

function labelError(error: unknown) { return error instanceof Error ? error.message : 'The simulation request failed.'; }

export default function Studio() {
  const router = useRouter();
  const { world, playing, mode, altitude, comparison, labels, resetView, set } = useStudio();
  const [active, setActive] = useState('World Studio');
  const [controlsOpen, setControlsOpen] = useState(true);
  const [telemetryOpen, setTelemetryOpen] = useState(true);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [seed, setSeed] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Parameters>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<'save' | 'scenarios' | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [name, setName] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [socketStatus, setSocketStatus] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const firstRequest = useRef<Promise<World> | null>(null);
  const pending = useRef<Partial<Parameters>>({});
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const workCount = useRef(0);

  const adopt = useCallback((result: World, newWorld = false) => {
    const state = useStudio.getState();
    const current = state.world;
    if (!newWorld && current && (result.id !== current.id || result.revision < current.revision)) return;
    const selection = !newWorld && result.layout.buildings.some((item) => item.id === state.selection) ? state.selection : null;
    state.set({ world: result, selection });
    if (newWorld) sessionStorage.setItem(sessionKey, result.id);
  }, []);

  useEffect(() => {
    let live = true;
    if (!firstRequest.current) {
      const saved = sessionStorage.getItem(sessionKey);
      firstRequest.current = (saved ? api<World>(`/worlds/${saved}`).catch(() => api<World>('/worlds', 'POST', defaultConfig)) : api<World>('/worlds', 'POST', defaultConfig));
    }
    void firstRequest.current.then((result) => { if (live) adopt(result, true); }).catch((reason) => { if (live) setError(labelError(reason)); });
    return () => { live = false; };
  }, [adopt, connectionAttempt]);

  useEffect(() => {
    if (!world?.id) return;
    const key = world.id;
    let live = true;
    let retry: ReturnType<typeof setTimeout>;
    let socket: WebSocket;
    const origin = process.env.NEXT_PUBLIC_TERRAFORGE_WS_ORIGIN ?? `ws://${window.location.hostname}:8000`;
    function connect() {
      socket = new WebSocket(`${origin}/ws/simulation/${key}`);
      socket.onopen = () => { if (live) setSocketStatus(true); };
      socket.onclose = () => {
        if (live) { setSocketStatus(false); retry = setTimeout(connect, 2200); }
      };
      socket.onmessage = (event) => {
        if (!live) return;
        const next: State = JSON.parse(event.data);
        const current = useStudio.getState().world;
        if (!current || current.id !== next.id || next.revision <= current.revision) return;
        const a = current.config.parameters, b = next.config.parameters;
        if (a.density !== b.density || a.elevation !== b.elevation) {
          void api<World>(`/worlds/${key}`).then((result) => adopt(result)).catch(() => {});
        } else adopt({ ...current, ...next });
      };
    }
    connect();
    return () => { live = false; clearTimeout(retry); socket.close(); };
  }, [adopt, world?.id]);

  const enqueue = useCallback((job: () => Promise<void>, track = true) => {
    if (track) { workCount.current++; setBusy(true); }
    const current = writes.current.then(job).catch((reason) => {
      setError(labelError(reason));
      useStudio.getState().set({ playing: false });
    }).finally(() => {
      if (track && --workCount.current === 0) setBusy(false);
    });
    writes.current = current;
    return current;
  }, []);

  const step = useCallback(async () => {
    const current = useStudio.getState().world;
    if (!current) return;
    const next = await api<State>(`/worlds/${current.id}/step`, 'POST', { seconds: 1 });
    const latest = useStudio.getState().world;
    if (latest?.id === next.id) adopt({ ...latest, ...next });
  }, [adopt]);

  useEffect(() => {
    if (!playing) return;
    let inflight = false;
    const timer = setInterval(() => {
      if (inflight || workCount.current) return;
      inflight = true;
      void enqueue(step, false).finally(() => { inflight = false; });
    }, 1000);
    return () => clearInterval(timer);
  }, [playing, enqueue, step]);

  function flushParameters() {
    clearTimeout(debounce.current);
    const values = pending.current;
    pending.current = {};
    if (!Object.keys(values).length) return;
    void enqueue(async () => {
      const current = useStudio.getState().world;
      try {
        if (!current) return;
        const result = await api<World>(`/worlds/${current.id}/parameters`, 'PATCH', values);
        const before = current.config.parameters, after = result.config.parameters;
        adopt(before.density === after.density && before.elevation === after.elevation ? { ...result, layout: current.layout, baseline: current.baseline } : result);
      } finally {
        setDraft((old) => Object.fromEntries(Object.entries(old).filter(([key, value]) => values[key as keyof Parameters] !== value)));
      }
    });
  }

  function change(key: keyof Parameters, value: number) {
    if (!world) return;
    pending.current[key] = value;
    setDraft((values) => ({ ...values, [key]: value }));
    clearTimeout(debounce.current);
    debounce.current = setTimeout(flushParameters, 130);
  }

  async function replace(load: () => Promise<World>) {
    const previous = useStudio.getState().world;
    const next = await load();
    adopt(next, true);
    setPreset(null); setSeed(null); setModal(null);
    if (previous) await api(`/worlds/${previous.id}`, 'DELETE').catch(() => {});
  }

  function regenerate(nextPreset?: Preset) {
    const enteredSeed = seed === null ? (world?.config.seed ?? defaultConfig.seed) : Number(seed);
    if (!Number.isInteger(enteredSeed) || enteredSeed < 0 || enteredSeed > 4294967295 || seed === '') {
      setError('Enter a whole number between 0 and 4294967295 for the seed.');
      return;
    }
    set({ playing: false });
    flushParameters(); setError('');
    void enqueue(async () => {
      const current = useStudio.getState().world;
      const config: Config = { preset: nextPreset ?? preset ?? current?.config.preset ?? defaultConfig.preset, seed: enteredSeed,
        parameters: current?.config.parameters ?? defaultConfig.parameters };
      await replace(() => api<World>('/worlds', 'POST', config));
      setNotice('Environment generated');
    });
  }

  function reset() {
    set({ playing: false });
    flushParameters(); setError('');
    void enqueue(async () => {
      const current = useStudio.getState().world;
      if (current) adopt(await api<World>(`/worlds/${current.id}/reset`, 'POST'));
      setSeed(null); setPreset(null);
    });
  }

  function exportWorld() {
    flushParameters();
    void enqueue(async () => {
      const current = useStudio.getState().world;
      if (!current) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url; link.download = `terraforge-${current.config.preset}-${current.config.seed}.json`;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('World snapshot exported');
    });
  }

  function openScenarios() {
    setModal('scenarios'); setDeleteId(null);
    void enqueue(async () => setScenarios(await api<Scenario[]>('/scenarios')));
  }

  function save() {
    const title = name.trim();
    if (!title) return;
    flushParameters();
    void enqueue(async () => {
      const current = useStudio.getState().world;
      if (!current) return;
      await api(`/worlds/${current.id}/save`, 'POST', { name: title });
      setModal(null); setNotice(`Saved ${title}`);
    });
  }

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3300);
    return () => clearTimeout(timer);
  }, [notice]);

  const params = { ...(world?.config.parameters ?? defaultConfig.parameters), ...draft };
  const environment = presets[world?.config.preset ?? defaultConfig.preset];
  const elapsed = world?.elapsed ?? 0;
  const timelineScale = Math.max(60, Math.ceil(elapsed / 60) * 60);
  const activeModule = modules.find((item) => item.name === active);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || modal || !world ||
          (event.target instanceof HTMLElement && event.target.closest('button, a, input, select, textarea, [contenteditable=true]'))) return;
      if (event.key === ' ') { event.preventDefault(); set({ playing: !playing }); }
      else if (event.key === '[') setControlsOpen((value) => !value);
      else if (event.key === ']') setTelemetryOpen((value) => !value);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [modal, playing, set, world]);

  function changeCamera(next: CameraMode) {
    set({ mode: next, altitude: cameraAltitudes[next], resetView: resetView + 1 });
  }

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-icon"><Layers3 size={21} strokeWidth={1.9} /></div><strong>Terra<span>Forge</span></strong></div>
      <div className="breadcrumb"><ChevronRight size={14} /><span>Workspace</span><ChevronRight size={14} /><b>{active}</b></div>
      <div className="top-actions">
        <span className="connection"><i data-live={!!world} /> {world ? 'Engine online' : 'Engine connecting'}</span>
        <Button onClick={openScenarios} aria-label="Open saved scenarios" title="Saved scenarios"><FolderOpen size={16} /><span>Scenarios</span></Button>
        <Button onClick={exportWorld} disabled={!world} title="Export world snapshot"><ArrowDownToLine size={16} /><span>Export</span></Button>
        <Button variant="default" onClick={() => { setName(environment); setModal('save'); }} disabled={!world}><Save size={15} /><span>Save scenario</span></Button>
      </div>
    </header>

    <div className={`workbench ${controlsOpen ? '' : 'without-controls'} ${telemetryOpen ? '' : 'without-telemetry'}`}>
      <nav className="rail" aria-label="Workspace modules">
        {modules.map(({ name: title, icon: Icon }) => <button type="button" key={title} title={title} aria-label={title} aria-current={active === title ? 'page' : undefined} onClick={() => {
          if (title === 'Visual Task Factory') router.push('/visual-task-factory');
          else if (title === 'Dataset Explorer') router.push('/lab?panel=datasets');
          else if (title === 'Agent Training') router.push('/agent-training');
          else if (title === 'Research Lab') router.push('/research');
          else if (title === 'Benchmark Arena') router.push('/lab');
          else if (title === 'Experiment History') router.push('/lab?panel=experiments');
          else setActive(title);
        }}><Icon size={19} strokeWidth={1.7} /></button>)}
      </nav>

      <aside className="parameters panel" aria-label="Environment configuration">
        <div className="panel-heading"><SlidersHorizontal size={16} /><h2>Environment</h2></div>
        <div className="parameter-body">
          <label className="select-label" htmlFor="preset">Environment preset</label>
          <div className="select-wrap"><Mountain size={16} /><select id="preset" value={preset ?? world?.config.preset ?? defaultConfig.preset}
            disabled={!world || busy} onChange={(event) => { const next = event.target.value as Preset; setPreset(next); regenerate(next); }}>
            {Object.entries(presets).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
          </select><ChevronDown className="select-arrow" size={13} /></div>
          <label className="select-label seed-label" htmlFor="seed">World seed</label>
          <div className="seed-row"><input id="seed" type="number" min={0} max={4294967295} step={1} value={seed ?? world?.config.seed ?? defaultConfig.seed}
            onChange={(event) => setSeed(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !busy) regenerate(); }} />
            <Button variant="icon" aria-label="Randomize seed" title="Randomize seed" onClick={() => setSeed(String(crypto.getRandomValues(new Uint32Array(1))[0]))}><RefreshCw size={15} /></Button></div>
          <Button className="regenerate" onClick={() => regenerate()} disabled={!world || busy}><RefreshCw size={14} /> Regenerate world</Button>
          <section className="parameter-section"><h3><CloudRain size={14} /> Flood & weather</h3>
            <Slider label="Water level" value={params.water_level} min={0} max={12} step={0.1} format={meters} onChange={(value) => change('water_level', value)} />
            <Slider label="Rain intensity" value={params.rain} min={0} max={1} step={0.01} format={ratio} onChange={(value) => change('rain', value)} />
            <Slider label="Fog density" value={params.fog} min={0} max={1} step={0.01} format={ratio} onChange={(value) => change('fog', value)} />
            <Slider label="Time of day" value={params.hour} min={0} max={24} step={0.5} format={clockHour} onChange={(value) => change('hour', value)} />
          </section>
          <section className="parameter-section terrain-section"><h3><Mountain size={14} /> Terrain & layout</h3>
            <Slider label="Building density" value={params.density} min={0} max={1} step={0.01} format={ratio} onChange={(value) => change('density', value)} />
            <Slider label="Terrain elevation" value={params.elevation} min={0.5} max={2} step={0.05} format={multiplier} onChange={(value) => change('elevation', value)} />
          </section>
        </div>
        <div className="simulation-note"><AlertTriangle size={14} /><span>Experimental simulation. Unsuitable for real emergency forecasting.</span></div>
      </aside>

      <main className="stage">
        <div className="stage-head"><div><div className="stage-kicker"><Box size={13} /> {active}</div><h1>{activeModule?.phase ? active : environment}</h1></div>
          {!activeModule?.phase && <div className="stage-meta"><span className="state-badge" data-playing={playing}><i />{playing ? 'Running' : world ? 'Paused' : 'Initializing'}</span><span className="extent">640 × 512 m</span>
            <Button variant="icon" aria-pressed={controlsOpen} title="Toggle environment controls ([)" aria-label="Toggle environment controls" onClick={() => setControlsOpen(!controlsOpen)}><PanelLeftClose size={15} /></Button>
            <Button variant="icon" aria-pressed={telemetryOpen} title="Toggle telemetry (])" aria-label="Toggle telemetry" onClick={() => setTelemetryOpen(!telemetryOpen)}><PanelRightClose size={15} /></Button></div>}
        </div>
        <div className="viewport" ref={viewport}>
          {world && <div className={`canvas-layout ${comparison ? 'is-comparing' : ''}`}>
            {comparison && <div className="canvas-panel"><View world={world} baseline locked /><span className="comparison-tag">Before · 0.0 m</span></div>}
            <div className="canvas-panel"><View world={world} locked={comparison} />{comparison && <span className="comparison-tag">After · {meters(world.flood.surface)}</span>}</div>
          </div>}
          {!world && <div className="viewport-message">{error ? <Button onClick={() => { firstRequest.current = null; setError(''); setConnectionAttempt((n) => n + 1); }}>Reconnect simulation</Button> : 'Generating the seeded environment…'}</div>}
          {world && !activeModule?.phase && <>
            <div className="camera-tools" aria-label="Camera modes">
              {cameras.map(({ mode: key, name: title, icon: Icon }) => <button key={key} type="button" aria-pressed={mode === key} onClick={() => changeCamera(key)}><Icon size={14} />{title}</button>)}
            </div>
            <div className="viewport-actions">
              <Button variant="icon" aria-pressed={comparison} title="Before and after" aria-label="Before and after" onClick={() => set({ comparison: !comparison })}><SplitSquareHorizontal size={17} /></Button>
              <Button variant="icon" title="Reset camera" aria-label="Reset camera" onClick={() => changeCamera(mode)}><Crosshair size={17} /></Button>
              <Button variant="icon" title="Fullscreen" aria-label="Fullscreen" onClick={() => { void (document.fullscreenElement ? document.exitFullscreen() : viewport.current?.requestFullscreen())?.catch((reason) => setError(labelError(reason))); }}><Maximize size={16} /></Button>
            </div>
            {!comparison && <MapInset world={world} />}
            <div className="viewport-readout"><i /> Water surface <strong>{meters(world.flood.surface)}</strong></div>
          </>}
          {activeModule?.phase && <div className="module-overlay"><activeModule.icon size={32} /><h2>{active}</h2><p>Planned for Step {activeModule.phase} of TerraForge.</p><Button onClick={() => setActive('World Studio')}>Return to World Studio</Button></div>}
          {active === 'Settings' && <section className="floating-panel"><h2>Viewport settings</h2>
            <Slider label="Camera altitude" value={altitude} min={80} max={700} step={5} format={meters} onChange={(value) => set({ altitude: value })} />
            <label className="check"><input type="checkbox" checked={labels} onChange={(event) => set({ labels: event.target.checked })} /> Civic roof markers</label>
            <p>{socketStatus ? 'WebSocket connected' : 'HTTP controls available'}</p>
          </section>}
          {active === 'Simulation Lab' && <section className="floating-panel"><h2>Simulation Lab</h2><p>Only terrain cells connected to the river can flood. Playback adds rainfall to the surface level as time advances.</p>
            <Slider label="Camera altitude" value={altitude} min={80} max={700} step={5} format={meters} onChange={(value) => set({ altitude: value })} />
            <Button onClick={() => set({ comparison: !comparison })}><SplitSquareHorizontal size={15} />{comparison ? 'Close comparison' : 'Compare with baseline'}</Button>
          </section>}
        </div>
        <section className="timeline" aria-label="Simulation timeline">
          <div className="timeline-top"><div className="timeline-controls">
            <Button variant="icon" title="Reset simulation" aria-label="Reset simulation" onClick={reset} disabled={!world}><RotateCcw size={15} /></Button>
            <Button variant="default" className="play" title={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause' : 'Play'} onClick={() => { flushParameters(); set({ playing: !playing }); }} disabled={!world}>{playing ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}</Button>
            <Button variant="icon" title="Step simulation" aria-label="Step simulation" disabled={!world || playing || busy} onClick={() => { flushParameters(); void enqueue(step); }}><StepForward size={16} /></Button>
          </div><div className="time"><span>SIM TIME</span><strong data-testid="elapsed">{clockTime(elapsed)}</strong></div>
          <label className="speed"><Gauge size={14} /><span>Speed</span><select aria-label="Simulation speed" value={params.speed} onChange={(event) => change('speed', Number(event.target.value))}>
            {[0.25, 0.5, 1, 2, 4, 8].map((value) => <option key={value} value={value}>{value}×</option>)}
          </select></label>
          <label className="altitude"><Crosshair size={14} /><span>Altitude</span><input aria-label="Camera altitude" type="number" min={80} max={700} step={5} value={altitude} onChange={(event) => { if (Number.isFinite(event.target.valueAsNumber)) set({ altitude: event.target.valueAsNumber }); }} onBlur={() => set({ altitude: Math.min(700, Math.max(80, altitude)) })} /><span>m</span></label></div>
          <div className="time-track" aria-hidden="true"><div style={{ left: `${Math.min(100, elapsed / timelineScale * 100)}%` }} /></div>
          <div className="ticks" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <span key={i}>{clockTime(i * timelineScale / 6).slice(3)}</span>)}</div>
        </section>
      </main>

      <Telemetry world={world} />
    </div>
    <footer className="statusbar"><span><i data-live={socketStatus} /> {socketStatus ? 'Live connection' : 'HTTP mode'}</span><span><Wind size={12} /> {ratio(params.rain)} rain</span><span><Sun size={12} /> {clockHour(params.hour)} local</span><span><Activity size={12} /> {busy ? 'Updating state' : 'TerraForge · Step 1'}</span></footer>
    {(error || notice) && <div className={`toast ${error ? 'toast-error' : ''}`} role={error ? 'alert' : 'status'}>{error ? <AlertTriangle size={17} /> : <Activity size={17} />}<span>{error || notice}</span><Button variant="icon" aria-label="Dismiss message" onClick={() => { setError(''); setNotice(''); }}><X size={15} /></Button></div>}
    {modal && <div className="modal-backdrop" onClick={() => setModal(null)}><section className="modal" role="dialog" aria-modal="true" aria-label={modal === 'save' ? 'Save scenario' : 'Saved scenarios'} onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (event.key === 'Escape') setModal(null); }}>
      <header><h2>{modal === 'save' ? 'Save scenario' : 'Saved scenarios'}</h2><Button variant="icon" aria-label="Close dialog" onClick={() => setModal(null)}><X size={18} /></Button></header>
      {modal === 'save' ? <form onSubmit={(event) => { event.preventDefault(); save(); }}>
        <label htmlFor="scenario-name">Scenario name</label><input autoFocus id="scenario-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
        <div className="modal-actions"><Button type="button" onClick={() => setModal(null)}>Cancel</Button><Button type="submit" variant="default" disabled={busy || !name.trim()}><Save size={15} /> Save scenario</Button></div>
      </form> : <><div className="scenario-list">{!scenarios.length && <p>{busy ? 'Loading saved scenarios…' : 'No saved scenarios yet.'}</p>}
        {scenarios.map((scenario) => <div className="scenario-row" key={scenario.id}><div><strong>{scenario.name}</strong><small>{presets[scenario.preset]} · {scenario.seed}</small></div>
          {deleteId === scenario.id ? <Button disabled={busy} onClick={() => void enqueue(async () => { await api(`/scenarios/${scenario.id}`, 'DELETE'); setScenarios((items) => items.filter((item) => item.id !== scenario.id)); setDeleteId(null); })}>Confirm delete</Button> : <>
            <Button disabled={busy} onClick={() => { set({ playing: false }); flushParameters(); void enqueue(async () => { await replace(() => api<World>(`/scenarios/${scenario.id}/load`, 'POST')); setNotice(`Loaded ${scenario.name}`); }); }}>Load</Button>
            <Button variant="icon" disabled={busy} aria-label={`Delete ${scenario.name}`} onClick={() => setDeleteId(scenario.id)}><Trash2 size={15} /></Button>
          </>}</div>)}
      </div><div className="modal-actions"><Button variant="default" disabled={!world} onClick={() => { setName(environment); setModal('save'); }}><Plus size={15} /> Save current world</Button></div></>}
    </section></div>}
  </div>;
}
