// ═══════════════════════════════════════════════════════════════════════════
// zzz1334 — EMA EXIT RULE for every holding, India + USA.
//
// The owner's price rule (lib/exit-rule): 50-day EMA when the stock is far above its 200-day
// EMA, else the 200-day EMA; 3 closes below → the lowest low of those 3 candles is the exit
// level; exit when a later candle trades under it; a close back above resets the count.
//
// A separate page on purpose: Exit Radar is the price-free thesis screen (the owner's rule
// "no price-based reason is allowed inside this screen"). This page is only price.
// Holdings: India from this browser's portfolio (mc_portfolio_holdings, quantity > 0),
// USA from the US book (/api/v1/us-book). Nothing is stored.
// ═══════════════════════════════════════════════════════════════════════════
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  EXIT_STATUS_META, EXTENDED_ATR_MULT, EXTENDED_CAP_PCT, EXTENDED_FLOOR_PCT, TYPICAL_RANGE_SESSIONS,
  type ExitRead, type ExitStatus,
} from '@/lib/exit-rule';

type Mk = 'IN' | 'US';
type Row = ExitRead & { live: number | null; liveAt: string | null };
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

function readIndia(): Held[] {
  try {
    const raw = JSON.parse(localStorage.getItem('mc_portfolio_holdings') || '[]');
    if (!Array.isArray(raw)) return [];
    const out = new Map<string, Held>();
    for (const h of raw) {
      if (h?.market === 'US' || !h?.symbol) continue;
      const q = Number(h.quantity);
      if (Number.isFinite(q) && q <= 0) continue;
      const sym = String(h.symbol).trim().toUpperCase().replace(/\.(NS|BO|NSE|BSE)$/, '').replace(/-(BE|BZ|SM|ST)$/, '');
      out.set(sym, { sym, market: 'IN', qty: Number.isFinite(q) ? q : null, cost: Number(h.entryPrice) > 0 ? Number(h.entryPrice) : null });
    }
    return [...out.values()];
  } catch { return []; }
}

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
    case 'EXIT': return `Exit given on ${r.exit?.date} at ${money(m, r.exit?.price)}. Still below the ${lineName(r)}.`;
    case 'ARMED': return `Sell if it trades under ${money(m, r.level)} (${signed(r.levelPct)} away).`;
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

  const load = useCallback(async () => {
    setLoading(true);
    const all = [...readIndia(), ...(await readUs())];
    setHeld(all);
    const next: Record<string, Row> = {};
    const bad: string[] = [];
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
    setRows(next); setFailed(bad); setUnfinished(unf); setStamp(Date.now()); setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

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

  const th: React.CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: 12, color: C.muted, fontWeight: 700, whiteSpace: 'nowrap', borderBottom: `1px solid ${C.border}` };
  const td: React.CSSProperties = { padding: '9px 10px', fontSize: 13.5, color: C.text, borderBottom: `1px solid ${C.border}`, verticalAlign: 'top' };

  return (
    <div style={{ padding: '18px 22px', maxWidth: 1500 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text0, margin: 0 }}>🚪 Exit Rule — EMA</h1>
        <span style={{ fontSize: 13, color: C.muted }}>Every holding, India + USA. Price only — the thesis check stays on <Link href="/exit-radar" style={{ color: 'var(--mc-cyan)' }}>Exit Radar</Link>.</span>
      </div>

      <div style={{ display: 'flex', gap: 8, margin: '14px 0', flexWrap: 'wrap', alignItems: 'center' }}>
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
        {(['EXIT', 'ARMED', 'COUNTING', 'WATCH', 'OK'] as ExitStatus[]).map((s) => {
          const meta = EXIT_STATUS_META[s];
          const on = filter === s;
          return (
            <button key={s} onClick={() => setFilter(on ? 'ALL' : s)} title={meta.help}
              style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 8, cursor: 'pointer', background: C.card,
                border: `1px solid ${on ? meta.color : C.border}`, borderLeft: `4px solid ${meta.color}` }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: meta.color, letterSpacing: 0.4 }}>{meta.label}</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: C.text0 }}>{counts[s] || 0}</div>
              <div style={{ fontSize: 11.5, color: C.muted }}>{meta.help}</div>
            </button>
          );
        })}
      </div>

      {(unfinished.IN || unfinished.US) && (
        <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 10 }}>
          ⏱ {unfinished.IN && unfinished.US ? 'Both markets are' : unfinished.IN ? 'India is' : 'USA is'} still trading: the rule uses completed closes only. Today's live price is shown in grey and is not counted yet.
        </div>
      )}

      {held && held.length === 0 && !loading && (
        <div style={{ padding: 14, border: `1px solid ${C.border}`, borderRadius: 8, color: C.muted }}>
          No holdings found. India comes from Portfolio Book in this browser; USA from the US book.
        </div>
      )}

      {shown.length > 0 && (
        <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 8, background: C.card }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={th}>Company</th>
                <th style={th}>Status</th>
                <th style={th}>What to do</th>
                <th style={th} title="The line the rule watches for this stock now">Line</th>
                <th style={{ ...th, textAlign: 'right' }}>Last close</th>
                <th style={{ ...th, textAlign: 'right' }} title="Last close vs that line">vs line</th>
                <th style={{ ...th, textAlign: 'right' }} title="Lowest low of the 3 closes below the line (the low so far while counting)">Exit level</th>
                <th style={{ ...th, textAlign: 'right' }} title="Distance from the 200-day EMA, and this stock's line for 'far above'">vs 200-EMA</th>
                <th style={{ ...th, textAlign: 'right' }} title="Your average cost and the gain or loss at the exit level">At exit level</th>
                <th style={th} title="Exits the rule gave in the last ~2 years">Past exits</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ h, r }) => {
                const meta = EXIT_STATUS_META[r.status];
                const atLevel = r.status === 'EXIT' ? r.exit?.price ?? null : r.level;
                const pnl = atLevel != null && h.cost ? ((atLevel - h.cost) / h.cost) * 100 : null;
                return (
                  <tr key={`${h.market}:${h.sym}`} style={{ background: r.status === 'EXIT' ? 'rgba(220,38,38,0.06)' : r.status === 'ARMED' ? 'rgba(234,88,12,0.05)' : undefined }}>
                    <td style={td}>
                      <Link href={`/charts?m=${h.market}&t=${encodeURIComponent(h.sym)}`} style={{ color: 'var(--mc-cyan)', fontWeight: 800 }}>{h.sym}</Link>
                      <span style={{ fontSize: 11, color: C.dim, marginLeft: 6 }}>{h.market === 'IN' ? 'IN' : 'US'}</span>
                    </td>
                    <td style={td}>
                      <span title={meta.help} style={{ fontSize: 12, fontWeight: 800, color: meta.color, border: `1px solid ${meta.color}`, borderRadius: 4, padding: '1px 6px', whiteSpace: 'nowrap' }}>
                        {meta.label}{r.status === 'COUNTING' ? ` ${r.count}/3` : ''}
                      </span>
                    </td>
                    <td style={{ ...td, minWidth: 260 }}>
                      <div>{action(r, h.market)}</div>
                      {r.live != null && <div style={{ fontSize: 11.5, color: C.dim }}>Live now {money(h.market, r.live)}{r.level != null ? ` (${signed(((r.live - r.level) / r.level) * 100)} vs level)` : ''} — not counted until the close.</div>}
                    </td>
                    <td style={td}>
                      <div style={{ fontWeight: 700 }}>{r.ref === 'EMA50' ? '50-EMA' : r.ref === 'EMA200' ? '200-EMA' : '—'}</div>
                      <div style={{ fontSize: 12, color: C.muted }}>{money(h.market, r.refValue)}</div>
                    </td>
                    <td style={{ ...td, textAlign: 'right' }}>{money(h.market, r.close)}<div style={{ fontSize: 11, color: C.dim }}>{r.at}</div></td>
                    <td style={{ ...td, textAlign: 'right', color: (r.refPct ?? 0) < 0 ? '#DC2626' : '#16A34A', fontWeight: 700 }}>{signed(r.refPct)}</td>
                    <td style={{ ...td, textAlign: 'right' }}>
                      {r.status === 'EXIT' ? <><div style={{ fontWeight: 700 }}>{money(h.market, r.exit?.level)}</div><div style={{ fontSize: 11, color: C.dim }}>broken {r.exit?.date}</div></>
                        : r.level != null ? <><div style={{ fontWeight: 700 }}>{money(h.market, r.level)}</div><div style={{ fontSize: 11, color: C.dim }}>{r.status === 'ARMED' ? 'armed' : 'low so far'} · {signed(r.levelPct)}</div></>
                        : <span style={{ color: C.dim }}>—</span>}
                    </td>
                    <td style={{ ...td, textAlign: 'right' }}>
                      <div>{signed(r.extPct)}</div>
                      <div style={{ fontSize: 11, color: r.extended ? '#D97706' : C.dim }}>{r.extended ? 'far above' : 'normal'} · line {r.extThresholdPct != null ? `${r.extThresholdPct.toFixed(0)}%` : '—'}</div>
                    </td>
                    <td style={{ ...td, textAlign: 'right' }}>
                      {h.cost ? <><div style={{ fontSize: 12, color: C.muted }}>cost {money(h.market, h.cost)}</div>{pnl != null && <div style={{ fontWeight: 700, color: pnl < 0 ? '#DC2626' : '#16A34A' }}>{signed(pnl)}</div>}</> : <span style={{ color: C.dim }}>—</span>}
                    </td>
                    <td style={{ ...td, fontSize: 12, color: C.muted }} title={r.history.map((e) => `${e.date} at ${e.price} (${e.ref === 'EMA50' ? '50' : '200'}-EMA)`).join('\n')}>
                      {r.history.length ? `${r.history.length} · last ${r.history[r.history.length - 1].date}` : 'none'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {missing.length > 0 && (
        <div style={{ fontSize: 12.5, color: C.muted, marginTop: 10 }}>
          No daily prices for {missing.length}: {missing.map((k) => k.split(':')[1]).join(', ')}.
        </div>
      )}

      <div style={{ marginTop: 18, padding: '12px 14px', border: `1px solid ${C.border}`, borderRadius: 8, background: C.card2, fontSize: 13, color: C.text, lineHeight: 1.6 }}>
        <div style={{ fontWeight: 800, marginBottom: 4 }}>The rule</div>
        <div>1. <b>Which line.</b> If the stock is far above its 200-day EMA, watch the 50-day EMA. Otherwise watch the 200-day EMA.</div>
        <div style={{ paddingLeft: 16, color: C.muted }}>"Far above" = at least {EXTENDED_ATR_MULT}× the stock's typical daily range above the 200-day EMA, never under {EXTENDED_FLOOR_PCT}% and never over {EXTENDED_CAP_PCT}%. Typical daily range = the middle value of its 14-day average true range over the last {TYPICAL_RANGE_SESSIONS} sessions. Example: a stock moving 3% a day is "far above" at 20%; one moving 7% a day at 28%.</div>
        <div>2. <b>Count.</b> Wait for 3 daily closes in a row below that line. Never act on the first one. A close back above the line before the third resets the count.</div>
        <div>3. <b>Exit level.</b> The lowest low of those 3 candles.</div>
        <div>4. <b>Exit.</b> When a later candle trades under that level (a stop there; on a gap down, the open).</div>
        <div style={{ color: C.muted, marginTop: 6 }}>Choices made where the rule is silent: the line is picked on the close before the count starts and kept for that count; an armed level is dropped if the price closes back above the line; after an exit the rule waits for a close back above the line. Only finished daily closes count.</div>
      </div>
    </div>
  );
}
