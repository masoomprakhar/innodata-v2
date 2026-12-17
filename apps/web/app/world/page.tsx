import Studio from '@/components/studio';

export default async function WorldPage({ searchParams }: { searchParams: Promise<{ source?: string }> }) {
  const { source } = await searchParams;
  return <Studio key={source} restoreSnapshot={source === 'workspace'} />;
}
