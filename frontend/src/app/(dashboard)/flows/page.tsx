'use client';
// zzz1319 — 💸 Flows workspace: fii-dii, smart-money, ipos as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../fii-dii/page'), { ssr: false, loading: () => <TabLoading label="FII / DII" /> });
const T1 = dynamic(() => import('../smart-money/page'), { ssr: false, loading: () => <TabLoading label="Smart money" /> });
const T2 = dynamic(() => import('../ipos/page'), { ssr: false, loading: () => <TabLoading label="IPOs" /> });

const TABS: WorkspaceTab[] = [
  { id: 'fii', label: "FII / DII", hint: "Foreign and domestic institutional flows, positioning and sectors.", C: T0 },
  { id: 'smart', label: "Smart money", hint: "Bulk and block deals of the last session.", C: T1 },
  { id: 'ipos', label: "IPOs", hint: "Current and upcoming IPOs.", C: T2 },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={"💸 Flows"} blurb={"Who is buying: FII / DII flows, bulk and block deals, and IPOs."} tabs={TABS} />
    </Suspense>
  );
}
