'use client';
// zzz1483 — trades the portal noticed in the book, with what the action list said that day and what became of them after 30 and 90 days.
import { useEffect, useMemo, useState } from 'react';
import NavLink from '@/components/NavLink';
import { TRADE_WORD, type AutoTrade, type Check } from '@/lib/autopilot';
interface Log { trades: AutoTrade[]; checks: Record<string, Check[]> }
let once: Promise<Log | null> | null = null;
export function useAutoLog(): Log | null | undefined {
  const [v, setV] = useState<Log | null | undefined>(undefined);
  useEffect(() => { let on = true; once ??= fetch('/api/v1/autopilot?view=trades', { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).then((j) => (j?.ok ? { trades: j.trades || [], checks: j.checks || {} } : null)).catch(() => null).finally(() => { setTimeout(() => { once = null; }, 60_000); }); void once.then((x) => { if (on) setV(x); }); return () => { on = false; }; }, []);
  return v;
}
const pc = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(0)}%`;
export function CheckChips({ checks }: { checks?: readonly Check[] }) {
  if (!checks?.length) return null;
  return <>{checks.map((c) => <span key={c.days} title={`Share ${pc(c.pct)} after ${c.days} days; ${Math.abs(c.ex).toFixed(0)} points ${c.ex >= 0 ? 'better' : 'worse'} than the small company index`} style={{ display: 'inline-block', marginRight: 6, padding: '2px 8px', borderRadius: 999, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', color: c.good ? 'var(--mc-bullish, #15803d)' : 'var(--mc-bearish, #b91c1c)', border: '1px solid currentColor' }}>{c.days} days: {c.good ? 'right' : 'wrong'} ({pc(c.pct)})</span>)}</>;
}
export default function TradeLog() {
  const log = useAutoLog(), [all, setAll] = useState(false);
  const score = useMemo(() => { const f = (days: number) => { const xs = Object.values(log?.checks || {}).flat().filter((c) => c.days === days); return xs.length ? `${xs.filter((c) => c.good).length} of ${xs.length} decisions were right after ${days} days` : null; }; return [f(30), f(90)].filter(Boolean).join(' · '); }, [log]);
  if (log === undefined) return null;
  const xs = log?.trades || [], shown = all ? xs : xs.slice(0, 6);
  return (
    <section data-testid="trade-log" style={{ border: '1px solid var(--mc-border-1, #d5dbe5)', borderRadius: 12, padding: '12px 16px', marginBottom: 14 }}>
      <h2 style={{ fontSize: 17, margin: 0 }}>Your trades, noted by themselves</h2>
      <p style={{ margin: '3px 0 8px', fontSize: 14, color: 'var(--mc-text-3, #5b6675)' }}>{log === null ? 'The trade log could not be read just now.' : `${xs.length ? '' : 'No change in your book since 29 December 2026. '}A change in your Zerodha or IBKR holdings becomes an entry here. ${score ? `${score}. ` : ''}Right means: a buy did better than the small company index, a sale or a rejected name did worse.`}</p>
      {shown.map((t) => (
        <div key={t.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'baseline', padding: '7px 0', borderTop: '1px solid var(--mc-border-1, #e3e8f0)', fontSize: 15 }}>
          <span style={{ color: 'var(--mc-text-3, #5b6675)', fontSize: 14 }}>{new Date(`${t.d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</span>
          <b>{TRADE_WORD[t.k]} <NavLink href={`/stock-sheet?ticker=${encodeURIComponent(t.t)}&market=${t.m}`}>{t.n}</NavLink></b>
          <span>{t.q.toLocaleString('en-GB', { maximumFractionDigits: 2 })} shares{t.px ? ` near ${t.m === 'IN' ? '₹' : '$'}${t.px.toLocaleString('en-GB', { maximumFractionDigits: 2 })}` : ''}{t.left ? `, ${t.left.toLocaleString('en-GB', { maximumFractionDigits: 2 })} held now` : ''}</span>
          <CheckChips checks={log?.checks[t.id]} />
          {t.said && <span style={{ flexBasis: '100%', fontSize: 14, color: 'var(--mc-text-3, #5b6675)' }}>The action list said: {t.said}</span>}
        </div>
      ))}
      {xs.length > 6 && <button type="button" onClick={() => setAll(!all)} style={{ marginTop: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--mc-border-1, #c5cddb)', background: 'transparent', color: 'inherit', fontSize: 14, cursor: 'pointer' }}>{all ? 'Show fewer' : `Show all ${xs.length}`}</button>}
    </section>
  );
}
