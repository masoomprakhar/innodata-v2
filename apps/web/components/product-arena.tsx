'use client';

import { ChartColumn } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { type Episode, type Frame, type Run as Training, type Images } from '@/lib/agents';
import { labels, number, percent, wait, type Benchmark, type BenchmarkAgent, type ResearchResult } from '@/lib/product';
import { api, presets } from '@/lib/world';
import { useWorkflow, missionFromScenario } from '@/lib/workflow';
import { Button } from './ui/button';

export function FlightImage({ images, title, depth = false }: { images?: Images; title: string; depth?: boolean }) {
  return <div className="product-flight-image">{images && <Image width={64} height={48} unoptimized alt={title} src={`data:image/png;base64,${depth ? images.depth : images.rgb}`} />}</div>;
}

export function Coverage({ cells, trajectory }: { cells: { x: number; z: number }[]; trajectory?: number[][] }) {
  return <div className="product-coverage" role="img" aria-label={trajectory ? 'Drone path and observed coverage' : 'Observed coverage map'}>
    {cells.map(({ x, z }) => <i key={`${x},${z}`} style={{ left: `${(x + 14) / 28 * 100}%`, top: `${(z + 11) / 22 * 100}%` }} />)}
    {trajectory?.map((point, index) => <b key={index} style={{ left: `${(point[0] / 24 + 14) / 28 * 100}%`, top: `${(point[2] / 24 + 11) / 22 * 100}%` }} />)}
  </div>;
}

function Flight({ value, index, depth }: { value: BenchmarkAgent; index: number; depth: boolean }) {
  const shownIndex = Math.min(index, value.trajectory.length);
  const [frame, setFrame] = useState<{ index: number; data: Frame } | null>(null);
  useEffect(() => {
    if (!shownIndex) return;
    let live = true;
    void api<Frame>(`/agents/episodes/${value.episode}/frames/${shownIndex}`).then((data) => { if (live) setFrame({ index: shownIndex, data }); }).catch(() => { if (live) setFrame(null); });
    return () => { live = false; };
  }, [shownIndex, value.episode]);
  const step = shownIndex ? value.trajectory[shownIndex - 1] : undefined;
  const metrics = step?.metrics;
  const decision = shownIndex ? value.decisions[shownIndex - 1] : null;
  return <article className="product-agent"><h3>{value.label}</h3><span className="product-tag">Recorded simulation</span>
    <FlightImage images={shownIndex ? frame?.index === shownIndex ? frame.data.images : undefined : value.initial.observation} title={`${value.label} ${depth ? 'depth' : 'camera view'}`} depth={depth} />
    <Coverage cells={index >= value.trajectory.length ? value.memory.cells : []} trajectory={[value.initial.pose.position, ...value.trajectory.slice(0, shownIndex).map((row) => row.pose.position)]} />
    <dl className="product-grid-values"><div><dt>Action</dt><dd>{step?.action_name.replaceAll('_', ' ') ?? 'Initial observation'}</dd></div>
      <div><dt>Battery</dt><dd>{percent(step?.pose.battery ?? value.initial.pose.battery)}</dd></div>
      <div><dt>Coverage</dt><dd>{percent(metrics?.coverage)}</dd></div><div><dt>Sites marked</dt><dd>{metrics?.assessments ?? '—'}</dd></div>
      <div><dt>Mission state</dt><dd>{metrics?.outcome.replaceAll('_', ' ') ?? 'Ready'}</dd></div><div><dt>Run time</dt><dd>{(value.elapsed_ms / 1000).toFixed(2)} s</dd></div>
      <div><dt>Decision confidence</dt><dd>{percent(decision?.confidence)}</dd></div><div><dt>Reward</dt><dd>{number(metrics?.total_reward)}</dd></div></dl>
    {value.visual ? <p>{value.visual.method} · {value.visual.correct ? 'Correct' : 'Incorrect'} · {value.visual.prediction} / {value.visual.expected} · {percent(value.visual.confidence)} confidence</p> : <p>Visual answer unavailable for this controller.</p>}
  </article>;
}

