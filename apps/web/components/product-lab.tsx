'use client';

import Link from 'next/link';
import { Layers3, Trophy } from 'lucide-react';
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

export default function ProductLab({ initial }: { initial: string }) {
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
  return <div className="product-app"><header className="topbar"><Link className="brand" href="/"><div className="brand-icon"><Layers3 size={21} /></div><strong>Terra<span>Forge</span></strong></Link>
    <div className="breadcrumb"><Trophy size={15} /><b>{sections[panel]}</b></div><div className="top-actions"><Button asChild><Link href="/research">Research Lab</Link></Button>
      <Button asChild><Link href="/">World Studio</Link></Button></div></header><main className="product-main">
    <h1>{sections[panel]}</h1><nav aria-label="TerraForge lab sections">{Object.entries(sections).map(([key,name]) => <Button key={key} aria-pressed={panel === key}
      onClick={() => setPanel(key as Panel)}>{name}</Button>)}</nav>
    {error && <p className="product-error" role="alert">{error}</p>}
    {panel === 'arena' && <ProductArena refresh={refresh} />}
    {panel === 'science' && <ScientificDashboard experiments={experiments} jobs={jobs} />}
    {panel === 'failures' && <FailureStudio experiments={experiments} refresh={refresh} />}
    {panel === 'datasets' && <DatasetExplorer jobs={jobs} refresh={refresh} />}
    {panel === 'experiments' && <ExperimentHistory rows={experiments} />}
    <div hidden={panel !== 'demo'}><GuidedDemo refresh={refresh} /></div>
  </main></div>;
}
