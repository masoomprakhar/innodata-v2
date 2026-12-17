'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import { ArrowRight, ArrowUpRight, Menu, Play, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { stages } from '@/lib/workflow-stages';
import { useWorkflow } from '@/lib/workflow';
import { presets } from '@/lib/world';

function Brand() {
  return <><Image src="/icon.svg" unoptimized alt="" width={35} height={35} /><strong>Kernle AI</strong></>;
}

function WorkspaceFooter({ current }: { current: number }) {
  const next = stages[current + 1] ?? stages[0];
  return <footer className="workspace-footer">
    <div className="footer-width">
      <section className="footer-banner" aria-label="More tools">
        <h2>{current < 0 ? 'Start with a' : current === 4 ? 'Explore another' : 'Next in your workflow'}
          <span>{current < 0 ? 'guided demo' : current === 4 ? 'flood scenario' : next.title}</span>
        </h2>
        <div>
          <Link href={current < 0 ? '/lab?panel=demo' : next.path}>{current < 0 ? 'Start demo' : 'Go to ' + next.title} <ArrowRight size={17} /></Link>
          <Link href="/lab?panel=experiments">Experiment history</Link>
        </div>
      </section>
      <div className="footer-columns">
        <div><Link className="workspace-brand" href="/"><Brand /></Link>
          <p>A local workspace for flood simulation and physical AI research.</p></div>
        <section><h3>Workspace</h3>{stages.slice(0, 3).map((item) => <Link key={item.path} href={item.path}>{item.title}</Link>)}</section>
        <section><h3>Evaluation</h3>{stages.slice(3).map((item) => <Link key={item.path} href={item.path}>{item.title}</Link>)}
          <Link href="/lab?panel=failures">Failure analysis</Link></section>
        <section><h3>Resources</h3><Link href="/lab?panel=demo">Guided demo</Link><Link href="/lab?panel=datasets">Dataset explorer</Link>
          <a href="https://github.com/masoomprakhar/innodata-v2">GitHub <ArrowUpRight size={14} /></a></section>
      </div>
      <p className="footer-note">Kernle AI uses simulated data. For research and education only.</p>
    </div>
  </footer>;
}

export function StageTitle({ stage, title, description, children }: { stage: number; title?: string; description?: string; children?: ReactNode }) {
  const words = (title ?? stages[stage].title).split(' ');
  const lastWord = words.pop();
  return <header className="workspace-title">
    <div><p className="eyebrow">{stages[stage].verb}</p>
      <h1>{words.join(' ')} <em>{lastWord}</em></h1>{description && <p className="workspace-description">{description}</p>}</div>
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
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menu]);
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
        <Link className="workspace-brand" aria-label="Kernle AI home" href="/" onClick={() => setMenu(false)}><Brand /></Link>
        <button className="workspace-menu" type="button" aria-label="Workflow navigation" aria-controls="workflow-navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={24} /> : <Menu size={24} />}</button>
        <nav className={menu ? 'is-open' : undefined} id="workflow-navigation" aria-label="Workflow stages">
          {stages.map((stage, i) => <Link key={stage.path} onClick={() => setMenu(false)} href={stage.path} aria-current={pathname === stage.path ? 'page' : undefined}>
            {stage.title}{active[i] && <i aria-label={`${stage.output} in workspace`} />}
          </Link>)}
        </nav>
        <Link className="workspace-demo" href="/lab?panel=demo" onClick={() => setMenu(false)}><Play size={14} fill="currentColor" /> Guided demo</Link>
      </div>
    </header>
    {entries.length > 0 && <aside className="workspace-context" aria-label="Workflow context">
      <strong>In this workspace</strong><div>{entries.map(({ name, href }) => <Link key={href} href={href}>{name}</Link>)}</div>
      <button type="button" onClick={clear}>Clear workspace</button>
    </aside>}
    <div id="workspace-content" tabIndex={-1}>{ready || pathname === '/' ? children : <p role="status" className="workspace-loading">Opening workspace…</p>}</div>
    <WorkspaceFooter current={stages.findIndex((stage) => stage.path === pathname)} />
  </>;
}
