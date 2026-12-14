'use client';
// zzz1319 — 🛡 Book Tools workspace: risk, position-sizing, coffee-can, tax-planner, book-watch as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../risk/page'), { ssr: false, loading: () => <TabLoading label="Risk Desk" /> });
const T1 = dynamic(() => import('../position-sizing/page'), { ssr: false, loading: () => <TabLoading label="Position sizing" /> });
const T2 = dynamic(() => import('../coffee-can/page'), { ssr: false, loading: () => <TabLoading label="Coffee can" /> });
const T3 = dynamic(() => import('../tax-planner/page'), { ssr: false, loading: () => <TabLoading label="Tax planner" /> });
const T4 = dynamic(() => import('../book-watch/page'), { ssr: false, loading: () => <TabLoading label="Book watch" /> });

const TABS: WorkspaceTab[] = [
  { id: 'risk', label: "Risk Desk", hint: "Concentration, drawdown and exposure of the book.", C: T0 },
  { id: 'sizing', label: "Position sizing", hint: "Plan allocations by capital, position cap and number of names.", C: T1, keep: true },
  { id: 'coffee', label: "Coffee can", hint: "The buy-and-forget sleeve.", C: T2, keep: true },
  { id: 'tax', label: "Tax planner", hint: "Short / long-term status and what crosses soon.", C: T3, keep: true },
  { id: 'watch', label: "Book watch", hint: "Alerts on your holdings.", C: T4 },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={"🛡 Book Tools"} blurb={"Risk, position sizing, the coffee-can sleeve, tax planning and the book watch feed — for the book you hold."} tabs={TABS} />
    </Suspense>
  );
}
