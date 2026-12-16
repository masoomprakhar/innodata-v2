import ResearchLab from '@/components/research-lab';
import './research.css';

export default async function Page({ searchParams }: { searchParams: Promise<{ dataset?: string; question?: string }> }) {
  const params = await searchParams;
  return <ResearchLab initialDataset={params.dataset ?? ''} initialQuestion={params.question ?? ''} />;
}
