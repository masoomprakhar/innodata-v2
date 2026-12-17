import Studio from '@/components/studio';
import { presets, type Preset } from '@/lib/world';

export default async function WorldPage({ searchParams }: { searchParams: Promise<{ source?: string; preset?: string }> }) {
  const { source, preset } = await searchParams;
  const initialPreset = preset && Object.hasOwn(presets, preset) ? preset as Preset : undefined;
  return <Studio key={initialPreset ?? source} initialPreset={initialPreset} restoreSnapshot={source === 'workspace'} />;
}
