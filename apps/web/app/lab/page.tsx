import ProductLab from '@/components/product-lab';
import './lab.css';

export default async function Page({ searchParams }: { searchParams: Promise<{ panel?: string; run?: string }> }) {
  const { panel, run } = await searchParams;
  return <ProductLab key={run ?? panel} initial={panel ?? ''} initialRun={run} />;
}
