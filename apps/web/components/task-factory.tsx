'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ArrowDownToLine, Box, Check, CircleAlert, Database, Eye, ScanLine, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState, type PointerEvent } from 'react';
import { api, presets } from '@/lib/world';
import { categoryLabels, estimatedBytes, initialDataset, modalities, type Annotation, type Box as Bounds, type Category,
  type DatasetConfig, type Frame, type Job, type Modality, type Question, type Score, type Truth } from '@/lib/task-factory';
import { useWorkflow, type ScenarioSnapshot } from '@/lib/workflow';
import { StageTitle } from './workspace-shell';
import { Button } from './ui/button';

const jobsPath = '/visual/jobs';
const activeStates = new Set(['queued', 'running', 'cancelling']);
const megabytes = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;
const errorText = (reason: unknown) => reason instanceof Error ? reason.message : 'Request failed';
const legend = [
  ['Terrain', '#7c915a'], ['Water', '#309bbd'], ['Road', '#a59a87'], ['Bridge', '#dab664'], ['Tree', '#3c7a4b'],
  ['Crop', '#aa9d53'], ['House', '#da6f4a'], ['Apartment', '#b17dcb'], ['Hospital', '#ee9b7f'], ['Shelter', '#42d1a7'], ['Barn', '#bf7d4a'],
];

function toggle<T>(values: T[], item: T) { return values.includes(item) ? values.filter((value) => value !== item) : [...values, item]; }

function NumberField({ label, value, change, min, max }: { label: string; value: number; change: (value: number) => void; min: number; max: number }) {
  return <label>{label}<input type="number" min={min} max={max} required value={Number.isNaN(value) ? '' : value} onChange={(event) => change(event.target.valueAsNumber)} /></label>;
}

function FactoryForm({ config, set, submit, busy }: { config: DatasetConfig; set: (value: DatasetConfig) => void; submit: () => void; busy: boolean }) {
  const estimate = estimatedBytes(config);
  const fixed = config.fixed_world_seed != null;
  const update = <K extends keyof DatasetConfig>(key: K, value: DatasetConfig[K]) => set({ ...config, [key]: value });
  return <form className="factory-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
    <h2><SlidersHorizontal size={16} /> Generation settings</h2>
    <div className="factory-form-body">
      {fixed && <div className="snapshot-info"><strong>{presets[config.presets[0]]}</strong>
        <p>Seed {config.fixed_world_seed} · {config.scenario_parameters?.water_level} m water · {config.scenario_elapsed ?? 60} s</p>
        <Button type="button" onClick={() => set(initialDataset)}>Use custom settings</Button></div>}
      <label>Dataset name<input required maxLength={80} value={config.name} onChange={(event) => update('name', event.target.value)} /></label>
      <div className="factory-fields">
        {!fixed && <NumberField label="Environments" value={config.environments} min={1} max={30} change={(value) => update('environments', value)} />}
        <NumberField label="Frames / environment" value={config.observations} min={1} max={16} change={(value) => update('observations', value)} />
        <NumberField label="Questions" value={config.questions} min={1} max={3000} change={(value) => update('questions', value)} />
        <label>Resolution<select value={config.resolution} onChange={(event) => update('resolution', Number(event.target.value))}>
          {[256, 384, 512, 768].map((size) => <option key={size} value={size}>{size} × {size * .75}</option>)}
        </select></label>
      </div>
      {!fixed && <fieldset><legend>Environment presets</legend>{(Object.keys(presets) as DatasetConfig['presets']).map((preset) => <label className="factory-check" key={preset}>
        <input type="checkbox" checked={config.presets.includes(preset)} onChange={() => update('presets', toggle(config.presets, preset))} />{presets[preset]}
      </label>)}</fieldset>}
      <fieldset><legend>Camera viewpoints</legend><div className="factory-pills">{(['orbit', 'satellite', 'drone'] as const).map((view) => <label className="factory-check" key={view}>
        <input type="checkbox" checked={config.viewpoints.includes(view)} onChange={() => update('viewpoints', toggle(config.viewpoints, view))} />{view}
      </label>)}</div></fieldset>
      <details><summary>Task categories <span>{config.categories.length}</span></summary>
        <div className="factory-category-select">{(Object.keys(categoryLabels) as Category[]).map((key) => <label className="factory-check" key={key}>
          <input type="checkbox" checked={config.categories.includes(key)} onChange={() => update('categories', toggle(config.categories, key))} />{categoryLabels[key]}
        </label>)}</div>
      </details>
      <fieldset><legend>Difficulty</legend><div className="factory-pills">{(['basic', 'intermediate', 'advanced'] as const).map((key) => <label className="factory-check" key={key}>
        <input type="checkbox" checked={config.difficulty.includes(key)} onChange={() => update('difficulty', toggle(config.difficulty, key))} />{key}
      </label>)}</div></fieldset>
      {!fixed && <details><summary>Weather, splits, and limits</summary>
        <fieldset><legend>Weather distribution (%)</legend><div className="factory-fields three">{(['clear', 'haze', 'rain'] as const).map((key) => (
          <NumberField key={key} label={key} value={config.weather[key]} min={0} max={100} change={(value) => update('weather', { ...config.weather, [key]: value })} />
        ))}</div></fieldset>
        <fieldset><legend>Split targets (%)</legend><div className="factory-fields three">{(['train', 'validation', 'test'] as const).map((key) => (
          <NumberField key={key} label={key} value={config.splits[key]} min={0} max={100} change={(value) => update('splits', { ...config.splits, [key]: value })} />
        ))}</div><p>Each nonempty split uses its own environment preset families.</p></fieldset>
        <div className="factory-fields">
          <NumberField label="Seed" value={config.seed} min={0} max={4294967295} change={(value) => update('seed', value)} />
          <NumberField label="Storage limit (MB)" value={config.storage_limit_mb} min={16} max={2048} change={(value) => update('storage_limit_mb', value)} />
        </div>
      </details>}
    </div>
    <div className="factory-form-footer"><span>Estimated storage <b>{Number.isFinite(estimate) ? megabytes(estimate) : '—'}</b></span>
      <Button type="submit" variant="default" disabled={busy || estimate > config.storage_limit_mb * 1024 ** 2}><ScanLine size={15} /> Generate dataset</Button>
    </div>
  </form>;
}