export function ArenaPlayback({ result }: { result: Benchmark }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [depth, setDepth] = useState(false);
  const max = Math.max(...result.agents.map((item) => item.trajectory.length));
  useEffect(() => {
    if (!playing || index >= max) return;
    const timer = setTimeout(() => setIndex((value) => Math.min(max, value + 1)), 850 / speed);
    return () => clearTimeout(timer);
  }, [playing, index, max, speed]);
  return <><div className="product-playback"><Button onClick={() => { if (index >= max) setIndex(0); setPlaying(!playing || index >= max); }}>{playing && index < max ? 'Pause comparison' : 'Play comparison'}</Button>
    <label>Comparison step<input type="range" min="0" max={max} value={index} onChange={(e) => { setIndex(e.target.valueAsNumber); setPlaying(false); }} /></label><span>{index} / {max}</span>
    <select aria-label="Comparison speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>{[.5, 1, 2, 4].map((value) => <option key={value} value={value}>{value}×</option>)}</select>
    <Button aria-pressed={depth} onClick={() => setDepth(!depth)}>{depth ? 'Show RGB' : 'Show depth'}</Button></div>
    <p className="product-muted">Seed {result.mission.seed} · {result.mission.max_steps} actions per controller · {result.mission.preset}</p>
    <div className="product-compare">{result.agents.map((value) => <Flight value={value} index={index} depth={depth} key={value.agent} />)}</div></>;
}

