'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { Activity, ArrowDownToLine, Battery, CircleAlert, Crosshair, Plane, Radar, Radio, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { actionControls, algorithmNames, defaultMission, defaultTraining, type Diagnostics, type Episode, type Flight,
  type Frame, type Metric, type Mission, type Point3, type Run, type Training, type Transition } from '@/lib/agents';
import { api, presets, type World } from '@/lib/world';
import { useWorkflow, missionFromScenario } from '@/lib/workflow';
import { StageTitle } from './workspace-shell';
import { Button } from './ui/button';

const Chase = dynamic(() => import('./agent-view'), { ssr: false });
const root = '/agents';
const active = new Set(['queued', 'running', 'stopping']);
const percent = (value?: number) => value === undefined ? '—' : `${(100 * value).toFixed(1)}%`;
const decimal = (value?: number) => value === undefined ? '—' : value.toFixed(2);
const label = (name: string) => name.replaceAll('_', ' ').toLowerCase();
const errorMessage = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);

function NumberInput({ title, value, min, max, step, set }: { title: string; value: number; min: number; max: number; step?: number; set: (value: number) => void }) {
  return <label>{title}<input type="number" value={Number.isFinite(value) ? value : ''} min={min} max={max} step={step ?? 1} required
    onChange={(event) => set(event.target.valueAsNumber)} /></label>;
}

function Viewport({ frame, world, path, mode, setMode, follow, setFollow }: { frame: Frame | null; world: World | null; path: Point3[];
  mode: 'rgb' | 'depth' | 'chase'; setMode: (mode: 'rgb' | 'depth' | 'chase') => void; follow: boolean; setFollow: (follow: boolean) => void }) {
  return <><div className="agent-panel-head"><h2><Radar size={16} /> Flight viewport</h2><div className="agent-tabs">
    {(['rgb', 'depth', 'chase'] as const).map((key) => <Button key={key} variant="ghost" aria-pressed={mode === key} disabled={!frame}
      onClick={() => setMode(key)}>{key === 'rgb' ? 'First person' : key === 'depth' ? 'Depth' : 'Third person'}</Button>)}
    {mode === 'chase' && <Button variant="ghost" aria-pressed={follow} onClick={() => setFollow(!follow)}>Follow drone</Button>}
  </div></div><div className="agent-viewport">
    {!frame ? <div className="agent-empty"><Plane size={32} /><h3>Launch a simulated mission</h3></div> : mode === 'chase' && world ?
      <Chase world={world} pose={frame.pose} path={path} follow={follow} /> : <div className="agent-observation">
        <Image unoptimized src={`data:image/png;base64,${mode === 'depth' ? frame.images.depth : frame.images.rgb}`} width={64} height={48}
          alt={mode === 'depth' ? 'Drone depth observation' : 'Drone RGB observation'} />
        <Crosshair className="agent-reticle" size={22} />
        <span className="agent-camera-tag">{mode === 'depth' ? 'Depth · meters' : 'Pinhole RGB'} · {frame.pose.fov}°</span>
      </div>}
  </div></>;
}

function Telemetry({ frame, metrics, transition }: { frame: Frame | null; metrics?: Diagnostics; transition?: Transition }) {
  const pose = frame?.pose;
  const recorded = transition?.metrics ?? metrics;
  const stats = [['Battery', percent(pose?.battery)], ['Coverage', percent(recorded?.coverage)], ['Reward', decimal(recorded?.total_reward)],
    ['Collisions', recorded?.collisions ?? '—'], ['Altitude', pose ? `${pose.position[1].toFixed(1)} m` : '—'],
    ['Airspeed', pose ? `${Math.hypot(...pose.velocity).toFixed(1)} m/s` : '—'], ['Sites marked', recorded?.assessments ?? '—'],
    ['Regions observed', recorded?.observed_regions ?? '—']];
  return <section className="agent-panel agent-telemetry"><div className="agent-panel-head"><h2><Activity size={16} /> Telemetry</h2></div>
    <div className="agent-side-body"><div className="agent-metrics">{stats.map(([name, value]) => <div key={name}><small>{name}</small><b>{value}</b></div>)}</div>
      {pose && <dl><dt><Battery size={13} /> Mission state</dt><dd>{label(recorded?.outcome ?? 'in_progress')}</dd>
        <dt>Position X / Y / Z</dt><dd>{pose.position.map((n) => n.toFixed(1)).join(' / ')}</dd><dt>IMU acceleration</dt><dd>{pose.imu.slice(0, 3).map(decimal).join(' / ')} m/s²</dd>
        <dt>Yaw</dt><dd>{(pose.yaw * 180 / Math.PI).toFixed(0)}°</dd></dl>}
      {recorded && Object.keys(recorded.reward_breakdown).length > 0 && <><h3>Step reward</h3><dl>{Object.entries(recorded.reward_breakdown).map(([key, value]) =>
        <div className="agent-dl-row" key={key}><dt>{label(key)}</dt><dd>{decimal(value)}</dd></div>)}</dl></>}
    </div></section>;
}

