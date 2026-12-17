'use client';

import { ChartNoAxesCombined } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { StageTitle } from './workspace-shell';
import { useWorkflow, missionFromScenario } from '@/lib/workflow';
import { useEffect, useState } from 'react';
import { actionControls, type Episode, type Frame, type Run as TrainingRun } from '@/lib/agents';
import type { Job, Question } from '@/lib/task-factory';
import { api, presets } from '@/lib/world';
import { Button } from './ui/button';

type Panel = 'evaluation' | 'training' | 'mission' | 'branch' | 'curriculum' | 'cooperation';
type Cell = { x: number; z: number; uncertainty: number; assessed: boolean };
type View = { rgb: string; depth: string };
type Assessment = { id: string; question: string; split: string; prediction: string | null; correct: boolean; failure: string | null; latency_ms: number };
type Candidate = { action: string; score: number; information: number; reward: number; energy_percent: number; embedding: number[]; verified_reward?: number; error_mse?: number };
type Branch = { trajectory: { action_name: string; reward: number }[]; observation: View; metrics: { total_reward: number; coverage: number } };
type Result = {
  provider?: string; kind?: string; requests?: number; items?: Assessment[]; summary?: { predictions: number; accuracy: number; missing: number; malformed: number };
  train_episodes?: number; heldout_episodes?: number; latent_mse?: (number | null)[]; persistence_mse?: (number | null)[];
  information_mae?: number; reward_mae?: number; vla_accuracy?: number; validation_actions?: number;
  mode?: string; episode?: string; metrics?: Record<string, number | string | boolean>; memory?: { cells: Cell[]; sites: { position: number[] }[] };
  trace?: { step: number; action: string; candidates: Candidate[]; actual: Record<string, number>; decision?: object; intervention?: string }[];
  actual?: Branch; alternative?: Branch; predictions?: Candidate[]; coverage_difference?: number; reward_difference?: number;
  history?: { step: number; shared: number; observed: number; overlap: number; sent: number }[];
  drones?: { id: number; region: string; observed: number; status: string }[]; shared?: number[][];
};
type Run = { id: string; kind: Panel; status: string; created_at: string; progress?: number; total?: number; epoch?: number; train_loss?: number; error?: string; result?: Result };
type Provider = { label: string; available: boolean; external: boolean; reason?: string };
type Setup = { providers: Record<string, Provider>; learning: boolean; checkpoint: boolean };
type Entry = { difficulty: number; pool: string; seed: number; failure: string; dataset: string; observed_accuracy: number; evidence: number };

const modes: Record<Panel, string> = { evaluation: 'Visual evaluation', training: 'World model & VLA', mission: 'Agent & planning',
  branch: 'Counterfactual replay', curriculum: 'Curriculum', cooperation: 'Multi-agent' };
const endpoint = '/research';
const pct = (x?: number) => x === undefined ? '—' : `${(x * 100).toFixed(1)}%`;
const fmt = (x?: number | null) => x === undefined || x === null ? '—' : x.toFixed(3);
const explain = (error: unknown) => error instanceof Error ? error.message : String(error);
type Pools = { history: Entry[]; frozen_seeds: number[] };

