'use client';
// zzz1445 — 🧬 Business Change (owner chose "Merge to 13"): Inflection Radar, Transformational Gainers and the Transformation screen
// answered one question ("which companies are really changing?") on three pages. Now one page, read from left to right.
import { Suspense } from 'react';
import ChangeProof from '@/components/transformational/ChangeProof';
import { BusinessSelection } from '@/components/BusinessSelection';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const Companies = dynamic(() => import('../transformational-gainers/page'), { ssr: false, loading: () => <TabLoading label="Companies" /> });
const Industry = dynamic(() => import('../inflection-radar/page'), { ssr: false, loading: () => <TabLoading label="Industry news" /> });
const Screens = dynamic(() => import('@/components/ai-screeners/AiScreens'), { ssr: false, loading: () => <TabLoading label="Proof" /> });
const Proof = () => <Screens only={['TI']} />;

const TABS: WorkspaceTab[] = [
  { id: 'industry', label: '1 · Industry news', hint: 'Where demand is turning first: industries with several fresh signals, and the companies that supply them (Inflection Radar).', C: Industry },
  { id: 'companies', label: '2 · Companies', hint: 'Companies that announced a real change: orders, new plants, approvals, new business (Transformational Gainers).', C: Companies },
  { id: 'proof', label: '3 · Proof', hint: 'Which of them already show the change in sales, margin and cash: the ten-stage ladder with the words that prove each stage (Transformation screen).', C: Proof },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <BusinessSelection><ChangeProof/><Workspace carrySelection title="🧬 Business Change" blurb="Which companies are really changing? Industry news first, then companies, then proof." tabs={TABS} /></BusinessSelection>
    </Suspense>
  );
}