function History({ rows, index, choose }: { rows: Transition[]; index?: number; choose?: (index: number) => void }) {
  return <div className="agent-history"><h3>Action history</h3>{!rows.length && <p>The first action will appear here.</p>}
    <ol>{rows.slice(choose ? 0 : -8).map((row) => <li key={row.index} data-selected={row.index + 1 === index}>
      {choose ? <button onClick={() => choose(row.index + 1)}>{row.timestamp}s · {label(row.action_name)}</button> : <span>{row.timestamp}s · {label(row.action_name)}</span>}
      <span>{row.intervention ? 'Correction · ' : ''}{decimal(row.reward)}</span></li>)}</ol></div>;
}

function FlightStudio({ flight, setFlight, world, setWorld, openReplay, report }: { flight: Flight | null; setFlight: (flight: Flight) => void; world: World | null;
  setWorld: (world: World) => void; openReplay: (key: string) => void; report: (error: string) => void }) {
  const scenario = useWorkflow((state) => state.scenario);
  const [config, setConfig] = useState(() => ({ ...defaultMission, ...missionFromScenario(scenario) }));
  const [mode, setMode] = useState<'rgb' | 'depth' | 'chase'>('rgb');
  const [follow, setFollow] = useState(true);
  const [intervention, setIntervention] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Episode | null>(null);
  const blocked = useRef(false);
  const flightId = flight?.id;
  const locked = !flightId || flight?.paused || flight?.metrics.outcome !== 'in_progress';

  const send = useCallback(async (action: number) => {
    if (blocked.current || locked) return;
    blocked.current = true; setBusy(true);
    try { setFlight(await api<Flight>(`${root}/flights/${flightId}/move`, 'POST', { action, intervention })); }
    catch (reason) { report(errorMessage(reason)); }
    finally { blocked.current = false; setBusy(false); }
  }, [flightId, intervention, locked, report, setFlight]);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (locked || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target instanceof HTMLElement && (event.target.closest('input, select, textarea, [contenteditable=true]') ||
         ([' ', 'Enter'].includes(event.key) && event.target.closest('button, a'))))) return;
      const eventKey = event.key === ' ' ? 'Space' : event.key.length === 1 ? event.key.toUpperCase() : event.key;
      const control = actionControls.find((item) => item.key === eventKey);
      if (control) { event.preventDefault(); void send(control.action); }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [locked, send]);

  async function launch() {
    if (blocked.current) return;
    blocked.current = true; setBusy(true);
    try {
      const created = await api<Flight>(`${root}/flights`, 'POST', config);
      setFlight(created); if (created.world) setWorld(created.world);
      setSaved(null);
    } catch (reason) { report(errorMessage(reason)); }
    finally { blocked.current = false; setBusy(false); }
  }

  async function command(action: string) {
    if (blocked.current || !flightId) return;
    blocked.current = true; setBusy(true);
    try {
      const result = await api<Flight>(`${root}/flights/${flightId}/${action}`, 'POST');
      setFlight(result);
      if (result.episode) {
        setSaved(result.episode);
        useWorkflow.getState().attachRecording({ id: result.episode.id, label: 'Flight ' + result.episode.id.slice(0, 6) });
      }
    } catch (reason) { report(errorMessage(reason)); }
    finally { blocked.current = false; setBusy(false); }
  }

  function update<K extends keyof Mission>(key: K, value: Mission[K]) { setConfig((old) => ({ ...old, [key]: value })); }
  const path = flight ? [flight.initial_pose.position, ...flight.trajectory.map((row) => row.pose.position)] : [];
  return <div className="agent-grid">
    <section className="agent-panel"><div className="agent-panel-head"><h2><Radio size={16} /> Mission controls</h2></div>
      <div className="agent-side-body"><form className="agent-form" onSubmit={(event) => { event.preventDefault(); void launch(); }}>
        <label>Environment<select value={config.preset} onChange={(event) => update('preset', event.target.value as Mission['preset'])}>
          {Object.entries(presets).map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>
        <div className="agent-fields"><NumberInput title="World seed" value={config.seed} min={0} max={4294967295} set={(v) => update('seed', v)} />
          <NumberInput title="Water level (m)" value={config.water_level} min={0} max={12} step={.1} set={(v) => update('water_level', v)} />
          <NumberInput title="Action budget" value={config.max_steps} min={8} max={400} set={(v) => update('max_steps', v)} />
          <NumberInput title="Regions to survey" value={config.required_cells} min={1} max={100} set={(v) => update('required_cells', v)} />
          <NumberInput title="Sites to mark" value={config.required_assessments} min={0} max={12} set={(v) => update('required_assessments', v)} />
        </div>
        <details><summary>Drone configuration</summary><div className="agent-fields">
          <NumberInput title="Maximum speed (m/s)" value={config.speed ?? 12} min={2} max={25} set={(v) => update('speed', v)} />
          <NumberInput title="Camera FOV (°)" value={config.fov ?? 65} min={35} max={95} set={(v) => update('fov', v)} />
          <NumberInput title="Sensor noise" value={config.noise ?? .12} min={0} max={1} step={.01} set={(v) => update('noise', v)} />
        </div></details>
        <Button variant="default" type="submit" disabled={busy || Boolean(flight?.recorded_steps)}><Plane size={15} /> {flight ? 'New mission' : 'Launch mission'}</Button>
      </form>
      {flight && <><p className="agent-instruction">{flight.instruction}</p><div className="agent-control-grid">{actionControls.map((entry) => (
        <Button key={entry.action} disabled={busy || locked} onClick={() => send(entry.action)}><span>{entry.title}</span><kbd>{entry.key}</kbd></Button>))}</div>
        <label className="agent-check"><input type="checkbox" checked={intervention} onChange={(event) => setIntervention(event.target.checked)} /> Flag expert correction</label>
        <div className="agent-tabs"><Button disabled={busy || flight.recording || flight.metrics.outcome !== 'in_progress'} onClick={() => command('record')}>
          {flight.recording ? `Recording · ${flight.recorded_steps}` : 'Record demonstration'}</Button>
          <Button disabled={busy} onClick={() => command(flight.paused ? 'resume' : 'pause')}>{flight.paused ? 'Resume flight' : 'Pause flight'}</Button>
          <Button disabled={busy || !flight.recorded_steps} onClick={() => command('save')}>Save demonstration</Button></div>
        {saved && <div className="agent-saved"><p>Saved {saved.steps} actions</p><Button onClick={() => openReplay(saved.id)}>Open replay</Button></div>}
      </>}</div></section>
    <section className="agent-panel"><Viewport frame={flight} world={world} path={path} mode={mode} setMode={setMode} follow={follow} setFollow={setFollow} />
      <History rows={flight?.trajectory ?? []} /></section>
    <Telemetry frame={flight} metrics={flight?.metrics} />
  </div>;
}

