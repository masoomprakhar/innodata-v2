import Image from 'next/image';
import Link from 'next/link';
import { ArrowDown, ArrowRight, ArrowUpRight, Building2, Trees, Wheat, Waves } from 'lucide-react';
import { stages } from '@/lib/workflow-stages';
import { presets } from '@/lib/world';
import { stageIcons } from '@/components/stage-icons';
import { Button } from '@/components/ui/button';
import WorkspaceResume from '@/components/workspace-resume';
import './home.css';

const environments = [
  { key: 'village', Icon: Trees, detail: 'Survey homes near the river and watch the water reach local roads.' },
  { key: 'urban', Icon: Building2, detail: 'Follow the flood through city blocks and check access to shelters.' },
  { key: 'floodplain', Icon: Wheat, detail: 'Measure how much farmland floods as the river rises.' },
] as const;

export default function Home() {
  return <main className="project-home">
    <section className="hero-band">
      <div className="home-width home-hero">
        <div className="hero-copy">
          <p className="eyebrow"><Waves size={23} aria-hidden /> Physical AI workspace</p>
          <h1>Simulate floods.<br /><em>Train AI agents.</em></h1>
          <p className="hero-summary">Build 3D flood scenarios, generate visual datasets, and test how autonomous drones respond to rising water.</p>
          <div className="hero-actions">
            <Button variant="default" asChild><Link href="/world">Open World Studio <ArrowRight size={19} /></Link></Button>
            <Button asChild><Link href="#workflow">View workflow <ArrowDown size={18} /></Link></Button>
          </div>
        </div>
        <figure className="hero-preview">
          <div className="preview-toolbar"><strong>World Studio</strong><span><i /> Preset preview</span></div>
          <Image src="/terrain/village.webp" alt="A flooded riverside village rendered in Kernle AI World Studio" width={960} height={600} unoptimized preload />
          <figcaption className="preview-foot"><span>Riverside village</span><span>Seed 240517</span></figcaption>
        </figure>
      </div>
    </section>
    <WorkspaceResume />
    <section className="workflow-band" id="workflow" aria-labelledby="workflow-heading">
      <div className="home-width">
        <header className="home-heading">
          <p className="eyebrow">Research workflow</p>
          <h2 id="workflow-heading">From simulation to <em>evaluation</em></h2>
        </header>
        <ol className="stage-list">{stages.map((stage, i) => {
          const Icon = stageIcons[i];
          return <li key={stage.path}><Link href={stage.path}>
            <div className="stage-symbol"><Icon size={36} strokeWidth={1.65} /><ArrowUpRight size={21} /></div>

            <h3>{stage.title}</h3>
            <p>{stage.detail}</p>
          </Link></li>;
        })}</ol>
      </div>
    </section>
    <section className="home-width scenes" aria-labelledby="presets-heading">
      <header className="home-heading">
        <p className="eyebrow">World Studio presets</p>
        <h2 id="presets-heading">Choose a <em>starting world</em></h2>
      </header>
      <div className="scene-list">{environments.map(({ key, Icon, detail }) => (
        <Link href={'/world?preset=' + key} key={key}>
          <div className="scene-preview"><Image src={'/terrain/' + key + '.webp'} width={960} height={600} alt="" unoptimized /></div>
          <div className="scene-content">
            <h3><Icon size={24} />{presets[key]}</h3><p>{detail}</p>
            <span>Launch preset <ArrowRight size={17} /></span>
          </div>
        </Link>
      ))}</div>
    </section>
  </main>;
}
