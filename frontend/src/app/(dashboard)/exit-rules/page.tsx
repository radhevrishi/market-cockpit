// ═══════════════════════════════════════════════════════════════════════════
// zzz1334 — EMA EXIT RULE for every holding, India + USA.
//
// The owner's price rule (lib/exit-rule): 50-day EMA when the stock is far above its 200-day
// EMA, else the 200-day EMA; 3 closes below → the lowest low of those 3 candles is the exit
// level; exit when a later candle trades under it; a close back above resets the count.
//
// A separate page on purpose: Exit Radar is the price-free thesis screen (the owner's rule
// "no price-based reason is allowed inside this screen"). This page is only price.
// Holdings: India from the saved portfolio (quantity > 0),
// USA from the US book (/api/v1/us-book). Nothing is stored.
// ═══════════════════════════════════════════════════════════════════════════
'use client';

import {readIndia} from '../_home/book-read';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  EXIT_STATUS_META, EXTENDED_ATR_MULT, EXTENDED_CAP_PCT, EXTENDED_FLOOR_PCT, TYPICAL_RANGE_SESSIONS,
  type ExitRead, type ExitStatus,
} from '@/lib/exit-rule';

type Mk = 'IN' | 'US';
type Row = ExitRead & { live: number | null; liveAt: string | null; src?: string | null };
interface Held { sym: string; market: Mk; qty: number | null; cost: number | null }

const C = {
  card: 'var(--mc-bg-1)', card2: 'var(--mc-bg-2)', border: 'var(--mc-border-1)',
  text: 'var(--mc-text-1)', text0: 'var(--mc-text-0)', muted: 'var(--mc-text-3)', dim: 'var(--mc-text-4)',
};
const MKEY = 'mc:exit-rules:market:v1';

const money = (m: Mk, v: number | null | undefined) =>
  v == null ? '—' : m === 'IN' ? `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : `$${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const signed = (v: number | null | undefined, d = 1) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);
const lineName = (r: Row) => (r.ref === 'EMA50' ? '50-day EMA' : '200-day EMA');