function Replay({ episodeId, setEpisodeId, report }: { episodeId: string; setEpisodeId: (id: string) => void; report: (reason: string) => void }) {
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [world, setWorld] = useState<World | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [index, setIndex] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [mode, setMode] = useState<'rgb' | 'depth' | 'chase'>('rgb');
  const [follow, setFollow] = useState(true);
  const selected = episodeId || episodes[0]?.id;
  const sequence = episode && episode.id === selected ? episode.trajectory ?? [] : [];
  const current = index ? sequence[index - 1] : undefined;
  useEffect(() => {
    let live = true;
    void api<Episode[]>(`${root}/episodes`).then((items) => { if (live) setEpisodes(items); }).catch((reason) => report(errorMessage(reason)));
    return () => { live = false; };
  }, [report]);
  useEffect(() => {
    if (!selected) return;
    let live = true;
    void Promise.all([api<Episode>(`${root}/episodes/${selected}`), api<World>(`${root}/episodes/${selected}/world`)]).then(([data, scenario]) => {
      if (live) { setEpisode(data); setWorld(scenario); }
    }).catch((reason) => { if (live) report(errorMessage(reason)); });
    return () => { live = false; };
  }, [selected, report]);
  useEffect(() => {
    if (!selected) return;
    let live = true;
    void api<Frame>(`${root}/episodes/${selected}/frames/${index}`).then((data) => { if (live) setFrame(data); })
      .catch((reason) => { if (live) report(errorMessage(reason)); });
    return () => { live = false; };
  }, [selected, index, report]);
  useEffect(() => {
    if (!playing || index >= sequence.length) return;
    const timer = setTimeout(() => setIndex((value) => Math.min(value + 1, sequence.length)), 650 / speed);
    return () => clearTimeout(timer);
  }, [playing, index, sequence.length, speed]);
  const path = episode && sequence.length ? [episode.initial_pose.position, ...sequence.slice(0, index).map((row) => row.pose.position)] : [];
  return <div className="agent-grid"><section className="agent-panel"><div className="agent-panel-head"><h2>Episode library</h2></div><div className="agent-side-body agent-form">
    <label>Recorded episode<select aria-label="Recorded episode" value={selected ?? ''} onChange={(event) => {
      setEpisodeId(event.target.value); setFrame(null); setWorld(null); setIndex(0); setPlaying(false);
    }}><option value="" disabled>Select an episode</option>{episodes.map((item) => <option key={item.id} value={item.id}>
      {item.source}{item.policy ? ` · ${item.policy}` : ''} · {item.steps} actions · {item.id.slice(0, 6)}</option>)}</select></label>
    {episode && <><p className="agent-instruction">{episode.instruction}</p><dl><dt>Source</dt><dd>{episode.source}</dd><dt>Final outcome</dt><dd>{label(episode.metrics.outcome)}</dd>
      <dt>Recorded reward</dt><dd>{decimal(episode.recorded_reward)}</dd><dt>Corrections</dt><dd>{episode.expert_interventions}</dd></dl>
      <Button asChild><Link href={`/research?episode=${episode.id}`}>Branch this recording →</Link></Button>
      <Button asChild><a href={`/api${root}/episodes/${episode.id}/export`}><ArrowDownToLine size={14} /> Export demonstration</a></Button></>}
  </div></section><section className="agent-panel"><Viewport frame={frame} world={world} path={path} mode={mode} setMode={setMode} follow={follow} setFollow={setFollow} />
    <div className="agent-timeline"><Button onClick={() => { if (index >= sequence.length) setIndex(0); setPlaying(!(playing && index < sequence.length)); }} disabled={!sequence.length}>
      {playing && index < sequence.length ? 'Pause replay' : 'Play replay'}</Button>
      <input aria-label="Replay frame" type="range" min={0} max={sequence.length} value={index} onChange={(event) => { setIndex(event.target.valueAsNumber); setPlaying(false); }} />
      <b>{index} / {sequence.length}</b><select aria-label="Playback speed" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
        {[.5, 1, 2, 4].map((value) => <option key={value} value={value}>{value}×</option>)}</select></div>
    <History rows={sequence} index={index} choose={(value) => { setIndex(value); setPlaying(false); }} /></section>
  <Telemetry frame={frame} transition={current} /></div>;
}

