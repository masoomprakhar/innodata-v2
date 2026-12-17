'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Annotation, Frame, Job, Modality } from '@/lib/task-factory';
import { modalities } from '@/lib/task-factory';
import { api, presets } from '@/lib/world';
import { number, percent, print, type Evaluation, type Experiment, type ResearchResult, type Science, type VisualRow } from '@/lib/product';
import { useWorkflow } from '@/lib/workflow';
import { Coverage } from './product-arena';
import { Button } from './ui/button';

const message = (error: unknown) => error instanceof Error ? error.message : String(error);
export const asset = (id: string, frame: string, mode = 'rgb') => `/api/visual/jobs/${id}/frames/${frame}/asset/${mode}`;

type Version = { manifest: { schema_version: string; width: number; height: number }; versions: { id: string; created_at: string }[];
  provenance: { environments: { id: string; preset: keyof typeof presets; seed: number; weather: string; split: string }[] } };
type Validation = { valid: boolean; checked_frames: number; checked_questions: number; sha256: string; issues: string[] };

export function DatasetExplorer({ jobs, refresh }: { jobs: Job[]; refresh: () => void }) {
  const [selected, setSelected] = useState(() => useWorkflow.getState().dataset?.id ?? '');
  const [query, setQuery] = useState('');
  const [split, setSplit] = useState('');
  const [preset, setPreset] = useState('');
  const [frames, setFrames] = useState<Frame[]>([]);
  const [version, setVersion] = useState<Version>();
  const [validated, setValidated] = useState<Validation>();
  const [images, setImages] = useState<Annotation[]>([]);
  const [overlay, setOverlay] = useState(false);
  const [modality, setModality] = useState<Modality>('rgb');
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const visible = jobs.filter((job) => job.status === 'completed' && job.config.name.toLowerCase().includes(query.toLowerCase()) &&
    (!preset || job.config.presets.includes(preset as keyof typeof presets)));
  const id = visible.find((job) => job.id === selected)?.id ?? visible[0]?.id;
  const subset = frames.filter((frame) => !split || frame.split === split);
  const frame = subset[index % Math.max(1, subset.length)];
  const current = visible.find((job) => job.id === id);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void Promise.all([api<Frame[]>(`/visual/jobs/${id}/frames`), api<Version>(`/product/datasets/${id}/version`)]).then(([items, data]) => {
      if (live) { setFrames(items); setVersion(data); }
    }).catch((reason) => { if (live) setError(message(reason)); });
    return () => { live = false; };
  }, [id]);
  const frameId = frame?.id;
  useEffect(() => {
    if (!frameId || !overlay || !id) return;
    let live = true;
    void api<{ objects: Annotation[] }>(`/visual/jobs/${id}/frames/${frameId}/annotations`).then((value) => { if (live) setImages(value.objects); }).catch(() => {});
    return () => { live = false; };
  }, [frameId, overlay, id]);
  useEffect(() => {
    if (!playing || !subset.length) return;
    const timer = setInterval(() => setIndex((value) => (value + 1) % subset.length), 900);
    return () => clearInterval(timer);
  }, [playing, subset.length]);
  async function validate() {
    try { setValidated(await api<Validation>(`/product/datasets/${id}/validate`)); }
    catch (reason) { setError(message(reason)); }
  }
  return <div className="product-split"><section className="product-card"><h2>Dataset library</h2><label>Search datasets<input value={query} onChange={(event) => { setQuery(event.target.value); setIndex(0); setValidated(undefined); }} /></label>
    <label>Environment filter<select value={preset} onChange={(event) => setPreset(event.target.value)}><option value="">All environments</option>{Object.entries(presets).map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>
    <label>Dataset version<select value={id ?? ''} onChange={(event) => { setSelected(event.target.value); setFrames([]); setIndex(0); setValidated(undefined); }}>
      {!id && <option value="">No completed datasets</option>}{visible.map((item) => <option key={item.id} value={item.id}>{item.config.name} · {item.id.slice(0, 6)}</option>)}</select></label>
    <label>Observation split<select value={split} onChange={(event) => { setSplit(event.target.value); setIndex(0); }}><option value="">All splits</option><option>train</option><option>validation</option><option>test</option></select></label>
    <div className="product-buttons"><Button onClick={() => void api('/product/reference', 'POST').then(refresh).catch((reason) => setError(message(reason)))}>Load bundled dataset</Button>
      <Button asChild><Link href="/visual-task-factory">Generate dataset</Link></Button></div>
    {version && id && <><h3>Versions</h3><ul>{version.versions.map((item) => <li key={item.id}>{item.id.slice(0, 8)} · {new Date(item.created_at).toLocaleDateString()}</li>)}</ul>
      <ul>{version.provenance.environments.map((item) => <li key={item.id}>{presets[item.preset]} · {item.weather} · {item.split}</li>)}</ul></>}
  </section><section className="product-card"><h2>Observation explorer</h2>{error && <p role="alert" className="product-error">{error}</p>}
    {id && current && <><p>{current.config.name} · {current.statistics?.frames} frames · {current.statistics?.questions} questions · schema {version?.manifest.schema_version}</p>
      <div className="product-buttons">{Object.entries(modalities).map(([key, name]) => <Button key={key} aria-pressed={modality === key} onClick={() => setModality(key as Modality)}>{name}</Button>)}
        <Button aria-pressed={overlay} onClick={() => { setImages([]); setOverlay(!overlay); }}>Annotations</Button>
        <Button onClick={() => setPlaying(!playing)} disabled={!subset.length}>{playing ? 'Pause frames' : 'Play frames'}</Button>
        <Button onClick={validate}>Validate dataset</Button><Button asChild><a href={`/api/visual/jobs/${id}/export/zip`}>Download ZIP</a></Button></div>
      {validated && <p role="status">{validated.valid ? 'Validation passed' : `${validated.issues.length} validation issues`} · {validated.checked_frames} frames · {validated.checked_questions} questions · SHA-256 {validated.sha256.slice(0, 16)}…</p>}
      {validated?.issues.map((line) => <p className="product-error" key={line}>{line}</p>)}
      {frame && <div className="product-data-view"><Image unoptimized width={frame.camera.width} height={frame.camera.height} alt={`${modalities[modality]} frame`} src={asset(id, frame.id, modality)} />
        {overlay && images.filter((obj) => obj.kind !== 'water' && obj.kind !== 'terrain' && obj.pixels > 15).map((obj) => <i key={obj.instance_id} title={obj.object_id} style={{
          left: `${obj.bbox[0] / frame.camera.width * 100}%`, top: `${obj.bbox[1] / frame.camera.height * 100}%`,
          width: `${(obj.bbox[2] - obj.bbox[0]) / frame.camera.width * 100}%`, height: `${(obj.bbox[3] - obj.bbox[1]) / frame.camera.height * 100}%` }} />)}</div>}
      <div className="product-thumbnails">{subset.map((item, idx) => <button key={item.id} type="button" aria-pressed={item.id === frame?.id} aria-label={`Preview ${item.id}`}
        onClick={() => { setIndex(idx); setImages([]); setPlaying(false); }}><Image unoptimized width={96} height={72} alt="" src={asset(id, item.id)} /><span>{item.id}</span></button>)}</div></>}
  </section></div>;
}