function Measure({ values }: { values: [string, string | number][] }) {
  return <dl className="research-metrics">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function Capture({ view, title }: { view?: View; title: string }) {
  return <figure className="research-capture"><figcaption>{title}</figcaption>{view && <Image unoptimized width={64} height={48} alt={title}
    src={`data:image/png;base64,${view.rgb}`} />}</figure>;
}

const mapColors = { Assessed: '#fff', Observed: '#aaa', Uncertain: '#767676', Unexplored: 'var(--ink)' };

function Map({ cells, sites = [] }: { cells: Cell[]; sites?: { position: number[] }[] }) {
  return <figure className="research-map"><figcaption>Agent-observed map</figcaption>
    <div className="research-map-grid" role="img" aria-label={`${cells.length} observed cells and ${sites.length} estimated sites`}>
      {cells.map((cell) => <i key={`${cell.x},${cell.z}`} style={{ left: `${(cell.x + 14) / 28 * 100}%`, top: `${(cell.z + 11) / 22 * 100}%`,
        background: cell.assessed ? mapColors.Assessed : cell.uncertainty > .28 ? mapColors.Uncertain : mapColors.Observed }} />)}
      {sites.map(({ position }, i) => <b key={i} style={{ left: `${(position[0] / 24 + 14) / 28 * 100}%`, top: `${(position[2] / 24 + 11) / 22 * 100}%` }} />)}
    </div><small className="research-legend">{Object.entries(mapColors).map(([label, background]) =>
      <span key={label}><i aria-hidden="true" style={{ background }} />{label}</span>)}</small></figure>;
}

function MissionView({ result }: { result: Result }) {
  const [step, setStep] = useState(0);
  const [views, setViews] = useState<[Frame, Frame] | null>(null);
  const item = result.trace?.[step];
  useEffect(() => {
    if (!result.episode) return;
    let live = true;
    const url = `/agents/episodes/${result.episode}/frames`;
    void Promise.all([api<Frame>(`${url}/${step}`), api<Frame>(`${url}/${step + 1}`)]).then(([a, b]) => { if (live) setViews([a, b]); }).catch(() => { if (live) setViews(null); });
    return () => { live = false; };
  }, [result.episode, step]);
  return <><Measure values={[[ 'Controller', result.mode ?? '—'], ['Outcome', String(result.metrics?.outcome)], ['Coverage', pct(Number(result.metrics?.coverage))],
    ['Reward', fmt(Number(result.metrics?.total_reward))]]} />
    <label>Mission step <input type="range" min={0} max={(result.trace?.length ?? 1) - 1} value={step} onChange={(event) => setStep(event.target.valueAsNumber)} /> {step + 1}</label>
    <div className="research-views"><Capture view={views?.[0].images} title="Current observation" /><Capture view={views?.[1].images} title="Actual next observation" />
      {result.memory && <Map cells={result.memory.cells} sites={result.memory.sites} />}</div>
    {item && <><p>Executed <strong>{item.action}</strong>{item.intervention && ` · ${item.intervention}`}</p>
      <Measure values={[['Verified reward', fmt(item.actual.reward)], ['Verified information reward', fmt(item.actual.information)],
        ['Energy used (%)', fmt(item.actual.energy_percent)], ['Prediction error (MSE)', fmt(item.actual.latent_mse)]]} />
      {item.candidates.length > 0 && <><h3>Ranked actions</h3><table><thead><tr><th>Action</th><th>Rank score</th><th>Information</th><th>Reward</th><th>Energy (%)</th></tr></thead>
        <tbody>{item.candidates.map((row) => <tr key={row.action}><td>{row.action}</td><td>{fmt(row.score)}</td><td>{fmt(row.information)}</td><td>{fmt(row.reward)}</td><td>{fmt(row.energy_percent)}</td></tr>)}</tbody></table>
        <details><summary>Selected action’s predicted latent embedding</summary><code>{item.candidates[0].embedding.map((v) => fmt(v)).join(', ')}</code></details></>}
      {item.decision && <details><summary>Structured decision and evidence</summary><code>{JSON.stringify(item.decision)}</code></details>}</>}
  </>;
}

function Output({ result }: { result: Result }) {
  if (result.trace) return <MissionView result={result} />;
  if (result.summary) return <><Measure values={[[ 'Provider', `${result.provider} · ${result.kind}`], ['Accuracy', pct(result.summary.accuracy)],
    ['Questions', result.summary.predictions], ['Provider calls', result.requests ?? 0]]} />
    <table><thead><tr><th>Question / split</th><th>Prediction</th><th>Verification</th><th>Latency</th></tr></thead><tbody>
      {result.items?.map((row) => <tr key={row.id}><td>{row.question}<small>{row.split}</small></td><td>{row.prediction || 'Abstained'}</td>
        <td className={row.correct ? 'aqua' : 'amber'}>{row.correct ? 'Correct' : row.failure}</td><td>{row.latency_ms} ms</td></tr>)}</tbody></table></>;
  if (result.latent_mse) return <><Measure values={[[ 'Training episodes', result.train_episodes ?? 0], ['Held-out episodes', result.heldout_episodes ?? 0],
    ['VLA accuracy', pct(result.vla_accuracy)], ['Held-out actions', result.validation_actions ?? 0], ['Information MAE', fmt(result.information_mae)], ['Reward MAE', fmt(result.reward_mae)]]} />
    <h3>Latent forecast error by horizon</h3><table><thead><tr><th>Steps ahead</th><th>Learned MSE</th><th>Persistence baseline MSE</th></tr></thead>
      <tbody>{result.latent_mse.map((n, i) => <tr key={i}><td>{i + 1}</td><td>{n?.toFixed(5) ?? '—'}</td><td>{result.persistence_mse?.[i]?.toFixed(5) ?? '—'}</td></tr>)}</tbody></table></>;
  if (result.actual && result.alternative) return <><Measure values={[[ 'Coverage difference', pct(result.coverage_difference)], ['Reward difference', fmt(result.reward_difference)]]} />
    <div className="research-views">{[result.actual, result.alternative].map((branch, i) => <section key={i}><Capture view={branch.observation} title={i ? 'Verified alternative' : 'Recorded replay'} />
      <ul>{branch.trajectory.map((row, t) => <li key={t}>{row.action_name} · {fmt(row.reward)}</li>)}</ul></section>)}</div>
    {!!result.predictions?.length && <><h3>Learned alternative forecast</h3><ul>{result.predictions.map((row, i) => <li key={i}>{row.action} · predicted reward {fmt(row.reward)} · verified {fmt(row.verified_reward)} · latent MSE {fmt(row.error_mse)}</li>)}</ul></>}</>;
  if (result.drones) { const point = result.history?.at(-1); return <><Measure values={[[ 'Cooperative coverage cells', point?.observed ?? 0], ['Overlap observations', point?.overlap ?? 0],
    ['Shared cells', point?.shared ?? 0], ['Messages sent', point?.sent ?? 0]]} />
    <div className="research-views"><Map cells={(result.shared ?? []).map(([x, z]) => ({ x, z, uncertainty: .2, assessed: false }))} /></div>
    <table><thead><tr><th>Drone</th><th>Assigned region</th><th>Cells observed</th><th>State</th></tr></thead><tbody>{result.drones.map((row) =>
      <tr key={row.id}><td>{row.id}</td><td>{row.region}</td><td>{row.observed}</td><td>{row.status}</td></tr>)}</tbody></table></>; }
  return null;
}

export default function ResearchLab({ initialDataset, initialQuestion, initialRun, initialEpisode }: {
  initialDataset: string; initialQuestion: string; initialRun?: string; initialEpisode?: string;
}) {
  const workspace = useWorkflow();
  const scenario = workspace.scenario;
  const [panel, setPanel] = useState<Panel>(initialEpisode ? 'branch' : 'evaluation');
  const [setup, setSetup] = useState<Setup>();
  const [datasets, setDatasets] = useState<Job[]>([]);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [training, setTraining] = useState<TrainingRun[]>([]);
  const [history, setHistory] = useState<Run[]>([]);
  const [curriculum, setCurriculum] = useState<Pools>({ history: [], frozen_seeds: [] });
  const [dataset, setDataset] = useState(initialDataset || workspace.dataset?.id || '');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [question, setQuestion] = useState(initialQuestion);
  const [provider, setProvider] = useState('heuristic');
  const [consent, setConsent] = useState(false);
  const [budget, setBudget] = useState(64);
  const [tokens, setTokens] = useState(512);
  const [mode, setMode] = useState('heuristic');
  const [run, setRun] = useState<Run>();
  const [seed, setSeed] = useState(scenario?.config.seed ?? 240517);
  const [steps, setSteps] = useState(12);
  const [horizon, setHorizon] = useState(2);
  const [epochs, setEpochs] = useState(4);
  const [episode, setEpisode] = useState('');
  const [frame, setFrame] = useState(0);
  const [actions, setActions] = useState([0]);
  const [policy, setPolicy] = useState('');
  const [evaluation, setEvaluation] = useState('');
  const [difficulty, setDifficulty] = useState(5);
  const [pool, setPool] = useState('train');
  const [preset, setPreset] = useState<string>(scenario?.config.preset ?? 'village');
  const [drones, setDrones] = useState(3);
  const [messages, setMessages] = useState(30);
  const [dropout, setDropout] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = run?.status === 'running';
  const runId = run?.id;

  useEffect(() => {
    let live = true;
    void Promise.all([api<Setup>(`${endpoint}/providers`), api<Job[]>('/visual/jobs'), api<Episode[]>('/agents/episodes'),
      api<TrainingRun[]>('/agents/runs'), api<Run[]>(`${endpoint}/runs`), api<Pools>(`${endpoint}/curriculum`)]).then(([settings, jobs, records, policies, runs, pools]) => {
      if (!live) return;
      const completed = jobs.filter((job) => job.status === 'completed');
      setSetup(settings); setDatasets(completed); setDataset((old) => completed.some((item) => item.id === old) ? old : completed[0]?.id ?? '');
      setEpisodes(records);
      const preferred = initialEpisode ?? useWorkflow.getState().recording?.id;
      setEpisode(records.find((item) => item.id === preferred)?.id ?? records[0]?.id ?? '');
      if (initialRun && runs.some((item) => item.id === initialRun && item.kind in modes)) {
        void api<Run>(`${endpoint}/runs/${initialRun}`).then((item) => {
          if (live) { setRun(item); setPanel(item.kind); }
        }).catch((reason) => { if (live) setError(explain(reason)); });
      }
      setTraining(policies.filter((item) => item.checkpoint));
      const checkpointId = useWorkflow.getState().checkpoint?.id;
      setPolicy(policies.find((item) => item.checkpoint && item.id === checkpointId)?.id ?? policies.find((item) => item.checkpoint)?.id ?? ''); setHistory(runs.filter((item) => item.kind in modes)); setCurriculum(pools);
    }).catch((reason) => { if (live) setError(explain(reason)); });
    return () => { live = false; };
  }, [initialRun, initialEpisode]);

  useEffect(() => {
    if (!dataset) return;
    let live = true;
    void api<Question[]>(`/visual/jobs/${dataset}/questions`).then((rows) => { if (live) setQuestions(rows); }).catch((reason) => { if (live) setError(explain(reason)); });
    return () => { live = false; };
  }, [dataset]);

  useEffect(() => {
    if (!running || !runId) return;
    let live = true;
    const timer = setInterval(() => {
      void api<Run>(`${endpoint}/runs/${runId}`).then((item) => {
        if (!live) return;
        setRun(item);
        if (item.status !== 'running') {
          setHistory((rows) => [item, ...rows.filter((row) => row.id !== item.id)]);
          if (item.kind === 'evaluation' && item.status === 'completed') {
            useWorkflow.getState().attachEvaluation({ id: item.id, label: 'Evaluation ' + item.id.slice(0, 6) });
          }
          if (item.kind === 'training' && item.status === 'completed') setSetup((settings) => settings && { ...settings, checkpoint: true });
        }
      }).catch((reason) => { if (live) setError(explain(reason)); });
    }, 900);
    return () => { live = false; clearInterval(timer); };
  }, [runId, running]);

  async function submit() {
    setError(''); setBusy(true);
    const model = { provider, external_opt_in: consent, max_requests: budget, max_tokens: tokens };
    const mission = { ...missionFromScenario(scenario), seed, preset, max_steps: steps };
    const data = { evaluation: { ...model, dataset, question: question || null }, training: { epochs },
      mission: { ...model, mission, mode, horizon, policy: policy || null }, branch: { episode, frame, actions },
      cooperation: { mission, drones, messages, dropout }, curriculum: { evaluation, difficulty, pool, preset } };
    try {
      if (panel === 'curriculum') {
        const entry = await api<Entry>(`${endpoint}/curriculum`, 'POST', data.curriculum);
        setCurriculum((current) => ({ ...current, history: [...current.history, entry] }));
      } else {
        const submitted = await api<Run>(`${endpoint}/${panel}`, 'POST', data[panel]);
        if (panel === 'evaluation') {
          const selected = datasets.find((job) => job.id === dataset);
          if (selected) workspace.attachDataset(selected);
          if (submitted.status === 'completed') workspace.attachEvaluation({ id: submitted.id, label: 'Evaluation ' + submitted.id.slice(0, 6) });
        }
        setRun(submitted);
      }
    } catch (reason) { setError(explain(reason)); }
    finally { setBusy(false); }
  }

  const options = setup?.providers ?? {};
  const withProvider = panel === 'evaluation' || panel === 'mission' && mode === 'prompted';
  const names = Object.entries(presets);
  const selectedEpisode = episodes.find((entry) => entry.id === episode);
  const numeric = (title: string, value: number, change: (value: number) => void, min: number, max: number) =>
    <label key={title}>{title}<input min={min} max={max} required type="number" value={Number.isNaN(value) ? '' : value} onChange={(event) => change(event.target.valueAsNumber)} /></label>;
  return <div className="research-app">
    <main className="research-main"><StageTitle stage={3} description="Evaluate visual answers, compare decisions, and build a targeted curriculum.">
      {workspace.evaluation && <Button asChild><Link href="/lab?panel=failures">Inspect failures</Link></Button>}
      <Button variant="default" asChild><Link href="/lab">Continue to benchmark →</Link></Button>
    </StageTitle>
      <nav aria-label="Research experiments">{(Object.keys(modes) as Panel[]).map((key) =>
        <Button key={key} aria-pressed={panel === key} onClick={() => { setPanel(key); setError(''); }}>{modes[key]}</Button>)}</nav>
      {error && <p className="research-error" role="alert">{error}</p>}
      <div className="research-layout"><section className="research-card"><h2>{modes[panel]}</h2>
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          {panel === 'evaluation' && <><label>Dataset<select required value={dataset} onChange={(event) => { setDataset(event.target.value); setQuestion(''); }}>
            <option value="">Choose a dataset</option>{datasets.map((item) => <option key={item.id} value={item.id}>{item.config.name}</option>)}</select></label>
            {!datasets.length && <Link href="/visual-task-factory">Create a dataset →</Link>}
            <label>Question<select value={question} onChange={(event) => setQuestion(event.target.value)}><option value="">All questions</option>
              {questions.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.question}</option>)}</select></label></>}
          {panel === 'training' && <><p>Train a predictive world model and an instruction-conditioned policy from recorded trajectories.</p>{numeric('Epochs', epochs, setEpochs, 1, 20)}
            <small>{setup?.checkpoint ? 'A trained checkpoint is available.' : 'Training needs demonstrations from at least three world seeds.'}</small></>}
          {panel === 'mission' && <><label>Controller<select value={mode} onChange={(event) => {
            setMode(event.target.value); if (event.target.value === 'prompted' && provider === 'heuristic') setProvider('openai');
          }}><option value="heuristic">Frontier baseline</option><option value="prompted">Prompted vision-language agent</option><option value="vla">Trained VLA-lite</option>
            <option value="learned">Step 3 checkpoint</option><option value="planner">Learned world-model planner</option></select></label>
            {mode === 'planner' && numeric('Planning horizon', horizon, setHorizon, 1, 3)}
            {mode === 'learned' && <label>Checkpoint<select value={policy} onChange={(event) => setPolicy(event.target.value)}>{training.map((item) =>
              <option value={item.id} key={item.id}>{item.config.algorithm} · {item.id.slice(0, 6)}</option>)}</select></label>}</>}
          {withProvider && <><label>Provider<select value={provider} onChange={(event) => { setProvider(event.target.value); setConsent(false); }}>
            {Object.entries(options).filter(([key]) => panel !== 'mission' || key !== 'heuristic').map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></label>
            {options[provider]?.reason && <small>{options[provider].reason}</small>}
            {options[provider]?.external && <label className="research-check"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> Send simulated frames to this provider</label>}
            {numeric('Request budget', budget, setBudget, 1, 3000)}{numeric('Output tokens per request', tokens, setTokens, 64, 2048)}</>}
          {panel === 'branch' && <><label>Recording<select required value={episode} onChange={(event) => { setEpisode(event.target.value); setFrame(0); }}>
            <option value="">Choose a recording</option>{episodes.map((item) => <option key={item.id} value={item.id}>{item.source} · {item.policy ?? item.id.slice(0, 6)} · {item.steps} actions</option>)}</select></label>
            {numeric('Branch at frame', frame, setFrame, 0, Math.max(0, (selectedEpisode?.steps ?? 1) - 1))}
            {actions.map((action, index) => <label key={index}>Alternative action {index + 1}<select value={action} onChange={(event) => setActions((values) => values.map((v, i) => i === index ? Number(event.target.value) : v))}>
              {actionControls.map((item) => <option key={item.action} value={item.action}>{item.title}</option>)}</select></label>)}
            <div><Button type="button" disabled={actions.length >= 6} onClick={() => setActions([...actions, 8])}>Add action</Button>{actions.length > 1 && <Button type="button" onClick={() => setActions(actions.slice(0, -1))}>Remove last</Button>}</div></>}
          {panel === 'curriculum' && <><label>Measured evaluation<select required value={evaluation} onChange={(event) => setEvaluation(event.target.value)}><option value="">Select an evaluation</option>
            {history.filter((item) => item.kind === 'evaluation' && item.status === 'completed').map((item) => <option key={item.id} value={item.id}>{item.id.slice(0, 8)} · {new Date(item.created_at).toLocaleString()}</option>)}</select></label>
            <label>Scenario pool<select value={pool} onChange={(event) => setPool(event.target.value)}><option value="train">Training</option><option value="adaptive_validation">Adaptive validation</option></select></label>
            {numeric('Difficulty', difficulty, setDifficulty, 1, 10)}</>}
          {(['mission', 'cooperation', 'curriculum'] as Panel[]).includes(panel) && <label>Preset<select value={preset} onChange={(event) => setPreset(event.target.value)}>
            {names.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>}
          {(panel === 'mission' || panel === 'cooperation') && <>{numeric('World seed', seed, setSeed, 0, 4294967295)}{numeric('Action budget', steps, setSteps, 8, panel === 'mission' ? 64 : 48)}</>}
          {panel === 'cooperation' && <>{numeric('Drones', drones, setDrones, 2, 4)}{numeric('Shared cell messages', messages, setMessages, 0, 300)}
            <label className="research-check"><input type="checkbox" checked={dropout} onChange={(event) => setDropout(event.target.checked)} /> Drop one drone halfway through</label></>}
          <Button variant="default" type="submit" disabled={busy || running || (withProvider && (!options[provider]?.available || options[provider]?.external && !consent))}>
            {panel === 'curriculum' ? 'Generate targeted scenario' : 'Run experiment'}</Button>
        </form></section>
        <section className="research-card research-output"><h2>{panel === 'curriculum' ? 'Scenario pools' : 'Experiment results'}</h2>
          {panel === 'curriculum' ? <><p>Frozen benchmark seeds {curriculum.frozen_seeds.join(' · ')}</p><table><thead><tr><th>Pool</th><th>Target</th><th>Difficulty</th><th>Source accuracy</th><th>Dataset</th></tr></thead>
            <tbody>{[...curriculum.history].reverse().map((entry) => <tr key={entry.dataset}><td>{entry.pool}</td><td>{entry.failure}</td><td>{entry.difficulty}</td><td>{pct(entry.observed_accuracy)}</td>
              <td><Link href={`/visual-task-factory?dataset=${entry.dataset}`}>{entry.seed}</Link></td></tr>)}</tbody></table></> : <>
            <label>Run history<select value={run?.id ?? ''} onChange={(event) => { const key = event.target.value; if (key) void api<Run>(`${endpoint}/runs/${key}`).then(setRun).catch((reason) => setError(explain(reason))); }}>
              <option value="">Select a run</option>{running && run && !history.some((item) => item.id === run.id) && <option value={run.id}>{modes[run.kind]} · running</option>}
              {history.map((item) => <option key={item.id} value={item.id}>{modes[item.kind]} · {item.status} · {item.id.slice(0, 8)}</option>)}</select></label>
            {run && <p className="research-status" role="status">{modes[run.kind]} · {run.status}{run.total ? ` · ${run.progress ?? 0} / ${run.total}` : ''}{run.epoch ? ` · Epoch ${run.epoch} · loss ${fmt(run.train_loss)}` : ''}</p>}
            {run?.error && <p className="research-error" role="alert">{run.error}</p>}
            {run?.result && <Output key={run.id} result={run.result} />}
            {!run && <div className="playback-empty"><ChartNoAxesCombined size={40} /><h3>Ready for an experiment</h3><p>Choose the settings and run an experiment to see the measured results here.</p></div>}</>}
        </section></div>
    </main></div>;
}
