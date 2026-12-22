'use client';
// zzz1320 — /command-center: screener · synced charts · watchlist on one screen (components/command-center/CommandCenter.tsx).
// zzz1431 — second view: the control panel (holdings, exposure, risk, alerts, size, Multibagger). ?view=book opens it; a link with a symbol opens the charts.
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import NavLink from '@/components/NavLink';
import { useWorkspaceLight, workspaceThemeClass } from '@/lib/workspace-theme';

const loading = () => <div style={{ padding: 24, color: 'var(--mc-text-3)' }}>Loading Command Center…</div>;
const CommandCenter = dynamic(() => import('@/components/command-center/CommandCenter'), { ssr: false, loading });
const ControlPanel = dynamic(() => import('@/components/command-center/ControlPanel'), { ssr: false, loading });

function Views() {
  const book = useSearchParams().get('view') === 'book', [light] = useWorkspaceLight(true);   // the charts view has its own white/dark choice; the strip follows it there
  const tab = (on: boolean, href: string, text: string) => <NavLink href={href} aria-current={on ? 'page' : undefined} style={{ fontSize: 13, fontWeight: on ? 800 : 600, padding: '5px 13px', borderRadius: 999, textDecoration: 'none', border: `1px solid ${on ? 'var(--mc-cyan)' : 'var(--mc-border-2)'}`, color: on ? 'var(--mc-cyan)' : 'var(--mc-text-1)' }}>{text}</NavLink>;
  return <>
    <nav aria-label="Command Center views" className={book ? undefined : workspaceThemeClass(light)} style={{ display: 'flex', gap: 6, padding: '6px 12px' }}>{tab(!book, '/command-center', 'Charts and screens')}{tab(book, '/command-center?view=book', 'Control panel')}</nav>
    {book ? <ControlPanel /> : <CommandCenter />}
  </>;
}
export default function CommandCenterPage() { return <Suspense fallback={loading()}><Views /></Suspense>; }
