'use client';

import { StageTitle } from './workspace-shell';
import { useCallback, useEffect, useState } from 'react';
import type { Experiment } from '@/lib/product';
import type { Job } from '@/lib/task-factory';
import { api } from '@/lib/world';
import ProductArena from './product-arena';
import { DatasetExplorer, ExperimentHistory, FailureStudio, ScientificDashboard } from './product-data';
import GuidedDemo from './product-demo';
import { Button } from './ui/button';

const sections = { arena: 'Benchmark Arena', science: 'Scientific Evaluation', failures: 'Failure Analysis', datasets: 'Dataset Explorer',
  experiments: 'Experiment History', demo: 'Guided Demo' };
type Panel = keyof typeof sections;

export default function ProductLab({ initial, initialRun }: { initial: string; initialRun?: string }) {
  const [panel, setPanel] = useState<Panel>(Object.hasOwn(sections, initial) ? initial as Panel : 'arena');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    void Promise.all([api<Job[]>('/visual/jobs'), api<Experiment[]>('/product/experiments')]).then(([library, history]) => {
      setJobs(library); setExperiments(history); setError('');
    }).catch((reason) => setError(String(reason)));
  }, []);
  useEffect(() => { refresh(); }, [refresh, panel]);
  return <div className="product-app">
    <main className="product-main">
    <StageTitle stage={4} title={sections[panel]} />
    <nav aria-label="TerraForge lab sections">{Object.entries(sections).map(([key,name]) => <Button key={key} aria-pressed={panel === key}
      onClick={() => {
        setPanel(key as Panel);
        window.history.replaceState(null, '', '/lab?panel=' + key);
      }}>{name}</Button>)}</nav>
    {error && <p className="product-error" role="alert">{error}</p>}
    {panel === 'arena' && <ProductArena initialRun={initialRun} refresh={refresh} />}
    {panel === 'science' && <ScientificDashboard experiments={experiments} jobs={jobs} />}
    {panel === 'failures' && <FailureStudio experiments={experiments} refresh={refresh} />}
    {panel === 'datasets' && <DatasetExplorer jobs={jobs} refresh={refresh} />}
    {panel === 'experiments' && <ExperimentHistory rows={experiments} />}
    <div hidden={panel !== 'demo'}><GuidedDemo refresh={refresh} /></div>
  </main></div>;
}
