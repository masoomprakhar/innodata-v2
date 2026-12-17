import type { Metadata } from 'next';
import '@fontsource-variable/inter';
import './studio.css';
import './design-system.css';
import WorkspaceShell from '@/components/workspace-shell';

export const metadata: Metadata = { title: 'TerraForge | Flood simulation and agent research', description: 'Simulate floods, generate verified datasets, and evaluate embodied agents.' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><WorkspaceShell>{children}</WorkspaceShell></body></html>;
}
