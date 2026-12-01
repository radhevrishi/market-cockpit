'use client';
// zzz1319 — 🧭 My System workspace: playbook, investing-os, journey as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../playbook/page'), { ssr: false, loading: () => <TabLoading label="Playbook" /> });
const T1 = dynamic(() => import('../investing-os/page'), { ssr: false, loading: () => <TabLoading label="Investing OS" /> });
const T2 = dynamic(() => import('../journey/page'), { ssr: false, loading: () => <TabLoading label="The Journey" /> });

const TABS: WorkspaceTab[] = [
  { id: 'playbook', label: "Playbook", hint: "Your investment operating system and life system.", C: T0, keep: true },
  { id: 'os', label: "Investing OS", hint: "Framework-first, scored investing operating system.", C: T1, keep: true },
  { id: 'journey', label: "The Journey", hint: "Wealth targets and compounding.", C: T2, keep: true },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={"🧭 My System"} blurb={"Your own operating system: the playbook, the scored investing OS and the wealth journey."} tabs={TABS} />
    </Suspense>
  );
}
