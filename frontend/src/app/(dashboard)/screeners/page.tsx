'use client';
// zzz1296 — 🔎 Screeners workspace: stock-screener, pine-screener, screener-screens, screener as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import NavLink from '@/components/NavLink';
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { J_CURVE_ID } from '@/lib/screener/j-curve-id';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../stock-screener/page'), { ssr: false, loading: () => <TabLoading label="Fundamentals" /> });
const T1 = dynamic(() => import('../pine-screener/page'), { ssr: false, loading: () => <TabLoading label="Chart patterns" /> });
const T2 = dynamic(() => import('../screener-screens/page'), { ssr: false, loading: () => <TabLoading label="Screener.in screens" /> });
const T3 = dynamic(() => import('../screener/page'), { ssr: false, loading: () => <TabLoading label="Results screener" /> });

// zzz1445 — RS Scanner, J-Curve and the AI screens find companies too, so they are tabs here
const Ai = dynamic(() => import('../ai-screeners/page'), { ssr: false, loading: () => <TabLoading label="AI screens" /> });
const Rs = dynamic(() => import('../rs-scanner/page'), { ssr: false, loading: () => <TabLoading label="Relative strength" /> });
const Stock = dynamic(() => import('@/components/stock-screener/StockScreener'), { ssr: false, loading: () => <TabLoading label="J-Curve" /> });
const JCurve = () => <Stock startWith={J_CURVE_ID} />;

const PutTab = dynamic(() => import('./puts'), { ssr: false, loading: () => <TabLoading label="Long puts" /> });

const TABS: WorkspaceTab[] = [
  { id: 'fundamentals', label: 'Fundamentals', hint: 'Our own screener (India + USA): your saved screens, filters, compare two screens, shortlists.', C: T0, keep: true },
  { id: 'patterns', label: 'Chart patterns', hint: 'Pine pattern screens — stages, setups, weekly + monthly alignment.', C: T1, keep: true },
  { id: 'jcurve', label: 'J-Curve', hint: 'Sales and profit up, margin turning up, and the price reacting to the results.', C: JCurve },
  { id: 'strength', label: 'Relative strength', hint: 'Shares stronger than the index: the RS Scanner, with its RS line and industry groups.', C: Rs },
  { id: 'ai', label: 'AI screens', hint: 'Rule screens with every check shown. Convergence = passes two or more of them.', C: Ai },
  { id: 'screenerin', label: 'Screener.in screens', hint: "Your 31 screener.in screens run on our data, with screener.in's own count beside ours.", C: T2, keep: true },
  { id: 'puts', label: 'Long puts', hint: 'Bearish setups and listed put contracts', C: PutTab },
  { id: 'results', label: 'Results screener', hint: 'Latest results with a verdict per company and the Conviction Beats overlay.', C: T3, keep: true },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={'🔎 Screeners'} blurb={<NavLink href="/guidance?view=upgrades" style={{color:'var(--mc-cyan)',fontWeight:700}}>Guidance Upgrades →</NavLink>} tabs={TABS} />
    </Suspense>
  );
}