type Failure = { evaluation: string; dataset: string; frame: string; failure: VisualRow; scenario: unknown };

export function FailureStudio({ experiments, refresh }: { experiments: Experiment[]; refresh: () => void }) {
  const [key, setKey] = useState('');
  const [evaluation, setEvaluation] = useState<Evaluation>();
  const [question, setQuestion] = useState('');
  const [failure, setFailure] = useState<Failure>();
  const [frame, setFrame] = useState('');
  const [mask, setMask] = useState(false);
  const [adapted, setAdapted] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const eligible = experiments.filter((item) => item.kind === 'evaluation' && item.status === 'completed');
  const selectedEvaluation = useWorkflow((state) => state.evaluation);
  const run = key || eligible.find((item) => item.id === selectedEvaluation?.id)?.id || eligible[0]?.id;
  const row = evaluation?.items.find((item) => item.id === question && !item.correct) ?? evaluation?.items.find((item) => !item.correct);
  const rowId = row?.id;
  const dataset = evaluation?.dataset;
  useEffect(() => {
    if (!run) return;
    let live = true;
    void api<ResearchResult<Evaluation>>(`/research/runs/${run}`).then((item) => { if (live) setEvaluation(item.result); }).catch((reason) => { if (live) setError(message(reason)); });
    return () => { live = false; };
  }, [run]);
  useEffect(() => {
    if (!run || !rowId || !dataset) return;
    let live = true;
    void api<Failure>(`/product/failures/${run}/${rowId}`).then((item) => { if (live) setFailure(item); }).catch((reason) => { if (live) setError(message(reason)); });
    return () => { live = false; };
  }, [run, rowId, dataset]);
  async function target() {
    setPending(true); setError('');
    try {
      const item = await api<{ dataset: string }>('/research/curriculum', 'POST', { evaluation: run, question: row?.id, difficulty: 7 });
      setAdapted(item.dataset); refresh();
    } catch (reason) { setError(message(reason)); }
    finally { setPending(false); }
  }
  return <div className="product-split"><section className="product-card"><h2>Failure selection</h2>
    <label>Visual evaluation<select value={run ?? ''} onChange={(e) => { setKey(e.target.value); setEvaluation(undefined); setAdapted(''); setQuestion(''); setFrame(''); setFailure(undefined); }}>
      {!run && <option value="">No evaluations</option>}{eligible.map((item) => <option value={item.id} key={item.id}>{item.title} · {item.id.slice(0, 8)}</option>)}</select></label>
    <label>Incorrect or missing answer<select value={row?.id ?? ''} onChange={(e) => { setQuestion(e.target.value); setAdapted(''); setFrame(''); setFailure(undefined); }}>
      {!row && <option value="">No failures</option>}{evaluation?.items.filter((item) => !item.correct).map((item) => <option value={item.id} key={item.id}>{item.id} · {item.category} · {item.split}</option>)}</select></label>
    <Button asChild><Link href="/research">Run visual evaluation</Link></Button>
    {row && row.split === 'test' && <p>Frozen test evidence is available for review. Scenario generation uses training and validation failures.</p>}
    <Button onClick={target} disabled={pending || !row || row.split === 'test'}>Generate similar scenario</Button>
    {adapted && <p role="status"><Link href={`/visual-task-factory?dataset=${adapted}`}>Open targeted dataset · {adapted.slice(0, 8)} →</Link></p>}
  </section><section className="product-card"><h2>Failure analysis</h2>{error && <p role="alert" className="product-error">{error}</p>}
    {row && <><h3>{row.question}</h3><p>Prediction {row.prediction ?? 'Abstained'} · Verified answer {print(row.expected)} · Confidence {percent(row.confidence)} · {row.failure}</p>
      {!dataset && <p>This older evaluation predates saved evidence links. Run it again to inspect the frames.</p>}
      {dataset && failure && <><div className="product-buttons">{row.frame_ids.map((key, i) => <Button key={key} aria-pressed={(frame || failure.frame) === key} onClick={() => setFrame(key)}>Replay frame {i + 1}</Button>)}
        <Button aria-pressed={mask} onClick={() => setMask(!mask)}>{mask ? 'Show RGB' : 'Show semantic mask'}</Button></div>
        <div className="product-data-view"><Image width={384} height={288} unoptimized alt={mask ? 'Relevant semantic mask' : 'Original observation'} src={asset(dataset, frame || failure.frame, mask ? 'semantic' : 'rgb')} /></div>
        {failure.scenario !== undefined && <details><summary>Scenario configuration</summary><pre>{JSON.stringify(failure.scenario, null, 2)}</pre></details>}</>}
    </>}
  </section></div>;
}

