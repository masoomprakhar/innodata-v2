import TaskFactory from '@/components/task-factory';
import './factory.css';

export default async function VisualTaskFactoryPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return <TaskFactory showHistory={(await searchParams).view === 'history'} />;
}
