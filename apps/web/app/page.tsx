import Image from 'next/image';
import Link from 'next/link';
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import { stages } from '@/lib/workflow-stages';
import { Button } from '@/components/ui/button';

export default function Home() {
  return <main className="project-home">
    <section className="project-hero">
      <div className="project-copy">
        <p className="workspace-index"><span /> Flood simulation workspace</p>
        <h1>Flood simulation<br />and agent research</h1>
        <p className="project-intro">Build a flood scenario, capture what an agent can see, and measure how it responds.</p>
        <div className="project-actions"><Button variant="default" asChild><Link href="/world">Open World Studio <ArrowUpRight size={17} /></Link></Button>
          <Button asChild><Link href="#workflow">View workflow <ArrowDownRight size={15} /></Link></Button></div>
      </div>
      <figure className="project-terrain">
        <Image src="/terrain/riverside.webp" alt="An aerial view of a flooded riverside village generated in TerraForge" fill sizes="(max-width: 850px) 100vw, 55vw" preload />
        <figcaption><span>Riverside village</span><span>SEED 240517 · THREE.JS</span></figcaption>
      </figure>
    </section>
    <section id="workflow" className="project-workflow" aria-labelledby="workflow-heading">
      <div className="project-section-heading"><h2 id="workflow-heading">Workflow</h2><p>From world configuration to measured results.</p></div>
      <ol>{stages.map((stage, i) => <li key={stage.path}><Link href={stage.path}>
        <span className="project-row-index">/0.{i + 1}</span><span className="project-row-title">{stage.title}</span>
        <span className="project-row-detail">{stage.detail}</span><span className="project-row-output">{stage.output}</span><ArrowUpRight size={20} />
      </Link></li>)}</ol>
    </section>
    <section className="project-split" aria-label="Open demo or results">
      <Link href="/lab?panel=demo">Run the guided demo <ArrowRight size={25} /></Link>
      <Link href="/lab?panel=experiments">Review experiment history <ArrowRight size={25} /></Link>
    </section>
    <footer className="project-footer"><strong>TerraForge</strong><span>Simulation and evaluation</span>
      <a href="https://github.com/masoomprakhar/innodata-v2">GitHub <ArrowUpRight size={13} /></a></footer>
  </main>;
}
