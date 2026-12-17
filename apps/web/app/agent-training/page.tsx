import AgentStudio from '@/components/agent-studio';
import './agents.css';

export default async function AgentTrainingPage({ searchParams }: { searchParams: Promise<{ run?: string; episode?: string }> }) {
  const { run, episode } = await searchParams;
  return <AgentStudio key={run ?? episode} initialRun={run} initialEpisode={episode} />;
}
