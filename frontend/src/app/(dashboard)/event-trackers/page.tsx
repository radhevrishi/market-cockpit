'use client';
// zzz1319 — 📡 Event Trackers workspace: strategic-hires, marquee-capital, marketing-auth as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../strategic-hires/page'), { ssr: false, loading: () => <TabLoading label="Strategic hires" /> });
const T1 = dynamic(() => import('../marquee-capital/page'), { ssr: false, loading: () => <TabLoading label="Marquee capital" /> });
const T2 = dynamic(() => import('../marketing-auth/page'), { ssr: false, loading: () => <TabLoading label="Pharma approvals" /> });

const TABS: WorkspaceTab[] = [
  { id: 'hires', label: "Strategic hires", hint: "Senior appointments from strong employers.", C: T0 },
  { id: 'capital', label: "Marquee capital", hint: "Known investors entering through allotments, open offers, QIPs.", C: T1 },
  { id: 'pharma', label: "Pharma approvals", hint: "USFDA, EIR, ANDA, MHRA and other regulatory milestones.", C: T2 },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={"📡 Event Trackers"} blurb={"Filings that change a company: senior hires, marquee investors coming in, pharma approvals."} tabs={TABS} />
    </Suspense>
  );
}
