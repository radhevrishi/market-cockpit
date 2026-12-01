'use client';
// zzz1319 — 🔬 Research workspace: search-docs, ai-desk as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../search-docs/page'), { ssr: false, loading: () => <TabLoading label="Document search" /> });
const T1 = dynamic(() => import('../ai-desk/page'), { ssr: false, loading: () => <TabLoading label="AI Research Desk" /> });

const TABS: WorkspaceTab[] = [
  { id: 'search', label: "Document search", hint: "One box over every stored call transcript, investor deck and results release.", C: T0 },
  { id: 'desk', label: "AI Research Desk", hint: "The AI research deck and its answers.", C: T1 },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={"🔬 Research"} blurb={"Read the documents: search every stored transcript and presentation, or ask the AI research desk."} tabs={TABS} />
    </Suspense>
  );
}
