import ProductLab from '@/components/product-lab';
import './lab.css';

export default async function Page({ searchParams }: { searchParams: Promise<{ panel?: string }> }) {
  return <ProductLab initial={(await searchParams).panel ?? ''} />;
}