export function ExperimentHistory({ rows }: { rows: Experiment[] }) {
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [reports, setReports] = useState<{ kind?: string; status?: string; config?: object; metrics?: object[]; result?: {
    configuration?: object; summary?: object; agents?: { label: string; metrics: object }[]; latent_mse?: unknown; metrics?: object;
  } }[]>([]);
  const [error, setError] = useState('');
  async function compare() {
    try { setReports(await Promise.all(selected.map((id) => api<(typeof reports)[number]>(`/product/experiments/${id}/report/json`)))); }
    catch (reason) { setError(message(reason)); }
  }
  return <section className="product-card"><h2>Experiment history</h2><label>Search experiments<input value={filter} onChange={(event) => setFilter(event.target.value.toLowerCase())} /></label>
    <table><thead><tr><th>Compare</th><th>Run</th><th>Created</th><th>Status</th><th>Reports</th></tr></thead><tbody>{rows.filter((item) => `${item.title} ${item.kind} ${item.status}`.toLowerCase().includes(filter)).map((item) =>
      <tr key={item.id}><td><input type="checkbox" aria-label={`Compare ${item.id.slice(0, 8)}`} checked={selected.includes(item.id)} disabled={selected.length >= 2 && !selected.includes(item.id)}
        onChange={() => setSelected((old) => old.includes(item.id) ? old.filter((id) => id !== item.id) : [...old, item.id])} /></td><td>{item.title}<small>{item.kind} · {item.id.slice(0, 8)}</small></td><td>{new Date(item.created_at).toLocaleString()}</td><td>{item.status}</td>
        <td><a href={`/api/product/experiments/${item.id}/report/json`}>JSON</a> · <a href={`/api/product/experiments/${item.id}/report/csv`}>CSV</a></td></tr>)}</tbody></table>
    {error && <p role="alert" className="product-error">{error}</p>}
    <Button disabled={selected.length !== 2} onClick={compare}>Compare selected runs</Button>
    {reports.length > 0 && <div className="product-compare">{reports.map((item, i) => <article key={i}><h3>{rows.find((run) => run.id === selected[i])?.title ?? item.kind}</h3>
      <p>{item.status}</p><h4>Measured outcomes</h4><pre>{JSON.stringify(item.result?.summary ?? item.result?.agents?.map(({ label, metrics }) => ({ label, metrics })) ??
         item.result?.metrics ?? item.metrics?.slice(-3) ?? item.result?.latent_mse ?? 'No measured outcome recorded', null, 2)}</pre>
      {(item.config || item.result?.configuration) && <details><summary>Configuration snapshot</summary><pre>{JSON.stringify(item.config ?? item.result?.configuration, null, 2)}</pre></details>}
    </article>)}</div>}
  </section>;
}

