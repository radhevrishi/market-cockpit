'use client';
// zzz1319 — 📚 Library workspace: learn, earnings-mastery, earnings-trigger-masterclass, winning-playbook, gautam-baid, news-triage, volume-rules, bottom-picking, double-bottom, fan-principle as tabs of one page (components/Workspace).
// The old addresses forward here (lib/page-merges). Each tab is the unchanged page module.
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Workspace, { TabLoading, type WorkspaceTab } from '@/components/Workspace';

const T0 = dynamic(() => import('../learn/page'), { ssr: false, loading: () => <TabLoading label="Investing book" /> });
const T1 = dynamic(() => import('../earnings-mastery/page'), { ssr: false, loading: () => <TabLoading label="Earnings mastery" /> });
const T2 = dynamic(() => import('../earnings-trigger-masterclass/page'), { ssr: false, loading: () => <TabLoading label="Earnings trigger masterclass" /> });
const T3 = dynamic(() => import('../winning-playbook/page'), { ssr: false, loading: () => <TabLoading label="Winning playbook" /> });
const T4 = dynamic(() => import('../gautam-baid/page'), { ssr: false, loading: () => <TabLoading label="Gautam Baid playbook" /> });
const T5 = dynamic(() => import('../news-triage/page'), { ssr: false, loading: () => <TabLoading label="News triage" /> });
const T6 = dynamic(() => import('../volume-rules/page'), { ssr: false, loading: () => <TabLoading label="Volume & price rules" /> });
const T7 = dynamic(() => import('../bottom-picking/page'), { ssr: false, loading: () => <TabLoading label="Bottom picking" /> });
const T8 = dynamic(() => import('../double-bottom/page'), { ssr: false, loading: () => <TabLoading label="Double bottom" /> });
const T9 = dynamic(() => import('../fan-principle/page'), { ssr: false, loading: () => <TabLoading label="Fan principle" /> });
// zzz1362 — the Market Cycles handbook (was its own Markets tab) is a Library tab
const T10 = dynamic(() => import('../market-cycles/page'), { ssr: false, loading: () => <TabLoading label="Market cycles" /> });

const TABS: WorkspaceTab[] = [
  { id: 'book', label: "Investing book", hint: "The full investing playbook, chapter by chapter.", C: T0, keep: true },
  { id: 'mastery', label: "Earnings mastery", hint: "Post-earnings multibagger playbook.", C: T1, keep: true },
  { id: 'masterclass', label: "Earnings trigger masterclass", hint: "Why some quarterly beats become multibaggers and others fade.", C: T2, keep: true },
  { id: 'winning', label: "Winning playbook", hint: "Rules for a high win-rate momentum book.", C: T3, keep: true },
  { id: 'baid', label: "Gautam Baid playbook", hint: "How to think, read markets and compound.", C: T4, keep: true },
  { id: 'triage', label: "News triage", hint: "How to judge a piece of news: the playbook and examples.", C: T5, keep: true },
  { id: 'volume', label: "Volume & price rules", hint: "Volume and price-action pattern library.", C: T6, keep: true },
  { id: 'bottoms', label: "Bottom picking", hint: "Master guide to buying bottoms.", C: T7, keep: true },
  { id: 'double', label: "Double bottom", hint: "Double-bottom pattern guide.", C: T8, keep: true },
  { id: 'fan', label: "Fan principle", hint: "Three-trendline rule for trend reversals.", C: T9, keep: true },
  { id: 'cycles', label: "Market cycles", hint: "Bull markets, corrections, crashes and recoveries in Indian equities: the handbook.", C: T10, keep: true },
];

export default function Page() {
  return (
    <Suspense fallback={<TabLoading label="page" />}>
      <Workspace title={"📚 Library"} blurb={"Every guide, masterclass and pattern book in one place."} tabs={TABS} />
    </Suspense>
  );
}
