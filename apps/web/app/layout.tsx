import type { Metadata } from 'next';
import '@fontsource-variable/inter';
import './studio.css';

export const metadata: Metadata = { title: 'TerraForge | World Studio', description: 'Procedural flood simulation workspace' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