export function ScientificDashboard({ experiments, jobs }: { experiments: Experiment[]; jobs: Job[] }) {
  const [filters, setFilters] = useState({ dataset: '', model: '', preset: '', weather: '', difficulty: '', since: '', experiment: '' });
  const [results, setResults] = useState<Science>();
  const [error, setError] = useState('');
  const search = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  useEffect(() => {
    let live = true;
    void api<Science>(`/product/science?${search}`).then((data) => { if (live) setResults(data); }).catch((reason) => { if (live) setError(message(reason)); });
    return () => { live = false; };
  }, [search]);
  const set = (key: string, value: string) => setFilters((old) => ({ ...old, [key]: value }));
  const choices = (title: string, key: keyof typeof filters, options: [string, string][]) => <label>{title}<select value={filters[key]} onChange={(event) => set(key, event.target.value)}>
    <option value="">All</option>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>;
  return <><section className="product-card"><h2>Evaluation filters</h2><div className="product-filters">
    {choices('Model', 'model', ['heuristic','human','random','sweep','frontier','bc','ppo','vla','planner','prompted','openai','gemini','qwen','huggingface'].map((key) => [key, key]))}
    {choices('Dataset', 'dataset', jobs.filter((item) => item.status === 'completed').map((item) => [item.id, item.config.name]))}
    {choices('Preset', 'preset', Object.entries(presets))}{choices('Weather', 'weather', ['haze','rain','clear'].map((key) => [key,key]))}
    {choices('Difficulty', 'difficulty', ['basic','intermediate','advanced'].map((key) => [key,key]))}
    {choices('Experiment', 'experiment', experiments.map((item) => [item.id, `${item.title} · ${item.id.slice(0, 6)}`]))}
    <label>Since<input type="date" value={filters.since} onChange={(event) => set('since', event.target.value)} /></label></div></section>
    {error && <p className="product-error" role="alert">{error}</p>}
    <section className="product-card"><h2>Model leaderboard</h2><table><thead><tr><th>Provider</th><th>Questions</th><th>Accuracy</th><th>95% interval</th><th>Train–test gap</th><th>FPR / FNR</th><th>Calibration error</th></tr></thead>
      <tbody>{results?.visual.slice().sort((a,b) => (b.stats.accuracy ?? -1) - (a.stats.accuracy ?? -1)).map((item) => <tr key={item.id}>
        <td>{item.provider} · {item.id.slice(0, 6)}</td><td>{item.stats.sample_count}</td><td>{percent(item.stats.accuracy)}</td><td>{item.stats.interval?.map(percent).join(' – ') ?? '—'}</td>
        <td>{percent(item.generalization_gap)}</td><td>{percent(item.stats.false_positive_rate)} / {percent(item.stats.false_negative_rate)}</td><td>{percent(item.stats.ece)}</td></tr>)}</tbody></table>
      {results?.visual.map((item) => <details key={item.id}><summary>{item.provider} · category, difficulty, visibility and confusion statistics</summary>
        <p>Binary confusion counts (verified / predicted) {Object.entries(item.stats.confusion).map(([key, value]) => `${key} ${value}`).join(' · ') || 'No binary predictions'}</p>
        <p>Confidence bins {item.stats.calibration.map((bin) => `${percent(bin.confidence)} confidence → ${percent(bin.accuracy)} accuracy (n=${bin.count})`).join(' · ') || 'No scored confidence reports'}</p>
        <table><thead><tr><th>Group</th><th>Value</th><th>Questions</th><th>Accuracy</th><th>95% interval</th></tr></thead><tbody>{item.stats.groups.map((group) =>
          <tr key={`${group.group}-${group.value}`}><td>{group.group}</td><td>{group.value}</td><td>{group.sample_count}</td><td>{percent(group.accuracy)}</td><td>{group.interval?.map(percent).join(' – ')}</td></tr>)}</tbody></table></details>)}
      {!results?.visual.length && <p>No measured visual evaluations match these filters.</p>}
    </section><section className="product-card"><h2>Mission outcomes and coverage</h2>
      {Boolean(results?.completion.length) && <table><thead><tr><th>Controller</th><th>Completed flights</th><th>Completion rate</th><th>95% interval</th></tr></thead><tbody>
        {results?.completion.map((item) => <tr key={item.agent}><td>{item.name}</td><td>{item.successes} / {item.samples}</td><td>{percent(item.successes / item.samples)}</td><td>{item.interval?.map(percent).join(' – ')}</td></tr>)}
      </tbody></table>}
      <div className="product-compare">{results?.flights.map((item) => <article key={`${item.id}-${item.agent}`}><h3>{item.name}</h3>
      <Coverage cells={item.observed} /><p>{item.metrics.outcome} · {percent(item.metrics.coverage)} coverage · {item.metrics.steps} actions</p><p>Reward {number(item.metrics.total_reward)} · Energy {percent(item.metrics.energy)} · {item.metrics.collisions} collisions</p></article>)}</div>
      {!results?.flights.length && <p>Run a benchmark to populate recorded mission metrics.</p>}
    </section><section className="product-card"><h2>Training and world model</h2>{results?.curves.slice(0, 6).map((item) => <div key={item.id}><h3>{item.model} · training steps {item.points.at(-1)?.steps}</h3>
      {item.held_out && <p>Held-out evaluation after training · {item.held_out.episodes} missions · {percent(item.held_out.success_rate)} success · {percent(item.held_out.coverage)} coverage · mean reward {number(item.held_out.mean_episode_reward)}</p>}
      <ResponsiveContainer width="100%" height={180} initialDimension={{ width: 600, height: 180 }}><LineChart data={item.points}><XAxis dataKey="steps" /><YAxis /><Tooltip contentStyle={{ background: '#ffffff' }} />
        <Line dataKey="mean_episode_reward" name="Episode reward" stroke="#1e2124" isAnimationActive={false} /><Line dataKey="train_loss" name="Training loss" stroke="#767676" isAnimationActive={false} />
        <Line dataKey="validation_accuracy" name="Validation accuracy" stroke="#aaaaaa" isAnimationActive={false} /></LineChart></ResponsiveContainer></div>)}
      {results?.learning.map((item) => <p key={item.id}>Latent MSE {item.latent_mse.map(number).join(' / ')} · Persistence {item.persistence_mse.map(number).join(' / ')}</p>)}</section></>;
}
