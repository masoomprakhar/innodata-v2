'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import type { Images } from '@/lib/agents';
import type { Frame, Job, Question } from '@/lib/task-factory';
import { api, defaultParameters, type World } from '@/lib/world';
import { number, percent, type Benchmark, type Evaluation, type ResearchResult, wait } from '@/lib/product';
import { ArenaPlayback, FlightImage } from './product-arena';
import { asset } from './product-data';
import { Button } from './ui/button';

type Score = { correct: boolean; status: string };
type Replay = { actual: { observation: Images }; alternative: { observation: Images }; coverage_difference: number; reward_difference: number };
const stops = ['Flood the village', 'Answer a visual question', 'Compare two flights', 'Branch a decision', 'Generate a harder scenario', 'Export the results'];

export default function GuidedDemo({ refresh }: { refresh: () => void }) {
  const [stage, setStage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [world, setWorld] = useState<{ before: World; after: World }>();
  const [dataset, setDataset] = useState<Job>();
  const [frames, setFrames] = useState<Frame[]>([]);
  const [question, setQuestion] = useState<Question>();
  const [input, setInput] = useState('');
  const [scored, setScored] = useState<Score>();
  const [truth, setTruth] = useState('');
  const [ai, setAi] = useState<ResearchResult<Evaluation>>();
  const [benchmark, setBenchmark] = useState<ResearchResult<Benchmark>>();
  const [branch, setBranch] = useState<Replay>();
  const [adapted, setAdapted] = useState<Job>();
  const [trained, setTrained] = useState('');

  async function action(work: () => Promise<void>) {
    setBusy(true); setError(''); setProgress('');
    try { await work(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }

  async function run<R>(endpoint: string, body: unknown) {
    const started = await api<ResearchResult<R>>(endpoint, 'POST', body);
    return wait(() => api<ResearchResult<R>>(`/research/runs/${started.id}`), (job) => setProgress(`${job.kind} · ${job.status}${job.total ? ` · ${job.progress ?? 0}/${job.total}` : ''}`));
  }

  async function start(live: boolean) {
    if (!world) {
      const before = await api<World>('/worlds', 'POST', { preset: 'village', seed: 240517, parameters: { ...defaultParameters, water_level: 0 } });
      const after = await api<World>(`/worlds/${before.id}/parameters`, 'PATCH', { water_level: 7.5 });
      setWorld({ before, after });
      await api(`/worlds/${before.id}`, 'DELETE').catch(() => {});
    }
    let bundled: Job;
    if (live) {
      const created = await api<Job>('/visual/jobs', 'POST', { name: 'Demo · Riverside flood', fixed_world_seed: 240517, environments: 1,
        observations: 4, questions: 14, presets: ['village'], resolution: 256, weather: { clear: 100 },
        scenario_parameters: { ...defaultParameters, water_level: 7.5, rain: 0 },
        categories: ['area', 'change', 'active_perception', 'classification', 'segmentation'] });
      bundled = await wait(() => api<Job>(`/visual/jobs/${created.id}`), (job) => setProgress(`${job.stage} · ${job.completed_frames}/${job.total_frames}`));
    } else bundled = await api<Job>('/product/reference', 'POST');
    const [images, tasks] = await Promise.all([api<Frame[]>(`/visual/jobs/${bundled.id}/frames`), api<Question[]>(`/visual/jobs/${bundled.id}/questions`)]);
    const choice = tasks.find((item) => item.category === 'change' && item.frame_ids.length > 1 && item.format === 'number') ?? tasks[0];
    setAi(undefined); setBenchmark(undefined); setBranch(undefined); setAdapted(undefined); setTrained('');
    setInput(''); setScored(undefined); setTruth('');
    setDataset(bundled); setFrames(images); setQuestion(choice); refresh();
  }

  async function answer() {
    if (!dataset || !question) return;
    const url = `/visual/jobs/${dataset.id}/questions/${question.id}`;
    const result = await api<Score>(`${url}/score`, 'POST', { answer: input });
    const verified = await api<{ answer: unknown }>(`${url}/answer`);
    setScored(result); setTruth(typeof verified.answer === 'string' ? verified.answer : JSON.stringify(verified.answer));
    const evaluated = await run<Evaluation>('/research/evaluation', { dataset: dataset.id, provider: 'heuristic' });
    setBenchmark(undefined); setBranch(undefined); setAdapted(undefined); setTrained('');
    setAi(evaluated); refresh();
  }

  async function compare() {
    const result = await run<Benchmark>('/product/benchmark', { name: 'Guided demo · Riverside comparison', agents: ['random', 'sweep'],
      mission: { seed: 240517, preset: 'village', max_steps: 16, water_level: 7.5 }, dataset: dataset?.id });
    setBranch(undefined); setBenchmark(result); refresh();
  }

  async function counterfactual() {
    const episode = benchmark?.result?.agents[0].episode;
    if (!episode) return;
    const result = await run<Replay>('/research/branch', { episode, frame: 1, actions: [7, 0, 8] });
    setBranch(result.result); refresh();
  }

  async function adapt() {
    if (!ai) return;
    const target = ai.result?.items.find((row) => !row.correct && row.split !== 'test' && row.category === 'active_perception');
    const created = await api<{ dataset: string }>('/research/curriculum', 'POST', { evaluation: ai.id, question: target?.id, difficulty: 8, pool: 'adaptive_validation' });
    const result = await wait(() => api<Job>(`/visual/jobs/${created.dataset}`), (job) => setProgress(`${job.stage} · ${job.completed_frames}/${job.total_frames}`));
    setAdapted(result); refresh();
  }

  async function train() {
    if (!ai) return;
    const target = ai.result?.items.find((row) => !row.correct && row.split !== 'test' && row.category === 'active_perception');
    const scenario = await api<{ dataset: string }>('/research/curriculum', 'POST', { evaluation: ai.id, question: target?.id, difficulty: 8, pool: 'train' });
    await wait(() => api<Job>(`/visual/jobs/${scenario.dataset}`), (job) => setProgress(`${job.stage} · training scenario`));
    const run = await api<{ id: string }>(`/product/datasets/${scenario.dataset}/train`, 'POST', { timesteps: 64 });
    const trained = await wait(() => api<{ id: string; status: string; error?: string }>(`/agents/runs/${run.id}`), (job) => setProgress(`Targeted PPO · ${job.status}`));
    setTrained(trained.id); refresh();
  }

  const ready = [Boolean(dataset), Boolean(ai), Boolean(benchmark?.result), Boolean(branch), Boolean(adapted), true];
  const riversidePair = frames.filter((item) => item.environment === (dataset?.config.presets.includes('village') && frames.find((frame) => frame.environment === 'env-003') ? 'env-003' : frames[0]?.environment)).slice(0, 2);
  return <div className="product-split"><section className="product-card"><h2>Guided demo · about 5 minutes</h2>
    <ol className="product-steps">{stops.map((text, i) => <li key={text}><button type="button" disabled={i ? !ready[i - 1] : false}
      onClick={() => { setStage(i); setError(''); }} aria-current={i === stage ? 'step' : undefined}><span>/0.{i + 1}</span>{text}</button></li>)}</ol>
  </section><section className="product-card"><h2>{stops[stage]}</h2>
    {error && <p role="alert" className="product-error">{error}</p>}{progress && <p role="status">{progress}</p>}
    {stage === 0 && <><p>Generate a seeded riverside village and raise the water from 0 to 7.5 m. Use fresh sensor captures or the bundled recorded dataset.</p>
      <div className="product-buttons"><Button variant="default" disabled={busy} onClick={() => action(() => start(true))}>Generate live capture</Button>
        <Button disabled={busy} onClick={() => action(() => start(false))}>Use recorded dataset</Button></div>
      {world && <p>Live simulated flooded area {percent(world.before.flood.metrics.flooded_land_percent / 100)} → {percent(world.after.flood.metrics.flooded_land_percent / 100)}.</p>}
      {dataset && <><p>{dataset.config.name} · {dataset.statistics?.questions} verified questions</p><div className="product-compare">{riversidePair.map((frame) => <Image unoptimized key={frame.id} width={384} height={288} alt={`Dataset frame at ${frame.camera.elapsed} seconds`} src={asset(dataset.id, frame.id)} />)}</div></>}</>}
    {stage === 1 && dataset && question && <><p>{question.question}</p><p>{question.accepted_format}</p><div className="product-compare">{question.frame_ids.map((key, i) =>
      <figure key={key}><figcaption>Frame {i + 1}</figcaption><Image unoptimized width={384} height={288} alt={`Question frame ${i + 1}`} src={asset(dataset.id, key)} /></figure>)}</div>
      <form onSubmit={(event) => { event.preventDefault(); void action(answer); }}><label>Your answer<input value={input} onChange={(event) => setInput(event.target.value)} required /></label>
        <Button type="submit" variant="default" disabled={busy}>Score answer and run RGB baseline</Button></form>
      {scored && <p>Human answer {scored.correct ? 'correct' : 'incorrect'} · Verified answer {truth}</p>}
      {ai?.result && <p>Offline RGB heuristic on this question · {ai.result.items.find((item) => item.id === question.id)?.prediction || 'Abstained'}. Optional vision-language models run from <Link href={`/research?dataset=${dataset.id}&question=${question.id}`}>Research Lab</Link>.</p>}</>}
    {stage === 2 && <><p>Random exploration and fixed sweep fly with the same seed, flood level, and 16-action budget.</p><Button variant="default" disabled={busy} onClick={() => action(compare)}>Run demo comparison</Button>
      {benchmark?.result && <ArenaPlayback key={benchmark.id} result={benchmark.result} />}</>}
    {stage === 3 && <><p>Revisit the second decision of the random flight. Change its next three moves, then compare the two simulator outcomes.</p><Button variant="default" disabled={busy} onClick={() => action(counterfactual)}>Replay alternative actions</Button>
      {branch && <><div className="product-compare"><FlightImage images={branch.actual.observation} title="Recorded branch" /><FlightImage images={branch.alternative.observation} title="Alternative branch" /></div>
        <p>Coverage change {percent(branch.coverage_difference)} · Reward change {number(branch.reward_difference)}</p></>}</>}
    {stage === 4 && <><p>Use a measured training or validation failure to generate a more difficult scenario. The frozen test split stays outside this loop.</p><Button variant="default" disabled={busy} onClick={() => action(adapt)}>Generate targeted validation dataset</Button>
      {adapted && <><p>{adapted.statistics?.frames} sensor frames and {adapted.statistics?.questions} verified questions ready.</p>
        <Button disabled={busy} onClick={() => action(train)}>Train PPO on a separate targeted training scenario</Button>
        {trained && <p>Targeted checkpoint trained and evaluated on held-out seeds · {trained.slice(0, 8)}</p>}</>}</>}
    {stage === 5 && <><p>The demo comparison recorded {benchmark?.result?.agents.length} flights. Export the measured results and both datasets.</p><div className="product-buttons">
      {benchmark && <Button asChild><a href={`/api/product/experiments/${benchmark.id}/report/json`}>Download benchmark JSON</a></Button>}
      {dataset && <Button asChild><a href={`/api/visual/jobs/${dataset.id}/export/zip`}>Download source dataset</a></Button>}
      {adapted && <Button asChild><a href={`/api/visual/jobs/${adapted.id}/export/zip`}>Download targeted dataset</a></Button>}
      {trained && <Button asChild><a href={`/api/product/experiments/${trained}/report/json`}>Download training report</a></Button>}</div></>}
    {stage < stops.length - 1 && <div className="product-buttons"><Button onClick={() => setStage(stage + 1)} disabled={!ready[stage] || busy}>Continue demo</Button></div>}
  </section></div>;
}
