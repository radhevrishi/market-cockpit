'use client';
// zzz1319 — 🎯 Daily Ideas workspace: intelligence, best-picks as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../intelligence/page'), { ssr: false, loading: () => <TabLoading label="Intelligence ranking" /> });
const T1 = dynamic(() => import('../best-picks/page'), { ssr: false, loading: () => <TabLoading label="Best Picks email" /> });
// zzz1362 — Signals (filing / deal events, was its own Today tab at /orders) joins Daily Ideas
const T2 = dynamic(() => import('../orders/page'), { ssr: false, loading: () => <TabLoading label="Signals" /> });

const TABS: WorkspaceTab[] = [
  { id: 'ranking', label: "Intelligence ranking", hint: "Every name scored across earnings, guidance, events, radars, setups, flows and themes.", C: T0 },
  { id: 'picks', label: "Best Picks email", hint: "The last daily email, the scoring behind it, a preview and a test send.", C: T1 },
  { id: 'signals', label: "Signals", hint: "Today's filing, order, deal and governance events, with the market bias they add up to.", C: T2 },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={"🎯 Daily Ideas"} blurb={"One ranking over every hub, the daily Best Picks email built from the same scorer, and the day's filing signals."} tabs={TABS} />
    </Suspense>
  );
}