function relativeBox(bbox: Bounds, frame: Frame) {
  const { width, height } = frame.camera;
  return { left: `${bbox[0] / width * 100}%`, top: `${bbox[1] / height * 100}%`,
    width: `${(bbox[2] - bbox[0]) / width * 100}%`, height: `${(bbox[3] - bbox[1]) / height * 100}%` };
}

function Preview({ job, frame, modality, annotations, question, challenge, answer, setAnswer }: {
  job: Job | null; frame: Frame | undefined; modality: Modality; annotations: Annotation[]; question: Question | undefined;
  challenge: boolean; answer: string; setAnswer: (value: string) => void;
}) {
  const [start, setStart] = useState<[number, number] | null>(null);
  const [drawn, setDrawn] = useState<Bounds | null>(null);
  if (!job || !frame) return <div className="factory-empty"><ScanLine size={32} /><h3>{job ? job.stage : 'Capture an observation'}</h3>
    <p>{job ? 'Frames appear here as the worker completes them.' : 'Generate a dataset to preview synchronized sensor frames.'}</p></div>;

  const { width, height } = frame.camera;
  const isReference = question?.frame_ids[0] === frame.id;
  const draw = isReference && challenge && question?.format === 'bbox';
  const grid = isReference && question?.context.grid;
  const source = `/api${jobsPath}/${job.id}/frames/${frame.id}/asset/${modality}`;
  function pointer(event: PointerEvent<HTMLDivElement>): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    return [Math.round(Math.max(0, Math.min(width, (event.clientX - rect.left) * width / rect.width))),
      Math.round(Math.max(0, Math.min(height, (event.clientY - rect.top) * height / rect.height)))];
  }
  function drag(event: PointerEvent<HTMLDivElement>) {
    if (!start) return;
    const end = pointer(event);
    const box: Bounds = [Math.min(start[0], end[0]), Math.min(start[1], end[1]), Math.max(start[0], end[0]), Math.max(start[1], end[1])];
    setDrawn(box);
    if (event.type === 'pointerup') { setStart(null); setAnswer(JSON.stringify(box)); }
  }
  function mark(tile: number) {
    let values: number[] = [];
    try { const parsed: unknown = JSON.parse(answer); if (Array.isArray(parsed)) values = parsed.filter((value) => typeof value === 'number'); }
    catch { /* Start a grid mask when no JSON response has been entered. */ }
    setAnswer(JSON.stringify(toggle(values, tile).sort((a, b) => a - b)));
  }
  return <div className="factory-image-wrap"><div className={`factory-image ${draw ? 'is-drawing' : ''}`} style={{ aspectRatio: `${width}/${height}`}}
    onPointerDown={(event) => { if (draw) { event.currentTarget.setPointerCapture(event.pointerId); setStart(pointer(event)); setDrawn(null); } }}
    onPointerMove={drag} onPointerUp={drag} onPointerCancel={() => setStart(null)}>
    <Image src={source} width={width} height={height} alt={`${modalities[modality]} observation ${frame.id}`} unoptimized draggable={false} />
    {annotations.filter((obj) => obj.pixels > 16 && obj.kind !== 'terrain' && obj.kind !== 'water').map((obj) => <div className="factory-box" key={obj.instance_id}
      title={`${obj.object_id} · ${obj.kind}`} style={relativeBox(obj.bbox, frame)} />)}
    {isReference && question?.context.regions?.map(({ label, box }) => <div className="factory-box cue" key={label} style={relativeBox(box, frame)}><b>{label}</b></div>)}
    {grid && <div className="factory-grid">{Array.from({ length: grid ** 2 }, (_, i) => <button key={i} type="button" disabled={!challenge}
      aria-label={`Toggle tile ${i + 1}`} onClick={() => mark(i + 1)}>{i + 1}</button>)}</div>}
    {drawn && draw && <div className="factory-box cue" style={relativeBox(drawn, frame)} />}
    <div className="factory-frame-tag">{frame.camera.view} · {frame.camera.elapsed} s</div>
  </div>{modality === 'semantic' && <div className="factory-legend">{legend.map(([label, color]) => <span key={label}><i style={{ background: color }} />{label}</span>)}</div>}
  {modality === 'depth' && <div className="factory-legend">Linear camera-axis depth · brighter pixels are closer · black is invalid</div>}
  </div>;
}

