'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useWorkflow } from '@/lib/workflow';
import { presets } from '@/lib/world';
import { Button } from './ui/button';

export default function WorkspaceResume() {
  const { scenario, dataset, recording, checkpoint, evaluation, benchmark } = useWorkflow();
  if (!scenario && !dataset) return null;

  const actions = [
    { ready: !!benchmark, href: '/lab?run=' + benchmark?.id, label: 'Review benchmark' },
    { ready: !!evaluation, href: '/lab', label: 'Compare controllers' },
    { ready: !!checkpoint || !!recording, href: '/research', label: 'Continue to research' },
    { ready: !!dataset, href: '/agent-training', label: 'Continue to training' },
    { ready: !!scenario, href: '/visual-task-factory?source=world', label: 'Capture this scenario' },
  ];
  const next = actions.find((action) => action.ready)!;

  return <section className="home-width workspace-resume" aria-label="Continue your work">
    <div>
      <h2>Continue your work</h2>
      <p>{scenario ? presets[scenario.config.preset] + ' · Seed ' + scenario.config.seed : 'Selected dataset'}
        {dataset ? ' · ' + dataset.label : ''}</p>
    </div>
    <div className="workspace-resume-actions">
      <Button asChild><Link href={scenario ? '/world?source=workspace' : '/visual-task-factory?dataset=' + dataset!.id}>Open selected work</Link></Button>
      <Button variant="default" asChild><Link href={next.href}>{next.label}<ArrowRight size={16} /></Link></Button>
    </div>
  </section>;
}
