import TaskFactory from '@/components/task-factory';
import './factory.css';

export default async function VisualTaskFactoryPage({ searchParams }: { searchParams: Promise<{ view?: string; dataset?: string; source?: string }> }) {
  const { view, dataset, source } = await searchParams;
  return <TaskFactory key={dataset ?? source} showHistory={view === 'history'} initialId={dataset} fromWorld={source === 'world'} />;
}