function RunMetrics({ metrics, replay }: { metrics: Metric[]; replay: (id: string) => void }) {
  const updates = metrics.filter((item) => item.kind === 'training');
  const evaluations = metrics.filter((item) => item.kind === 'evaluation');
  const training = updates.at(-1);
  const latest = evaluations.at(-1) ?? training;
  const view = [['Steps', training?.steps ?? '—'], ['Training episodes', training?.episodes ?? '—'], ['Mean reward', decimal(latest?.mean_episode_reward)],
    ['Mission success', percent(latest?.success_rate)], ['Coverage', percent(latest?.coverage)], ['Energy used', percent(latest?.energy)],
    ['Collisions', latest?.collisions ?? '—'], ['Validation accuracy', percent(training?.validation_accuracy)]];
  return <><div className="agent-metrics training">{view.map(([name, value]) => <div key={name}><small>{name}</small><b>{value}</b></div>)}</div>
    {updates.length > 0 && <div className="agent-chart"><h3>Training curves</h3><ResponsiveContainer width="100%" height={170} initialDimension={{ width: 520, height: 170 }}>
      <LineChart data={updates} margin={{ top: 14, right: 18, bottom: 0, left: 0 }}><XAxis dataKey="steps" stroke="#767676" fontSize={10} />
        <YAxis width={46} stroke="#767676" fontSize={10} /><Tooltip contentStyle={{ background: '#ffffff', color: '#1e2124', border: '1px solid #aaaaaa' }} />
        <Line dataKey="train_loss" name="BC loss" stroke="#1e2124" isAnimationActive={false} /><Line dataKey="validation_loss" name="Validation loss" stroke="#767676" isAnimationActive={false} />
        <Line dataKey="loss" name="PPO loss" stroke="#aaaaaa" isAnimationActive={false} /><Line dataKey="mean_episode_reward" name="Mean reward" stroke="#1e2124" isAnimationActive={false} />
      </LineChart></ResponsiveContainer></div>}
    {evaluations.length > 0 && <div className="agent-results"><h3>Held-out evaluation</h3>{evaluations.slice(-6).map((item, index) => <article key={index}>
      <div><b>{item.policy}</b><p>{item.episodes} episodes · {decimal(item.mean_episode_reward)} mean reward · {percent(item.success_rate)} success · {percent(item.coverage)} coverage</p></div>
      <div className="agent-tabs">{item.replay_ids?.map((id, i) => <Button key={id} onClick={() => replay(id)}>Replay {i + 1}</Button>)}</div>
    </article>)}</div>}
  </>;
}

