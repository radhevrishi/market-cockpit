'use client';
// ═══════════════════════════════════════════════════════════════════════════
// ROTATION & LEADERSHIP (zzz1424) — Theme Rotation and Market Leadership in one page, India and USA.
//   Command   regime bar → rotation map + matrix → leaders, daily feed, automatic lists (lib/rotation-engine, one payload a market)
//   the rest  the two old pages, unchanged inside, opened only when asked for: theme evidence, theme cycle, large leaders, risk,
//             performance, past cycles, USA against India, daily brief.
// Old links keep working: /multibagger?tab=theme-rotation forwards here (lib/page-merges), and every ?tab= of the old page still opens its section.
// ═══════════════════════════════════════════════════════════════════════════
import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Market } from '@/lib/theme-rotation/types';
import type { Tab as OldTab } from '@/components/market-leadership/MarketLeadership';
import '@/components/market-leadership/market-leadership.css';
import './rotation.css';
import { useRotation } from './useRotation';
import RotationCommand from './RotationCommand';
import { Chip } from './bits';

const wait = () => <div className="rot-bones" role="status" aria-label="Loading"><i style={{ height: 320 }} /></div>;
const MarketLeadership = dynamic(() => import('@/components/market-leadership/MarketLeadership'), { ssr: false, loading: wait });
const ThemeRotationTab = dynamic(() => import('@/components/dashboard/ThemeRotationTab'), { ssr: false, loading: wait });

type Tab = 'command' | 'evidence' | OldTab;
const TABS: Array<[Tab, string]> = [['command', 'Command'], ['evidence', 'Theme evidence'], ['themes', 'Theme cycle'], ['leaders', 'Large leaders + holdings'], ['risk', 'Risk & breadth'], ['performance', 'Performance'], ['cycles', 'Past cycles'], ['compare', 'USA vs India'], ['overview', 'Daily brief']];
const SAVED = 'mc:rotation:market:v1';
const param = (k: string) => { try { return new URLSearchParams(window.location.search).get(k); } catch { return null; } };
const setUrl = (v: Record<string, string | null>) => { try { const u = new URL(window.location.href); for (const [k, x] of Object.entries(v)) { if (x == null) u.searchParams.delete(k); else u.searchParams.set(k, x); } window.history.replaceState(null, '', u.toString()); } catch { /* ignore */ } };

export default function RotationWorkspace() {
  const [ready, setReady] = useState(false);
  const [market, setMarketState] = useState<Market>('india'), [tab, setTabState] = useState<Tab>('command');
  const [group, setGroupState] = useState<string | null>(null), [list, setList] = useState<string | null>(null), [reload, setReload] = useState(0);
  useEffect(() => {
    let m = param('market') ?? param('region');
    if (m !== 'us' && m !== 'india') { try { m = localStorage.getItem(SAVED); } catch { m = null; } }
    if (m === 'us' || m === 'india') setMarketState(m);
    const t = param('tab'); if (t && TABS.some(([k]) => k === t)) setTabState(t as Tab);
    setGroupState(param('theme')); setReady(true);
  }, []);
  const setMarket = useCallback((m: Market) => { setMarketState(m); setGroupState(null); setList(null); setUrl({ market: m, region: null, theme: null }); try { localStorage.setItem(SAVED, m); } catch { /* ignore */ } }, []);
  const setTab = useCallback((t: Tab) => { setTabState(t); setUrl({ tab: t === 'command' ? null : t }); }, []);
  const setGroup = useCallback((g: string | null) => { setGroupState(g); setUrl({ theme: g }); }, []);
  if (!ready) return <div className="mlr-workspace rot">{wait()}</div>;
  return <Inner {...{ market, setMarket, tab, setTab, group, setGroup, list, setList, reload, refresh: () => setReload((n) => n + 1) }} />;
}

interface InnerProps { market: Market; setMarket: (m: Market) => void; tab: Tab; setTab: (t: Tab) => void; group: string | null; setGroup: (g: string | null) => void; list: string | null; setList: (l: string | null) => void; reload: number; refresh: () => void }
function Inner({ market, setMarket, tab, setTab, group, setGroup, list, setList, reload, refresh }: InnerProps) {
  const { p, err, loading } = useRotation(market, reload,tab==='command');
  // a theme in the address that this market does not have (or no longer has) must not leave an empty table
  const known = group && p ? (p.groups.some((g) => g.id === group) ? group : null) : group;
  return (
    <div className="mlr-workspace rot">
      <div className="mlr-toolbar">
        <div><h1>Rotation &amp; Leadership</h1>
          <div className="rot-asof">{tab!=='command'?'Each panel shows its own source date':p ? <>Screener · {p.session} · {p.indexClose ? p.benchName : 'index data unavailable'} · built {new Date(p.builtAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</> : loading ? 'Loading the last completed session' : 'Data unavailable'}</div></div>
        <div className="rot-switch" role="group" aria-label="Market">
          <Chip on={market === 'india'} onClick={() => setMarket('india')}>🇮🇳 India</Chip><Chip on={market === 'us'} onClick={() => setMarket('us')}>🇺🇸 USA</Chip>
          <Chip onClick={refresh} title="Rebuild from the newest stored prices">↻ Refresh</Chip></div>
      </div>
      <nav className="mlr-nav" aria-label="Sections">{TABS.map(([k, l]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</nav>
      {tab !== 'command' && <p className="rot-note">Check historical membership before comparing periods. Current constituents can differ from earlier ones.</p>}
      {group && p && !known && <p role="alert">Group unavailable in this market. Showing market-wide leaders.</p>}
      {tab === 'command' ? <RotationCommand onRetry={refresh} {...{ market, p, err, loading, list }} group={known} onGroup={setGroup} onList={setList} />
        : tab === 'evidence' ? <ThemeRotationTab reload={reload} market={market} onMarket={setMarket} />
        : <MarketLeadership market={market} onMarket={setMarket} tab={tab as OldTab} onTab={setTab} reload={reload} />}
    </div>
  );
}