type Providers = { providers: Record<string, { label: string; available: boolean; external: boolean }>; checkpoint: boolean; learning: boolean };
export default function ProductArena({ refresh, initialRun }: { refresh: () => void; initialRun?: string }) {
  const { scenario, dataset, checkpoint, attachBenchmark } = useWorkflow();
  const [providers, setProviders] = useState<Providers>();
  const [checkpoints, setCheckpoints] = useState<Training[]>([]);
  const [human, setHuman] = useState<Episode[]>([]);
  const [configuration, setConfiguration] = useState({ name: 'Flood assessment benchmark', seed: scenario?.config.seed ?? 3900000001, steps: 24, preset: scenario?.config.preset ?? 'village', water: scenario?.config.parameters.water_level ?? 7.5 });
  const [agents, setAgents] = useState(['random', 'sweep']);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [person, setPerson] = useState(() => useWorkflow.getState().recording?.id ?? '');
  const [provider, setProvider] = useState('');
  const [consent, setConsent] = useState(false);
  const [runs, setRuns] = useState<ResearchResult<Benchmark>[]>([]);
  const [run, setRun] = useState<ResearchResult<Benchmark>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void Promise.all([api<Providers>('/research/providers'), api<Training[]>('/agents/runs'), api<Episode[]>('/agents/episodes'), api<ResearchResult<Benchmark>[]>('/research/runs')])
      .then(([status, training, episodes, history]) => {
        setProviders(status); setCheckpoints(training.filter((item) => item.checkpoint));
        setHuman(episodes.filter((item) => item.source === 'human' && item.metrics.outcome !== 'in_progress'));
        if (checkpoint && training.some((item) => item.id === checkpoint.id && item.checkpoint)) {
          setPick({ [checkpoint.algorithm]: checkpoint.id });
          setAgents(['sweep', checkpoint.algorithm]);
        }
        const previous = initialRun ?? useWorkflow.getState().benchmark?.id;
        if (previous && history.some((item) => item.kind === 'benchmark' && item.id === previous)) {
          void api<ResearchResult<Benchmark>>(`/research/runs/${previous}`).then(setRun).catch((reason) => setError(String(reason)));
        }
        setRuns(history.filter((item) => item.kind === 'benchmark'));
        setProvider(Object.keys(status.providers).find((name) => name !== 'heuristic' && status.providers[name].available) ?? '');
      }).catch((reason) => setError(String(reason)));
  }, [checkpoint, initialRun]);
  function setting(key: string, value: string | number) { setConfiguration((old) => ({ ...old, [key]: value })); }
  const available = (mode: string) => mode === 'human' ? human.length > 0 : mode === 'bc' || mode === 'ppo' ? checkpoints.some((item) => item.config.algorithm === mode)
    : mode === 'planner' || mode === 'vla' ? providers?.checkpoint && providers.learning : mode === 'prompted' ? Object.entries(providers?.providers ?? {}).some(([name, value]) => name !== 'heuristic' && value.available) : true;
  async function submit() {
    setBusy(true); setError('');
    try {
      const selected = human.find((item) => item.id === person);
      const mission = agents.includes('human') && selected ? { ...selected.config, seed: selected.world_seed } : {
        ...missionFromScenario(scenario), seed: configuration.seed, max_steps: configuration.steps, preset: configuration.preset, water_level: configuration.water };
      const job = await api<ResearchResult<Benchmark>>('/product/benchmark', 'POST', { name: configuration.name, agents, mission, dataset: dataset?.id,
        checkpoints: Object.fromEntries(Object.entries(pick).filter(([key, value]) => agents.includes(key) && value)), human_episode: agents.includes('human') ? person || null : null,
        ...(agents.includes('prompted') ? { provider, external_opt_in: consent } : {}) });
      setRuns((old) => [job, ...old]);
      const finished = await wait(() => api<ResearchResult<Benchmark>>(`/research/runs/${job.id}`), setRun);
      attachBenchmark({ id: finished.id, label: configuration.name });
      setRuns((old) => old.map((item) => item.id === job.id ? finished : item)); refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }
  return <div className="product-split"><section className="product-card"><h2>Comparison settings</h2><form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <label>Experiment name<input required maxLength={80} value={configuration.name} onChange={(event) => setting('name', event.target.value)} /></label>
    <fieldset><legend>Choose two to four controllers</legend>{Object.entries(labels).map(([key, label]) => <label className="product-check" key={key}>
      <input type="checkbox" checked={agents.includes(key)} disabled={!available(key) || (agents.length >= 4 && !agents.includes(key))}
        onChange={() => setAgents((old) => old.includes(key) ? old.filter((item) => item !== key) : [...old, key])} />{label}{!available(key) && <small>Unavailable</small>}</label>)}</fieldset>
    {agents.includes('human') ? <label>Recorded mission<select required value={person} onChange={(event) => setPerson(event.target.value)}><option value="">Choose completed recording</option>
      {human.map((item) => <option key={item.id} value={item.id}>{item.config.preset} · seed {item.world_seed} · {item.id.slice(0, 6)}</option>)}</select></label> : <>
      <label>Preset<select value={configuration.preset} onChange={(event) => setting('preset', event.target.value)}>{Object.entries(presets).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
      <label>Shared world seed<input type="number" min={0} max={4294967295} required value={configuration.seed} onChange={(event) => setting('seed', Number(event.target.value))} /></label>
      <div className="product-fields"><label>Action budget<input type="number" min={8} max={agents.includes('prompted') ? 24 : 64} required value={configuration.steps} onChange={(event) => setting('steps', Number(event.target.value))} /></label>
        <label>Water level (m)<input type="number" min={0} max={12} step=".1" required value={configuration.water} onChange={(event) => setting('water', Number(event.target.value))} /></label></div></>}
    {['bc', 'ppo'].filter((key) => agents.includes(key)).map((key) => <label key={key}>{labels[key]} checkpoint<select required value={pick[key] ?? ''} onChange={(event) => setPick({ ...pick, [key]: event.target.value })}>
      <option value="">Select checkpoint</option>{checkpoints.filter((item) => item.config.algorithm === key).map((item) => <option key={item.id} value={item.id}>{item.id.slice(0, 8)}</option>)}</select></label>)}
    {agents.includes('prompted') && <><label>Vision provider<select value={provider} onChange={(event) => { setProvider(event.target.value); setConsent(false); }}>
      {Object.entries(providers?.providers ?? {}).filter(([key]) => key !== 'heuristic').map(([key, item]) => <option disabled={!item.available} key={key} value={key}>{item.label}</option>)}</select></label>
      {providers?.providers[provider]?.external && <label className="product-check"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> Send simulated frames to provider</label>}</>}
    <Button variant="default" type="submit" disabled={busy || agents.length < 2 || (agents.includes('prompted') && (!provider || (providers?.providers[provider]?.external && !consent)))}>Run benchmark</Button>
  </form><p>Human comparisons use the recording’s original scenario settings and action budget. <Link href="/agent-training">Record a mission</Link></p></section>
  <section className="product-card"><h2>Synchronized flight playback</h2>
    <label>Benchmark history<select value={run?.id ?? ''} onChange={(event) => { if (event.target.value) void api<ResearchResult<Benchmark>>(`/research/runs/${event.target.value}`).then(setRun).catch((reason) => setError(String(reason))); }}>
      <option value="">Select a run</option>{runs.map((item) => <option value={item.id} key={item.id}>{item.result?.name ?? item.id.slice(0, 10)} · {item.status}</option>)}</select></label>
    {error && <p role="alert" className="product-error">{error}</p>}
    {!run && <div className="playback-empty"><ChartColumn size={40} /><h3>Compare recorded flights</h3><p>Run two to four controllers on one scenario or select a previous comparison.</p></div>}
    {run && <p role="status">{run.status}{run.total ? ` · ${run.progress ?? 0} / ${run.total} controllers` : ''}</p>}
    {run?.status === 'running' && <Button onClick={() => void api(`/research/runs/${run.id}/cancel`, 'POST').catch((reason) => setError(String(reason)))}>Stop benchmark</Button>}
    {run?.result && <><ArenaPlayback key={run.id} result={run.result} /><div className="product-buttons">
      <Button asChild><a href={`/api/product/experiments/${run.id}/report/json`}>Export JSON</a></Button><Button asChild><a href={`/api/product/experiments/${run.id}/report/csv`}>Export CSV</a></Button></div></>}
  </section></div>;
}