function captureConfig(snapshot: ScenarioSnapshot): DatasetConfig {
  const { parameters, preset, seed } = snapshot.config;
  const weather = parameters.rain > .35 ? 'rain' : parameters.fog > .3 ? 'haze' : 'clear';
  return { ...initialDataset, name: presets[preset] + ' · ' + seed, environments: 1, presets: [preset], seed,
    fixed_world_seed: seed, scenario_parameters: parameters, scenario_elapsed: snapshot.elapsed,
    weather: { clear: 0, rain: 0, haze: 0, [weather]: 100 } };
}

export default function TaskFactory({ showHistory, initialId, fromWorld }: { showHistory: boolean; initialId?: string; fromWorld: boolean }) {
  const workspace = useWorkflow();
  const [config, setConfig] = useState(() => fromWorld && workspace.scenario ? captureConfig(workspace.scenario) : initialDataset);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selected, setSelected] = useState<string | null>(initialId ?? (fromWorld ? '' : null));
  const [frames, setFrames] = useState<Frame[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [modality, setModality] = useState<Modality>('rgb');
  const [overlay, setOverlay] = useState(false);
  const [frameId, setFrameId] = useState('');
  const [questionId, setQuestionId] = useState('');
  const [truth, setTruth] = useState<Truth | null>(null);
  const [history, setHistory] = useState(showHistory);
  const [challenge, setChallenge] = useState(false);
  const [answer, setAnswer] = useState('');
  const [confidence, setConfidence] = useState('');
  const [scores, setScores] = useState<Record<string, Score>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const job = jobs.find((item) => item.id === selected) ?? null;
  const status = job?.status;
  const done = status === 'completed';
  const question = questions.find((item) => item.id === questionId) ?? questions[0];
  const frame = frames.find((item) => item.id === frameId) ?? frames.find((item) => item.id === question?.frame_ids[0]) ?? frames.at(-1);
  const result = question ? scores[question.id] : undefined;

  useEffect(() => {
    let live = true;
    let pendingId = initialId;
    const update = () => void api<Job[]>(jobsPath).then((items) => {
      if (!live) return;
      setJobs(items);
      setSelected((value) => value ?? items[0]?.id ?? null);
      if (pendingId) {
        const saved = items.find((item) => item.id === pendingId);
        if (saved) setConfig(saved.config);
        else setError('This dataset is no longer available. Open generation history to choose another.');
        pendingId = undefined;
      }
    }).catch((reason) => { if (live) setError(errorText(reason)); });
    update();
    const timer = setInterval(update, 1400);
    return () => { live = false; clearInterval(timer); };
  }, [initialId]);

  useEffect(() => {
    if (!selected || !status) return;
    let live = true;
    const update = () => void api<Frame[]>(`${jobsPath}/${selected}/frames`).then((items) => {
      if (live) setFrames(items);
    }).catch((reason) => { if (live) setError(errorText(reason)); });
    update();
    const timer = activeStates.has(status) ? setInterval(update, 1400) : undefined;
    if (status === 'completed') void api<Question[]>(`${jobsPath}/${selected}/questions`).then((items) => {
      if (live) setQuestions(items);
    }).catch((reason) => { if (live) setError(errorText(reason)); });
    return () => { live = false; clearInterval(timer); };
  }, [selected, status]);

  useEffect(() => {
    if (challenge || !overlay || !frame || !selected) return;
    let live = true;
    void api<{ objects: Annotation[] }>(`${jobsPath}/${selected}/frames/${frame.id}/annotations`).then((payload) => {
      if (live) setAnnotations(payload.objects);
    }).catch((reason) => { if (live) setError(errorText(reason)); });
    return () => { live = false; };
  }, [selected, frame, overlay, challenge]);

  function select(item: Job) {
    setSelected(item.id); setConfig(item.config); setFrames([]); setQuestions([]); setFrameId(''); setQuestionId(''); setAnnotations([]);
    setScores({}); setAnswer(''); setTruth(null); setOverlay(false); setChallenge(false); setModality('rgb'); setHistory(false);
  }

  async function request<T>(url: string, method: string, body?: unknown): Promise<T | undefined> {
    setBusy(true); setError('');
    try { return await api<T>(url, method, body); }
    catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }

  async function create() {
    const created = await request<Job>(jobsPath, 'POST', config);
    if (created) { setJobs((items) => [created, ...items.filter((item) => item.id !== created.id)]); select(created); }
  }

  async function control(action: 'cancel' | 'resume') {
    if (!job) return;
    const updated = await request<Job>(`${jobsPath}/${job.id}/${action}`, 'POST');
    if (updated) setJobs((items) => items.map((item) => item.id === updated.id ? updated : item));
  }

  function chooseQuestion(key: string) {
    setQuestionId(key); setFrameId(''); setAnnotations([]); setTruth(null); setAnswer(''); setConfidence('');
  }

  async function reveal() {
    if (!job || !question) return;
    const result = await request<Truth>(`${jobsPath}/${job.id}/questions/${question.id}/answer`, 'GET');
    if (result) setTruth(result);
  }

  async function submit() {
    if (!job || !question) return;
    const outcome = await request<Score>(`${jobsPath}/${job.id}/questions/${question.id}/score`, 'POST',
      { answer, confidence: confidence === '' ? null : Number(confidence) / 100 });
    if (outcome) setScores((previous) => ({ ...previous, [question.id]: outcome }));
  }

  const progress = job ? Math.round(100 * job.completed_frames / job.total_frames) : 0;
  const scored = Object.values(scores).filter((item) => item.status === 'scored');
  const correct = scored.filter((item) => item.correct).length;
  const bytes = job?.estimated_bytes ?? 0;

  return <div className="factory-app">
    <main className="factory-main">
      <StageTitle stage={1} description="Capture sensor views and verify questions against the simulated scene.">
        <div className="factory-tabs" aria-label="Factory view"><Button variant={history ? 'ghost' : 'outline'} aria-pressed={!history} onClick={() => setHistory(false)}><ScanLine size={15} /> Factory</Button>
          <Button variant={history ? 'outline' : 'ghost'} aria-pressed={history} onClick={() => setHistory(true)}><Database size={15} /> Generation history</Button></div>
        {done && job && <Button variant="default" asChild><Link href="/agent-training" onClick={() => workspace.attachDataset(job)}>Continue to training →</Link></Button>}
      </StageTitle>
      {error && <div className="factory-error" role="alert"><CircleAlert size={16} />{error}<Button variant="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={15} /></Button></div>}
      {history ? <section className="factory-history"><h2>Datasets</h2>{!jobs.length && <p>No datasets have been generated.</p>}
        {jobs.map((item) => <article key={item.id}><div><b>{item.config.name}</b><small>{new Date(item.created_at).toLocaleString()} · {item.completed_frames}/{item.total_frames} observations · {item.status}</small></div>
          <Button onClick={() => select(item)}>Open dataset</Button>{item.status === 'completed' && <Button asChild><a href={`/api${jobsPath}/${item.id}/export/zip`}><ArrowDownToLine size={14} /> ZIP</a></Button>}</article>)}
      </section> : <div className="factory-workbench">
        <FactoryForm config={config} set={setConfig} submit={create} busy={busy} />
        <section className="factory-observation">
          <div className="factory-heading"><h2><Eye size={16} /> Observation preview</h2>{job && <span className="factory-job-status" data-state={status}>{status}</span>}</div>
          {job && <div className="factory-progress"><div><b>{job.config.name}</b><span>{job.completed_frames} / {job.total_frames} frames · {job.stage}</span></div>
            <progress max={100} value={progress} aria-label="Generation progress" />
            <div><small>{megabytes(bytes)} estimated</small><div>
              {(status === 'running' || status === 'queued') && <Button disabled={busy} onClick={() => control('cancel')}>Cancel job</Button>}
              {(status === 'cancelled' || status === 'failed') && <Button disabled={busy} onClick={() => control('resume')}>Resume job</Button>}
            </div></div>{job.error && <p role="alert">{job.error}</p>}
          </div>}
          <div className="factory-toolbar"><div className="factory-tabs">{(Object.keys(modalities) as Modality[]).map((key) => (
            <Button variant="ghost" disabled={challenge && key !== 'rgb'} aria-pressed={modality === key} key={key} onClick={() => setModality(key)}>{modalities[key]}</Button>
          ))}</div><Button variant="icon" title="Show object annotations" aria-label="Show object annotations" aria-pressed={overlay} disabled={challenge || !frame}
            onClick={() => { setAnnotations([]); setOverlay(!overlay); }}><Box size={16} /></Button></div>
          <Preview key={`${frame?.id ?? 'pending'}-${question?.id ?? ''}`} job={job} frame={frame} modality={modality}
            annotations={overlay && !challenge ? annotations : []} question={question} challenge={challenge} answer={answer} setAnswer={setAnswer} />
          {frame && <div className="factory-frame-picker"><label>Frame<select aria-label="Observation frame" value={frame.id} disabled={challenge}
            onChange={(event) => { setAnnotations([]); setFrameId(event.target.value); }}>
            {frames.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.camera.view} · {item.split}</option>)}
          </select></label><div className="factory-tabs">{question && question.frame_ids.length > 1 && question.frame_ids.map((key, index) => <Button key={key} variant="ghost"
            aria-pressed={frame.id === key} onClick={() => { setAnnotations([]); setFrameId(key); }}>{`Frame ${String.fromCharCode(65 + index)}`}</Button>)}
            {job && !challenge && <><Button asChild variant="ghost"><a download={`${frame.id}.png`} href={`/api${jobsPath}/${job.id}/frames/${frame.id}/asset/rgb`}>RGB PNG</a></Button>
              <Button asChild variant="ghost"><a download={`${frame.id}.npy`} href={`/api${jobsPath}/${job.id}/frames/${frame.id}/asset/depth-npy`}>Depth NPY</a></Button></>}
          </div></div>}
          {done && job?.statistics && <div className="factory-summary"><div className="factory-summary-head"><h3>Dataset statistics</h3><span>{job.statistics.environments} environments · {job.statistics.frames} frames · {job.statistics.questions} questions · {megabytes(job.statistics.archive_bytes)} ZIP</span></div>
            <div className="factory-export">
              <Button asChild><Link href={`/research?dataset=${job.id}`} onClick={() => workspace.attachDataset(job)}>Evaluate dataset →</Link></Button>{[['zip', 'Dataset ZIP'], ['jsonl', 'Questions JSONL'], ['coco', 'COCO'], ['parquet', 'Parquet']].map(([key, label]) => (
              <Button asChild key={key}><a href={`/api${jobsPath}/${job.id}/export/${key}`}><ArrowDownToLine size={13} />{label}</a></Button>))}</div>
            <details><summary>Category and split distribution</summary>
              <div className="factory-distribution">{Object.entries(job.statistics.categories).map(([key, count]) => <div key={key}><span>{categoryLabels[key as Category]}</span>
                <progress aria-label={categoryLabels[key as Category]} max={job.statistics!.questions} value={count} /><b>{count}</b></div>)}</div>
              <p>{Object.entries(job.statistics.splits).map(([key, value]) => `${key}: ${value.frames} frames / ${value.questions} questions`).join(' · ')}</p>
            </details>
          </div>}
        </section>
        <section className="factory-questions"><div className="factory-heading"><h2><ScanLine size={16} /> Verified questions</h2></div><div className="factory-question-body">
          {!question ? <p>Questions become available after the selected dataset is verified.</p> : <>
            <label>Question<select aria-label="Generated question" value={question.id} onChange={(event) => chooseQuestion(event.target.value)}>{questions.map((item, index) => (
              <option key={item.id} value={item.id}>{index + 1}. {categoryLabels[item.category]} · {item.difficulty}</option>))}</select></label>
            <div className="factory-question-meta"><span>{categoryLabels[question.category]}</span><span>{question.difficulty}</span></div>
            <h3>{question.question}</h3><p>{question.accepted_format}</p>
            {question.context.labels && <p>Choices: {question.context.labels.join(', ')}</p>}
            {question.context.roads && <table className="factory-roads"><thead><tr><th>Segment</th><th>Junctions</th><th>Status</th></tr></thead><tbody>{question.context.roads.map((road) => (
              <tr key={road.id}><td>{road.id}</td><td>{road.nodes.join(' ↔ ')}</td><td>{road.closed ? 'Closed' : 'Open'}</td></tr>))}</tbody></table>}
            {challenge ? <form className="factory-answer" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
              <label>Your answer<textarea aria-label="Your answer" value={answer} onChange={(event) => setAnswer(event.target.value)} /></label>
              <label>Confidence (%)<input type="number" aria-label="Confidence" min={0} max={100} value={confidence} placeholder="Optional" onChange={(event) => setConfidence(event.target.value)} /></label>
              <Button type="submit" variant="default" disabled={busy || !answer.trim() || Boolean(result?.correct) || Boolean(truth)}>Check answer</Button>
              {result && <div className="factory-feedback" role="status">{result.correct ? <Check size={15} /> : <CircleAlert size={15} />}
                {result.status === 'malformed' ? 'Answer format not recognized' : result.correct ? 'Correct' : 'Incorrect'}</div>}
              <div className="factory-tabs"><p>Human score {correct} / {scored.length}</p>
                <Button variant="ghost" type="button" onClick={() => setChallenge(false)}>Exit challenge</Button></div>
            </form> : <Button variant="default" onClick={() => { setChallenge(true); setTruth(null); setOverlay(false); setModality('rgb'); setFrameId(''); }}>Start human challenge</Button>}
            <div className="factory-reveal"><Button disabled={busy || Boolean(truth)} onClick={reveal}><Eye size={14} /> Reveal ground truth</Button>
              {truth && <output><strong>{Array.isArray(truth.answer) ? JSON.stringify(truth.answer) : String(truth.answer)}</strong></output>}
            </div>
            {job && <Button asChild><Link onClick={() => workspace.attachDataset(job)} href={`/research?dataset=${job.id}&question=${question.id}`}>Evaluate this question</Link></Button>}
          </>}
        </div></section>
      </div>}
    </main>
  </div>;
}