function TrainingPanel({ replay, report, initialRun }: { initialRun?: string; replay: (run: string) => void; report: (reason: string) => void }) {
  const scenario = useWorkflow((state) => state.scenario);
  const [config, setConfig] = useState(() => ({ ...defaultTraining, mission: { ...defaultTraining.mission, ...missionFromScenario(scenario) } }));
  const [runs, setRuns] = useState<Run[]>([]);
  const [selected, setSelected] = useState(initialRun ?? '');
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const key = selected || runs[0]?.id;
  useEffect(() => {
    let live = true;
    const poll = () => void api<Run[]>(`${root}/runs`).then((items) => { if (live) setRuns(items); }).catch((reason) => { if (live) report(errorMessage(reason)); });
    poll(); const timer = setInterval(poll, 1300);
    return () => { live = false; clearInterval(timer); };
  }, [report]);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const poll = () => void api<Run>(`${root}/runs/${key}`).then((data) => { if (live) setRun(data); }).catch((reason) => { if (live) report(errorMessage(reason)); });
    poll(); const timer = setInterval(poll, 900);
    return () => { live = false; clearInterval(timer); };
  }, [key, report]);
  async function request(action?: string) {
    setBusy(true);
    try {
      const result = await api<Run>(action ? `${root}/runs/${key}/${action}` : `${root}/runs`, 'POST', action ? undefined : config);
      setSelected(result.id); setRun(result);
    } catch (reason) { report(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  function update<K extends keyof Training>(key: K, value: Training[K]) { setConfig((previous) => ({ ...previous, [key]: value })); }
  const status = run?.status ?? '';
  return <div className="agent-training-grid"><section className="agent-panel"><div className="agent-panel-head"><h2>Configure training</h2></div>
    <form className="agent-form agent-side-body" onSubmit={(event) => { event.preventDefault(); void request(); }}>
      <label>Algorithm<select value={config.algorithm} onChange={(event) => update('algorithm', event.target.value as Training['algorithm'])}>
        {(['bc', 'ppo', 'baselines'] as const).map((value) => <option key={value} value={value}>{algorithmNames[value]}</option>)}</select></label>
      <label>Device<select value={config.device} onChange={(event) => update('device', event.target.value as Training['device'])}>
        <option value="cpu">CPU</option><option value="auto">Auto</option><option value="cuda">CUDA</option></select></label>
      <NumberInput title="Training seed" value={config.seed} min={0} max={4294967295} set={(v) => update('seed', v)} />
      {config.algorithm !== 'baselines' && <NumberInput title="Learning rate" min={.00001} max={.05} step={.00001} value={config.learning_rate} set={(v) => update('learning_rate', v)} />}
      {config.algorithm === 'bc' && <div className="agent-fields"><NumberInput title="Epochs" min={1} max={100} value={config.epochs} set={(v) => update('epochs', v)} />
        <NumberInput title="Fallback demos" min={2} max={20} value={config.demos} set={(v) => update('demos', v)} /></div>}
      {config.algorithm === 'ppo' && <div className="agent-fields"><NumberInput title="Step budget" min={32} max={100000} value={config.timesteps} set={(v) => update('timesteps', v)} />
        <NumberInput title="Parallel environments" min={1} max={4} value={config.environments} set={(v) => update('environments', v)} /></div>}
      <label>Training environment<select value={config.mission.preset} onChange={(event) => update('mission', { ...config.mission, preset: event.target.value as Mission['preset'] })}>
        {Object.entries(presets).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
      <NumberInput title="Actions per episode" min={8} max={400} value={config.mission.max_steps} set={(v) => update('mission', { ...config.mission, max_steps: v })} />
      <Button type="submit" variant="default" disabled={busy || runs.some((row) => active.has(row.status))}>Start run</Button>
    </form></section>
    <section className="agent-panel"><div className="agent-panel-head"><h2><Activity size={16} /> Training dashboard</h2>
      <span className="agent-state" data-status={status}>{status || 'Idle'}</span></div>
      <div className="agent-side-body"><div className="agent-run-toolbar"><label>Run<select aria-label="Training run" value={key ?? ''} onChange={(event) => setSelected(event.target.value)}>
        {!runs.length && <option value="">No runs yet</option>}{runs.map((item) => <option key={item.id} value={item.id}>
          {algorithmNames[item.config.algorithm]} · {item.status} · {item.id.slice(0, 6)}</option>)}</select></label>
        {run && <div className="agent-tabs">
          {active.has(status) && <Button disabled={busy || status === 'stopping'} onClick={() => request('stop')}>Stop run</Button>}
          {!active.has(status) && (run.config.algorithm === 'bc' || run.config.algorithm === 'ppo') && <Button disabled={busy} onClick={() => request('resume')}>Resume training</Button>}
          {run.checkpoint && <><Button asChild><Link href="/lab" onClick={() => {
            const algorithm = run.config.algorithm;
            if (algorithm === 'bc' || algorithm === 'ppo') useWorkflow.getState().attachCheckpoint({
              id: run.id, algorithm, label: algorithm.toUpperCase() + ' ' + run.id.slice(0, 6),
            });
          }}>Compare checkpoint →</Link></Button><Button disabled={busy || active.has(status)} onClick={() => request('evaluate')}>Evaluate checkpoint</Button>
            <Button asChild><a href={`/api${root}/runs/${run.id}/checkpoint/download`}><ArrowDownToLine size={14} /> Checkpoint</a></Button></>}
        </div>}</div>
        {run?.error && <p role="alert" className="agent-run-error">{run.error}</p>}
        {run?.demonstration_source && <p>Demonstration source {run.demonstration_source} · Device {run.device}</p>}
        <RunMetrics metrics={run?.metrics ?? []} replay={replay} />
        {run && <details><summary>Training log</summary><pre className="agent-log">{run.logs || 'The worker has not emitted logs yet.'}</pre></details>}
      </div></section>
  </div>;
}

export default function AgentStudio({ initialRun, initialEpisode }: { initialRun?: string; initialEpisode?: string }) {
  const dataset = useWorkflow((state) => state.dataset);
  const [tab, setTab] = useState<'flight' | 'training' | 'replay'>(initialEpisode ? 'replay' : initialRun ? 'training' : 'flight');
  const [flight, setFlight] = useState<Flight | null>(null);
  const [world, setWorld] = useState<World | null>(null);
  const [episode, setEpisode] = useState(initialEpisode ?? '');
  const [error, setError] = useState('');
  const flightId = flight?.id;
  const openReplay = useCallback((id: string) => { setEpisode(id); setTab('replay'); }, []);
  useEffect(() => () => { if (flightId) void fetch(`/api${root}/flights/${flightId}`, { method: 'DELETE', keepalive: true }).catch(() => {}); }, [flightId]);
  return <div className="agent-app">
    <main className="agent-main"><StageTitle stage={2} description="Fly a mission, record demonstrations, or train a policy on simulated observations.">
      <Button asChild><Link href={dataset ? `/research?dataset=${dataset.id}` : '/research'}>Continue to research →</Link></Button>
    </StageTitle>
      <div className="agent-tabs">{([['flight', 'Flight Studio'], ['training', 'Training'], ['replay', 'Replay']] as const).map(([key, title]) => (
        <Button key={key} variant="outline" aria-pressed={tab === key} onClick={() => setTab(key)}>{title}</Button>))}</div>
      {error && <div className="agent-error" role="alert"><CircleAlert size={16} />{error}<Button variant="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={14} /></Button></div>}
      {tab === 'flight' && <FlightStudio flight={flight} setFlight={setFlight} world={world} setWorld={setWorld} openReplay={openReplay} report={setError} />}
      {tab === 'training' && <TrainingPanel initialRun={initialRun} replay={openReplay} report={setError} />}
      {tab === 'replay' && <Replay episodeId={episode} setEpisodeId={setEpisode} report={setError} />}
    </main></div>;
}
