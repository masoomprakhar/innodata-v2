'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight, Layers3, Menu } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { stages } from '@/lib/workflow-stages';
import { useWorkflow } from '@/lib/workflow';
import { presets } from '@/lib/world';

export function StageTitle({ stage, title, description, children }: { stage: number; title?: string; description?: string; children?: ReactNode }) {
  return <header className="workspace-title">
    <div><p className="workspace-index"><span /> /0.{stage + 1} <span className="workspace-index-name">{stages[stage].verb}</span></p>
      <h1>{title ?? stages[stage].title}</h1>{description && <p className="workspace-description">{description}</p>}</div>
    {children && <div className="workspace-title-actions">{children}</div>}
  </header>;
}

export default function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const { scenario, dataset, recording, checkpoint, evaluation, benchmark, clear } = useWorkflow();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void Promise.resolve(useWorkflow.persist.rehydrate()).finally(() => setReady(true));
  }, []);
  if (pathname === '/capture') return children;
  const active = [scenario, dataset, checkpoint ?? recording, evaluation, benchmark];
  const entries = [
    scenario && { name: `${presets[scenario.config.preset]} · ${scenario.config.seed}`, href: '/world?source=workspace' },
    dataset && { name: dataset.label, href: `/visual-task-factory?dataset=${dataset.id}` },
    recording && { name: recording.label, href: `/agent-training?episode=${recording.id}` },
    checkpoint && { name: checkpoint.label, href: `/agent-training?run=${checkpoint.id}` },
    evaluation && { name: evaluation.label, href: `/research?run=${evaluation.id}` },
    benchmark && { name: benchmark.label, href: `/lab?run=${benchmark.id}` },
  ].filter((item) => item !== null);
  return <>
    <a className="workspace-skip" href="#workspace-content">Skip to workspace</a>
    <header className="workspace-nav">
      <div className="workspace-nav-inner">
        <Link className="workspace-brand" aria-label="TerraForge home" href="/" onClick={() => setMenu(false)}><Layers3 size={25} strokeWidth={1.7} /><strong>TerraForge</strong></Link>
        <button className="workspace-menu" type="button" aria-label="Workflow navigation" aria-controls="workflow-navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}><Menu size={20} /></button>
        <nav className={menu ? 'is-open' : undefined} id="workflow-navigation" aria-label="Workflow stages">
          {stages.map((stage, i) => <Link key={stage.path} onClick={() => setMenu(false)} href={stage.path} aria-current={pathname === stage.path ? 'page' : undefined}>
            <span>/0.{i + 1}</span>{stage.title}{active[i] && <i aria-label={`${stage.output} in workspace`} />}
          </Link>)}
        </nav>
        <Link className="workspace-demo" href="/lab?panel=demo" onClick={() => setMenu(false)}>Guided demo <ArrowUpRight size={15} /></Link>
      </div>
    </header>
    {entries.length > 0 && <aside className="workspace-context" aria-label="Workflow context">
      <strong>In this workspace</strong><div>{entries.map(({ name, href }) => <Link key={href} href={href}>{name}</Link>)}</div>
      <button type="button" onClick={clear}>Clear workspace</button>
    </aside>}
    <div id="workspace-content" tabIndex={-1}>{ready || pathname === '/' ? children : <p role="status" className="workspace-loading">Opening workspace…</p>}</div>
  </>;
}
