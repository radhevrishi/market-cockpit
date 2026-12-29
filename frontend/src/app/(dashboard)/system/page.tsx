'use client';
// zzz1319 — 🩺 System workspace: status, system-status, system-health, ai-runs, screener-sync as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../status/page'), { ssr: false, loading: () => <TabLoading label="Status checks" /> });
const T1 = dynamic(() => import('../system-status/page'), { ssr: false, loading: () => <TabLoading label="Pipelines" /> });
const T2 = dynamic(() => import('../system-health/page'), { ssr: false, loading: () => <TabLoading label="Health" /> });
const T3 = dynamic(() => import('../ai-runs/page'), { ssr: false, loading: () => <TabLoading label="AI runs" /> });
const T4 = dynamic(() => import('../screener-sync/page'), { ssr: false, loading: () => <TabLoading label="Screens" /> });

const Jobs = dynamic(() => import('@/components/autopilot/JobList'), { ssr: false, loading: () => <TabLoading label="Automatic jobs" /> });

const TABS: WorkspaceTab[] = [
  { id: 'jobs', label: "Automatic jobs", hint: "Everything that runs by itself, in plain words: last run, next run, run now, pause.", C: Jobs },
  { id: 'checks', label: "Status checks", hint: "Live probes of every page feed, with history.", C: T0 },
  { id: 'pipelines', label: "Pipelines", hint: "Every data pipeline: healthy, degraded, empty or down, and the Signals build stamp.", C: T1 },
  { id: 'health', label: "Health", hint: "Memory, store, schedules and spend in plain numbers.", C: T2 },
  { id: 'ai', label: "AI runs", hint: "Every model call: cost against the caps, failures, slowest calls.", C: T3 },
  { id: 'sync', label: "Screens", hint: "Your screener.in screens, built from our own data — today's counts and CSVs.", C: T4 },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={"🩺 System"} blurb={"Is the site healthy: checks, data pipelines, health numbers, AI runs and your screens — one place."} tabs={TABS} />
    </Suspense>
  );
}
