'use client';
// zzz1438 — quick stock card (right-click on a ticker, Themes page). The old one asked two addresses of the retired backend, so it
// always said "Could not load quote". Now: live quote + stock-screener row + official filings, for India and the USA.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X, RefreshCw } from 'lucide-react';
import NavLink from '@/components/NavLink';
import QuickActions from '@/components/QuickActions';
import { ForensicChip } from '@/components/ForensicBadge';
import { readForensic } from '@/lib/forensic-risk';
import { bareTicker, marketOf, quickFacts, type Mkt, type QuickRow } from '@/lib/quick-card';

interface Quote { last: number | null; chgPct: number | null; name: string | null; marketTime?: number | null }
interface Ev { id: string; date: string; title: string; url?: string; source?: string; tone?: string | null; importance?: number }
const getJson = async <T,>(url: string): Promise<T> => { const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<T>; };

export default function TickerDrawer({ symbol, exchange, onClose }: { symbol: string; exchange?: string; onClose: () => void }) {
  const t = bareTicker(symbol), given = marketOf(symbol, exchange), [pick, setPick] = useState<Mkt | null>(null);
  useEffect(() => { setPick(null); }, [symbol, exchange]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const main = useQuery({
    queryKey: ['quick-card', t, given], staleTime: 30_000, retry: 1,
    queryFn: async () => {
      const ms: Mkt[] = given ? [given] : ['IN', 'US'];
      const [q, ...rows] = await Promise.all([
        getJson<{ quotes?: Record<string, Quote> }>(`/api/v1/chart-quotes?s=${ms.map((m) => `${m}:${encodeURIComponent(t)}`).join(',')}`).catch(() => null),
        ...ms.map((m) => getJson<{ rows?: QuickRow[] }>(`/api/v1/stock-screener?market=${m}&tickers=${encodeURIComponent(t)}`).then((d) => d.rows?.find((r) => r.t === t) ?? null).catch(() => undefined)),
      ]);
      if (!q && rows.every((r) => r === undefined)) throw new Error('no answer');
      const found = ms.map((m, i) => ({ m, row: rows[i] ?? null, quote: q?.quotes?.[`${m}:${t}`] ?? null })).filter((x) => x.row || x.quote);
      // a listed company of ours first; a bare price match (often an unrelated tiny listing) only when nothing else is there
      return found.some((x) => x.row) ? found.filter((x) => x.row) : found;
    },
  });
  const all = main.data ?? [], cur = all.find((x) => x.m === pick) ?? all[0] ?? null;
  const evs = useQuery({
    queryKey: ['quick-card-events', t, cur?.m], enabled: !!cur, staleTime: 300_000, retry: 1,
    queryFn: async () => (await getJson<{ events?: Ev[] }>(`/api/v1/command-center/events?feed=1&market=${cur!.m}&ticker=${encodeURIComponent(t)}&days=180`)).events ?? [],
  });

  const last = cur?.quote?.last ?? cur?.row?.px ?? null, chg = cur?.quote ? cur.quote.chgPct : cur?.row?.chg ?? null;
  const at = cur?.quote?.marketTime ? new Date(cur.quote.marketTime).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : cur?.row?.scanAt ? `close of ${cur.row.scanAt}` : '';
  const link = { padding: '9px 12px', borderRadius: 8, border: '1px solid var(--mc-border-1)', color: 'var(--mc-text-1)', fontSize: 13, fontWeight: 700, textDecoration: 'none' } as const;
  const h2 = { fontSize: 13, fontWeight: 800, color: 'var(--mc-text-1)', margin: '18px 0 8px' } as const, soft = { fontSize: 12.5, color: 'var(--mc-text-3)' } as const;
  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 200 }} />
      <aside role="dialog" aria-label={`${t} at a glance`} data-testid="quick-card" style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: 'min(400px, 100vw)', background: 'var(--mc-bg-0)', borderLeft: '1px solid var(--mc-border-1)', zIndex: 201, overflowY: 'auto', padding: '16px 18px 90px', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 20, fontWeight: 900, color: 'var(--mc-text-1)' }}>{t}</div>
            <div style={soft}>{cur?.row?.n || cur?.quote?.name || ''}{cur ? ` · ${cur.m === 'IN' ? 'India' : 'USA'}` : ''}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--mc-text-3)', width: 40, height: 40 }}><X size={18} /></button>
        </div>
        {all.length > 1 && <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>{all.map((x) => <button key={x.m} aria-pressed={x === cur} onClick={() => setPick(x.m)} style={{ ...link, cursor: 'pointer', background: x === cur ? 'var(--mc-bg-2)' : 'transparent' }}>{x.m === 'IN' ? 'India' : 'USA'}</button>)}</div>}
        {main.isLoading ? <p style={soft}>Loading…</p>
          : main.error ? <p style={soft}>The price service did not answer. <button onClick={() => main.refetch()} style={{ ...link, cursor: 'pointer', background: 'none' }}><RefreshCw size={12} /> Try again</button></p>
            : !cur ? <p style={soft}>{t} is not in our India or USA company list and has no price.</p>
              : <>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 12 }}>
                  <span style={{ fontSize: 26, fontWeight: 900, color: 'var(--mc-text-1)' }}>{last == null ? '—' : `${cur.m === 'IN' ? '₹' : '$'}${last.toLocaleString(cur.m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: 2 })}`}</span>
                  {chg != null && <span style={{ fontSize: 15, fontWeight: 800, color: chg >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{chg > 0 ? '+' : ''}{chg.toFixed(2)}%</span>}
                </div>
                <div style={soft}>{at}{cur.row ? ` · ${[cur.row.sec, cur.row.ind].filter(Boolean).join(' · ')}` : ''}</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
                  <NavLink href={`/command-center?symbol=${encodeURIComponent(t)}&market=${cur.m}`} onClick={onClose} style={link}>Chart</NavLink>
                  <NavLink href={`/stock-sheet?ticker=${encodeURIComponent(t)}&market=${cur.m}`} onClick={onClose} style={link}>Company page</NavLink>
                </div>
                <QuickActions key={`${cur.m}:${t}`} f={{ t, m: cur.m, n: cur.row?.n ?? cur.quote?.name ?? null, last, chg }} position />
                {cur.row ? <>
                  <h2 style={h2}>Key figures</h2>
                  <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '7px 12px', margin: 0, fontSize: 13 }}>
                    {quickFacts(cur.row, cur.m, last).map((f) => <div key={f.label} style={{ display: 'contents' }}><dt style={{ color: 'var(--mc-text-3)' }}>{f.label}</dt><dd style={{ margin: 0, textAlign: 'right', fontWeight: 700, color: 'var(--mc-text-1)' }}>{f.value}</dd></div>)}
                  </dl>
                  <div style={{ marginTop: 10, fontSize: 13, color: 'var(--mc-text-1)' }}><ForensicChip f={readForensic(cur.row, cur.m)} label="🛡 Forensic score" /></div>
                </> : <p style={soft}>Not in our company list, so only the price is known.</p>}
                <h2 style={h2}>Latest official news</h2>
                {evs.isLoading ? <p style={soft}>Loading…</p> : evs.error ? <p style={soft}>The filings could not be read just now.</p> : !(evs.data ?? []).length ? <p style={soft}>No filing in the last 180 days in our records.</p>
                  : [...evs.data!].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map((e) => (
                    <div key={e.id} style={{ padding: '8px 0', borderTop: '1px solid var(--mc-border-1)', fontSize: 13, lineHeight: 1.4 }}>
                      <span style={soft}>{e.date}{e.source ? ` · ${e.source}` : ''}</span><br />
                      {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--mc-text-1)', fontWeight: 600 }}>{e.title}</a> : <b style={{ color: 'var(--mc-text-1)' }}>{e.title}</b>}
                    </div>))}
              </>}
      </aside>
    </>
  );
}