async function readUs(): Promise<Held[]> {
  try {
    const r = await fetch('/api/v1/us-book', { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    const j = await r.json();
    const hs = j?.book?.holdings || j?.holdings || [];
    return hs
      .filter((h: any) => h?.ticker && (h.listing == null || h.listing === 'US') && !(Number(h.quantity) <= 0))
      .map((h: any) => ({ sym: String(h.ticker).toUpperCase(), market: 'US' as Mk, qty: Number(h.quantity) || null, cost: Number(h.avgPrice) > 0 ? Number(h.avgPrice) : null }));
  } catch { return []; }
}

/** One plain sentence: what to do. */
function action(r: Row, m: Mk): string {
  switch (r.status) {
    case 'EXIT': return `Sell signal ${r.exit?.date}: closed at ${money(m, r.exit?.price)}, under the level ${money(m, r.exit?.level)}. Not back above the ${lineName(r)} since.`;
    case 'TOUCHED': return `Warning: dipped under ${money(m, r.level)} on ${r.touchedAt}, closed above. Sell on a daily close under ${money(m, r.level)} (${signed(r.levelPct)} away).`;
    case 'ARMED': return `Sell on a daily close under ${money(m, r.level)} (${signed(r.levelPct)} away). A dip under it is only a warning.`;
    case 'COUNTING': return `${r.count} of 3 closes below the ${lineName(r)}. Hold — needs ${3 - r.count} more close${3 - r.count === 1 ? '' : 's'} below ${money(m, r.refValue)}.`;
    case 'WATCH': return `Hold. Close below ${money(m, r.refValue)} starts the count.`;
    case 'OK': return 'Hold. No count running.';
    default: return r.note;
  }
}

export default function ExitRulesPage() {
  const [market, setMarket] = useState<Mk | 'BOTH'>('BOTH');
  const [held, setHeld] = useState<Held[] | null>(null);
  const [rows, setRows] = useState<Partial<Record<string, Row>>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [unfinished, setUnfinished] = useState<Partial<Record<Mk, boolean>>>({});
  const [filter, setFilter] = useState<ExitStatus | 'ALL'>('ALL');
  const [stamp, setStamp] = useState<number | null>(null);

  useEffect(() => { try { const v = localStorage.getItem(MKEY); if (v === 'IN' || v === 'US' || v === 'BOTH') setMarket(v); } catch { /* none */ } }, []);
  const pickMarket = (v: Mk | 'BOTH') => { setMarket(v); try { localStorage.setItem(MKEY, v); } catch { /* none */ } };

  const revision = useRef(0);
  const load = useCallback(async () => {
    const request = ++revision.current;
    setHeld(null);
    setRows({});
    setLoading(true);
    const [india,us] = await Promise.all([readIndia(),readUs()]);
    if(request !== revision.current) return;
    const all = [...(india??[]), ...us];
    setHeld(all);
    const next: Record<string, Row> = {};
    const bad: string[] = india ? [] : ['IN: portfolio unavailable'];
    const unf: Partial<Record<Mk, boolean>> = {};
    for (const m of ['IN', 'US'] as Mk[]) {
      const syms = all.filter((h) => h.market === m).map((h) => h.sym);
      for (let i = 0; i < syms.length; i += 60) {
        const part = syms.slice(i, i + 60);
        try {
          const r = await fetch(`/api/v1/exit-rule?market=${m}&tickers=${encodeURIComponent(part.join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(65_000) });
          const j = await r.json();
          for (const [t, v] of Object.entries(j?.results || {})) next[`${m}:${t}`] = v as Row;
          for (const t of j?.failed || []) bad.push(`${m}:${t}`);
          unf[m] = !!j?.unfinished;
          for (const t of part) if (!j?.results?.[t] && !(j?.failed || []).includes(t)) bad.push(`${m}:${t}`);
        } catch { for (const t of part) bad.push(`${m}:${t}`); }
      }
    }
    if(request !== revision.current) return;
    setRows(next); setFailed(bad); setUnfinished(unf); setStamp(Date.now()); setLoading(false);
  }, []);
  useEffect(() => {
    const refresh = () => { void load(); };
    const storage = (e: StorageEvent) => { if (!e.key || e.key === 'mc_portfolio_holdings') refresh(); };
    refresh();
    window.addEventListener('mc:portfolio:updated',refresh);
    window.addEventListener('storage',storage);
    return () => {
      revision.current++;
      window.removeEventListener('mc:portfolio:updated',refresh);
      window.removeEventListener('storage',storage);
    };
  }, [load]);

  const list = useMemo(() => {
    const hs = (held || []).filter((h) => market === 'BOTH' || h.market === market);
    return hs
      .map((h) => ({ h, r: rows[`${h.market}:${h.sym}`] }))
      .filter((x): x is { h: Held; r: Row } => !!x.r)
      .sort((a, b) => EXIT_STATUS_META[a.r.status].rank - EXIT_STATUS_META[b.r.status].rank
        || (a.r.levelPct ?? a.r.refPct ?? 99) - (b.r.levelPct ?? b.r.refPct ?? 99));
  }, [held, rows, market]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const x of list) c[x.r.status] = (c[x.r.status] || 0) + 1;
    return c;
  }, [list]);
  const shown = filter === 'ALL' ? list : list.filter((x) => x.r.status === filter);
  const missing = failed.filter((k) => market === 'BOTH' || k.startsWith(`${market}:`));

  const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 12, color: C.muted, fontWeight: 800, whiteSpace: 'nowrap', borderBottom: `1px solid ${C.border}`, background: 'var(--mc-bg-2)', position: 'sticky', top: 0, letterSpacing: 0.3 };
  const td: React.CSSProperties = { padding: '10px 12px', fontSize: 13.5, color: C.text, borderBottom: `1px solid ${C.border}`, verticalAlign: 'top' };
  const sub: React.CSSProperties = { fontSize: 11.5, color: C.dim, marginTop: 2 };
  const ORDER: ExitStatus[] = ['EXIT', 'TOUCHED', 'ARMED', 'COUNTING', 'WATCH', 'OK', 'NO_DATA'];
  const groups = ORDER.map((st) => ({ st, items: shown.filter((x) => x.r.status === st) })).filter((g) => g.items.length);

  return (
    <div style={{ padding: '16px 20px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 12 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text0, margin: 0 }}>🚪 Exit Rule — EMA</h1>
        <span style={{ fontSize: 13, color: C.muted }}>Every holding, India + USA. Price only — the thesis check stays on <Link href="/exit-radar" style={{ color: 'var(--mc-cyan)' }}>Exit Radar</Link>.</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {(['BOTH', 'IN', 'US'] as const).map((v) => (
            <button key={v} onClick={() => pickMarket(v)} style={{ padding: '6px 14px', borderRadius: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer',
              border: `1px solid ${market === v ? 'var(--mc-cyan)' : C.border}`, background: market === v ? 'var(--mc-bg-3)' : C.card, color: C.text }}>
              {v === 'BOTH' ? 'India + USA' : v === 'IN' ? 'India' : 'USA'}
            </button>
          ))}
          <button onClick={() => void load()} disabled={loading} style={{ padding: '6px 14px', borderRadius: 6, fontSize: 13, border: `1px solid ${C.border}`, background: C.card, color: C.text, cursor: 'pointer' }}>
            {loading ? 'Reading prices…' : '↻ Refresh'}
          </button>
          {stamp && <span style={{ fontSize: 12, color: C.dim }}>Read {new Date(stamp).toLocaleTimeString()}</span>}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 10, marginBottom: 12 }}>
        {ORDER.map((st) => {
          const meta = EXIT_STATUS_META[st];
          const on = filter === st;
          return (
            <button key={st} onClick={() => setFilter(on ? 'ALL' : st)} title={meta.help}
              style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 8, cursor: 'pointer', background: on ? 'var(--mc-bg-3)' : C.card,
                border: `1px solid ${on ? meta.color : C.border}`, borderTop: `4px solid ${meta.color}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: meta.color, letterSpacing: 0.4 }}>{meta.label}</span>
                <span style={{ fontSize: 24, fontWeight: 800, color: C.text0 }}>{counts[st] || 0}</span>
              </div>
              <div style={{ fontSize: 11.5, color: C.muted, lineHeight: 1.35 }}>{meta.help}</div>
            </button>
          );
        })}
      </div>

      <details style={{ marginBottom: 12, padding: '8px 12px', border: `1px solid ${C.border}`, borderRadius: 8, background: C.card2, fontSize: 13, color: C.text, lineHeight: 1.6 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 800 }}>The rule — line → 3 closes below → exit level → dip = warning, close under = sell</summary>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '6px 24px', marginTop: 8 }}>
          <div><b>1. Which line.</b> Far above the 200-day EMA → watch the 50-day EMA. Otherwise the 200-day EMA. New listings (under 210 sessions) watch the 50-day EMA.</div>
          <div><b>"Far above"</b> = at least {EXTENDED_ATR_MULT}× the stock's typical daily range above the 200-day EMA, never under {EXTENDED_FLOOR_PCT}%, never over {EXTENDED_CAP_PCT}% (typical range = middle value of the 14-day ATR over {TYPICAL_RANGE_SESSIONS} sessions). A 3%-a-day stock: 20%. A 7%-a-day stock: 28%.</div>
          <div><b>2. Count.</b> 3 daily closes in a row below the line. A close back above before the third resets it.</div>
          <div><b>3. Exit level.</b> The lowest low of those 3 candles.</div>
          <div><b>4. Warning.</b> A later day dips under the level but closes above it.</div>
          <div><b>5. Sell.</b> A later daily close under the level.</div>
          <div style={{ color: C.muted }}>The line is checked every day: once a stock is no longer far above its 200-day EMA, a 50-day EMA count or level is dropped and the 200-day EMA applies. An armed level is dropped on a close back above the line. After a sell, the rule waits for a close back above the line. Only finished daily closes count.</div>
        </div>
      </details>

      {(unfinished.IN || unfinished.US) && (
        <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 10 }}>
          ⏱ {unfinished.IN && unfinished.US ? 'Both markets are' : unfinished.IN ? 'India is' : 'USA is'} still trading: only completed closes count. Today's live price is shown in grey.
        </div>
      )}

      {held && held.length === 0 && !loading && (
        <div style={{ padding: 14, border: `1px solid ${C.border}`, borderRadius: 8, color: C.muted }}>
          No holdings found. India comes from Portfolio Book in this browser; USA from the US book.
        </div>
      )}

      {groups.length > 0 && (
        <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 8, background: C.card }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
            <thead>
              <tr>
                <th style={th}>Company</th>
                <th style={{ ...th, width: '30%' }}>What to do</th>
                <th style={th} title="The line the rule watches now, and the last close against it">Line</th>
                <th style={{ ...th, textAlign: 'right' }}>Last close</th>
                <th style={{ ...th, textAlign: 'right' }} title="Lowest low of the 3 closes below the line">Exit level</th>
                <th style={{ ...th, textAlign: 'right' }} title="Distance from the 200-day EMA, and this stock's 'far above' line">vs 200-EMA</th>
                <th style={{ ...th, textAlign: 'right' }} title="Your average cost, gain now, and gain at the exit level">Your position</th>
                <th style={th} title="Sell signals the rule gave over the last ~2 years">Past sells</th>
              </tr>
            </thead>
            <tbody>
              {groups.map(({ st, items }) => {
                const meta = EXIT_STATUS_META[st];
                return [
                  <tr key={`h-${st}`}>
                    <td colSpan={8} style={{ padding: '8px 12px', background: 'var(--mc-bg-2)', borderBottom: `1px solid ${C.border}`, borderLeft: `4px solid ${meta.color}` }}>
                      <span style={{ fontWeight: 800, color: meta.color, fontSize: 13 }}>{meta.label} · {items.length}</span>
                      <span style={{ fontSize: 12, color: C.muted, marginLeft: 10 }}>{meta.help}</span>
                    </td>
                  </tr>,
                  ...items.map(({ h, r }) => {
                    const lvl = r.status === 'EXIT' ? r.exit?.level ?? null : r.level;
                    const pnlNow = r.close != null && h.cost ? ((r.close - h.cost) / h.cost) * 100 : null;
                    const pnlLvl = r.status !== 'EXIT' && lvl != null && h.cost ? ((lvl - h.cost) / h.cost) * 100 : null;
                    const beforeBuy = r.status === 'EXIT' && h.cost != null && r.exit != null && r.exit.price > h.cost * 1.02;
                    return (
                      <tr key={`${h.market}:${h.sym}`} style={{ borderLeft: `4px solid ${meta.color}` }}>
                        <td style={td}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <Link href={`/charts?m=${h.market}&t=${encodeURIComponent(h.sym)}`} style={{ color: 'var(--mc-cyan)', fontWeight: 800 }}>{h.sym}</Link>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: C.muted, border: `1px solid ${C.border}`, borderRadius: 4, padding: '0 5px' }}>{h.market === 'IN' ? 'India' : 'USA'}</span>
                            <span style={{ fontSize: 11, fontWeight: 800, color: meta.color }}>{meta.label}{r.status === 'COUNTING' ? ` ${r.count}/3` : ''}</span>
                          </div>
                          {r.young && <div style={sub}>New listing · {r.sessions} sessions</div>}
                          {r.src?.endsWith('.BO') && <div style={sub}>BSE price history</div>}
                        </td>
                        <td style={td}>
                          <div>{action(r, h.market)}</div>
                          {beforeBuy && <div style={{ ...sub, color: '#B45309' }}>This sell signal came above your cost — likely before you bought. You hold it below the line.</div>}
                          {r.live != null && <div style={sub}>Live {money(h.market, r.live)}{lvl != null ? ` (${signed(((r.live - lvl) / lvl) * 100)} vs level)` : ''} — counts at the close.</div>}
                        </td>
                        <td style={td}>
                          <div style={{ fontWeight: 700 }}>{r.ref === 'EMA50' ? '50-EMA' : r.ref === 'EMA200' ? '200-EMA' : '—'} {money(h.market, r.refValue)}</div>
                          <div style={{ ...sub, color: (r.refPct ?? 0) < 0 ? '#DC2626' : '#16A34A', fontWeight: 700 }}>{signed(r.refPct)} vs line</div>
                        </td>
                        <td style={{ ...td, textAlign: 'right' }}>{money(h.market, r.close)}<div style={sub}>{r.at ?? '—'}</div></td>
                        <td style={{ ...td, textAlign: 'right' }}>
                          {lvl != null ? <><div style={{ fontWeight: 700 }}>{money(h.market, lvl)}</div>
                            <div style={sub}>{r.status === 'EXIT' ? `closed under ${r.exit?.date}` : r.status === 'COUNTING' ? `low so far · ${signed(r.levelPct)}` : `${signed(r.levelPct)} away`}</div></>
                            : <span style={{ color: C.dim }}>—</span>}
                        </td>
                        <td style={{ ...td, textAlign: 'right' }}>
                          <div>{r.extPct != null ? signed(r.extPct) : '—'}</div>
                          <div style={{ ...sub, color: r.extended ? '#D97706' : C.dim }}>{r.young ? 'too new' : `${r.extended ? 'far above' : 'normal'} · line ${r.extThresholdPct != null ? `${r.extThresholdPct.toFixed(0)}%` : '—'}`}</div>
                        </td>
                        <td style={{ ...td, textAlign: 'right' }}>
                          {h.cost ? <>
                            <div style={{ fontSize: 12, color: C.muted }}>cost {money(h.market, h.cost)}</div>
                            {pnlNow != null && <div style={{ fontWeight: 700, color: pnlNow < 0 ? '#DC2626' : '#16A34A' }}>{signed(pnlNow)} now</div>}
                            {pnlLvl != null && <div style={sub}>{signed(pnlLvl)} at exit level</div>}
                          </> : <span style={{ color: C.dim }}>—</span>}
                        </td>
                        <td style={{ ...td, fontSize: 12, color: C.muted }} title={r.history.map((e) => `${e.date} close ${e.price} under ${e.level} (${e.ref === 'EMA50' ? '50' : '200'}-EMA)`).join('\n')}>
                          {r.history.length ? <>{r.history.length}<div style={sub}>last {r.history[r.history.length - 1].date}</div></> : 'none'}
                        </td>
                      </tr>
                    );
                  }),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}

      {missing.length > 0 && (
        <div style={{ fontSize: 12.5, color: C.muted, marginTop: 10 }}>
          No daily prices yet for {missing.length}: {missing.map((k) => k.split(':')[1]).join(', ')} (just listed, or not on Yahoo).
        </div>
      )}
    </div>
  );
}
