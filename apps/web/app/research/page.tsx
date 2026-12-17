import ResearchLab from '@/components/research-lab';
import './research.css';

export default async function Page({ searchParams }: { searchParams: Promise<{ dataset?: string; question?: string; run?: string; episode?: string }> }) {
  const params = await searchParams;
  return <ResearchLab key={JSON.stringify(params)} initialRun={params.run} initialEpisode={params.episode} initialDataset={params.dataset ?? ''} initialQuestion={params.question ?? ''} />;
}
