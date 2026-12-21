'use client';
// zzz1407 — the EUR bar of the Home book: everything in euros, risk of the whole book, what-if losses and what changed since the
// last visit. Numbers come from lib/home-risk (server) and the live prices the brief already holds. No AI.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import NavLink from '@/components/NavLink';
import { stressBook, type RiskRead } from '@/lib/home-risk';
import type { Change } from '@/lib/home-actions';

export interface EurPos { sym: string; market: 'IN' | 'US'; valueLocal: number; valueEur: number; dayEur: number | null; costEur: number | null }
export const eur = (v: number | null | undefined, signed = false) => (v == null || !Number.isFinite(v) ? '—' : `${v < 0 ? '−' : signed && v > 0 ? '+' : ''}€${Math.abs(v).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`);
const p = (v: number | null | undefined, d = 1, signed = true) => (v == null || !Number.isFinite(v) ? '—' : `${v < 0 ? '−' : signed && v > 0 ? '+' : ''}${Math.abs(v).toFixed(d)}%`);
const tone = (v: number | null | undefined) => (v == null ? 'var(--mc-text-2)' : v > 0 ? 'var(--mc-bullish)' : v < 0 ? 'var(--mc-bearish)' : 'var(--mc-text-2)');
const dm = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Stat({ label, value, sub, color, why }: { label: string; value: ReactNode; sub?: ReactNode; color?: string; why: string }) {
  return (
    <div title={why} style={{ minWidth: 120, cursor: 'help' }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--mc-text-3)' }}>{label} <span aria-hidden style={{ color: 'var(--mc-text-4)' }}>ⓘ</span></div>
      <div style={{ fontSize: 21, fontWeight: 900, color: color || 'var(--mc-text-1)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub ? <div style={{ fontSize: 13, color: 'var(--mc-text-3)' }}>{sub}</div> : null}
    </div>
  );
}

export default function BookRisk({ positions, cashEur, usCashEur, unpriced, fx, pricesAt, stale }: {   // zzz1407
  positions: EurPos[] | null; cashEur: number; usCashEur: number; unpriced: string[];
  fx: { eurUsd: number; usdInr: number; live: boolean; asOf: string | null } | null; pricesAt: string; stale: boolean;
}) {
  const [risk, setRisk] = useState<RiskRead | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const asked = useRef('');
  const setKey = useMemo(() => (positions || []).map((x) => `${x.market}:${x.sym}`).sort().join(','), [positions]);
  useEffect(() => {
    if (!positions?.length || asked.current === setKey) return;
    // prices arrive for both markets together; one risk read per set of holdings (weights move little inside a day)
    asked.current = setKey; let alive = true; setErr(null); setRisk(undefined);   // never the old book's risk on the new book's value
    fetch('/api/v1/portfolio/home-risk', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(65_000),
      body: JSON.stringify({ holdings: positions.map((x) => ({ market: x.market, ticker: x.sym, valueLocal: x.valueLocal })) }) })
      .then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`); return j; })
      .then((j) => { if (alive) setRisk(j.risk); })
      .catch((e) => { if (alive) { setRisk(null); setErr(e?.name === 'TimeoutError' ? 'took too long' : String(e?.message || e)); } });
    return () => { alive = false; };
  }, [setKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!positions?.length) return null;
  if (!fx) return <div style={{ fontSize: 14, color: 'var(--mc-warn)', marginBottom: 10 }}>Euro total not shown: the exchange rate could not be read.</div>;
  const sum = (f: (x: EurPos) => number | null) => positions.reduce((a, x) => a + (f(x) ?? 0), 0);
  const value = sum((x) => x.valueEur), day = sum((x) => x.dayEur), prev = positions.reduce((a, x) => a + (x.dayEur != null ? x.valueEur - x.dayEur : 0), 0);
  const costed = positions.filter((x) => x.costEur != null);
  const inEur = positions.filter((x) => x.market === 'IN').reduce((a, x) => a + x.valueEur, 0), usEur = value - inEur;
  const sorted = [...positions].sort((a, b) => b.valueEur - a.valueEur);
  const top = sorted[0], topPct = (top.valueEur / value) * 100, top5 = (sorted.slice(0, 5).reduce((a, x) => a + x.valueEur, 0) / value) * 100;
  const total = value + cashEur;
  const ok = risk?.ok ? risk : null;
  const stress = ok ? stressBook({ inEur, usEur, usCashEur, beta: ok.beta }) : [];
  const worstC = ok?.contrib.filter((c) => c.riskPct > c.weightPct * 1.5 && c.riskPct >= 2).slice(0, 3) || [];
  return (
    <div data-testid="home-eur-bar" style={{ border: '1px solid var(--mc-border-2)', borderRadius: 12, padding: '10px 14px', marginBottom: 12, background: 'var(--mc-bg-2, transparent)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 28px' }}>
        <Stat label="Whole book" value={eur(total)} sub={`${eur(value)} shares${cashEur > 0 ? ` + ${eur(cashEur)} cash` : ''}`} why={`India ₹ ÷ ${(fx.eurUsd * fx.usdInr).toFixed(2)} + USA $ ÷ ${fx.eurUsd.toFixed(4)}, at today's exchange rates. Cash counted only where it is known.`} />
        <Stat label="Last move" value={eur(day, true)} color={tone(day)} sub={p(prev > 0 ? (day / prev) * 100 : null, 2)} why="Σ shares × (price − previous close), at today's exchange rate. The move of the euro itself is not in this number. India and the US can be on different days." />
        <Stat label="Gain on cost" value={eur(costed.reduce((a, x) => a + x.valueEur - x.costEur!, 0), true)} color={tone(costed.reduce((a, x) => a + x.valueEur - x.costEur!, 0))} sub="at today's rates" why="Value − purchase cost, both turned into euros at TODAY'S rate. It is not your tax gain: German tax uses the euro rate on each buy and sell day." />
        <Stat label="Split" value={`${((inEur / value) * 100).toFixed(0)}% / ${((usEur / value) * 100).toFixed(0)}%`} sub="India / USA shares" why="Share of the holdings' value by market. Nothing in it is priced in euros, so all of it carries currency risk." />
        <Stat label="Biggest name" value={p(topPct, 1, false)} color={topPct > 10 ? 'var(--mc-warn)' : undefined} sub={`${top.sym} · top 5 = ${top5.toFixed(0)}%`} why="Largest holding ÷ value of all holdings. Shown in amber above 10%." />
        {risk === undefined ? <Stat label="Risk" value="…" sub="reading a year of prices" why="Loading" /> : ok ? (
          <>
            <Stat label="Bad day (1 in 20)" value={eur(-(ok.var95Pct! / 100) * value)} color="var(--mc-warn)" sub={`${p(-ok.var95Pct!)}; when worse, ${p(-ok.cvar95Pct!)} on average`}
              why={`1-day 95% VaR by historical simulation: today's holdings and weights replayed over the last ${ok.sessions} sessions (${ok.from} to ${ok.to}), in euros. 5th percentile of the daily result; the second figure is the average of the days beyond it (CVaR). The past year may be calmer than the next one.`} />
            <Stat label="Independent bets" value={ok.bets!.toFixed(1)} sub={`from ${positions.length} holdings`} color={ok.bets! < 5 ? 'var(--mc-warn)' : undefined}
              why="Diversification ratio squared: (weighted sum of each stock's volatility ÷ volatility of the book)². 60 names that move together behave like a handful of bets." />
          </>
        ) : <Stat label="Risk" value="not shown" color="var(--mc-warn)" sub={risk?.reason || err || 'could not be read'} why="Risk is only shown when at least 80% of the book has a usable price history and the index and currency histories were read." />}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'center', marginTop: 8, fontSize: 13.5, color: 'var(--mc-text-3)' }}>
        <span style={{ color: stale ? 'var(--mc-warn)' : undefined }}>{pricesAt}{stale ? ' — not refreshing, treat as old' : ''}</span>
        <span>€1 = ${fx.eurUsd.toFixed(3)} = ₹{(fx.eurUsd * fx.usdInr).toFixed(1)}{fx.live ? '' : ' (last known rate)'}</span>
        {unpriced.length ? <span style={{ color: 'var(--mc-warn)' }}>⚠ not in these totals: {unpriced.join(', ')}</span> : null}
        {ok ? <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{ marginLeft: 'auto', border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-cyan)', borderRadius: 999, padding: '3px 12px', fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}>{open ? 'Hide risk detail' : 'What if? · riskiest names'}</button> : null}
      </div>
      {open && ok ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--mc-border-1)', fontSize: 14 }}>
          <div>
            <b style={{ color: 'var(--mc-text-1)' }}>What if?</b>
            {stress.map((s) => <div key={s.id} title={s.how} style={{ display: 'flex', gap: 10, padding: '3px 0', color: 'var(--mc-text-2)' }}><span>{s.label}</span><b style={{ marginLeft: 'auto', color: tone(s.eur), fontVariantNumeric: 'tabular-nums' }}>{eur(s.eur)} ({p((s.eur / total) * 100)})</b></div>)}
            <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 4 }}>Market shocks use each side&apos;s beta (India {ok.beta.IN?.toFixed(2) ?? '—'}, USA {ok.beta.US?.toFixed(2) ?? '—'}). In a real crash small caps usually fall more than their beta says.</div>
          </div>
          <div>
            <b style={{ color: 'var(--mc-text-1)' }}>Where the risk sits</b>
            {ok.contrib.slice(0, 6).map((c) => (
              <NavLink key={`${c.market}:${c.key}`} href={`/command-center?symbol=${encodeURIComponent(c.key)}&market=${c.market}`} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, padding: '3px 0', textDecoration: 'none', color: 'var(--mc-text-2)' }}>
                <span><b>{c.key}</b> · {c.weightPct.toFixed(1)}% of money</span><b style={{ color: c.riskPct > c.weightPct * 1.5 ? 'var(--mc-warn)' : 'var(--mc-text-1)', fontVariantNumeric: 'tabular-nums' }}>{c.riskPct.toFixed(1)}% of risk</b>
              </NavLink>
            ))}
            {worstC.length ? <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 4 }}>{worstC.map((c) => c.key).join(', ')} carr{worstC.length === 1 ? 'ies' : 'y'} much more risk than money.</div> : null}
          </div>
          <div>
            <b style={{ color: 'var(--mc-text-1)' }}>Today&apos;s holdings over the past year</b>
            <div style={{ padding: '3px 0', color: 'var(--mc-text-2)' }}>Swing: <b>{ok.volPct!.toFixed(0)}% a year</b> · deepest fall <b>{p(ok.maxDrawdownPct)}</b></div>
            {ok.worstDay ? <div style={{ padding: '3px 0', color: 'var(--mc-text-2)' }}>Worst day {dm(ok.worstDay.d)}: <b>{p(ok.worstDay.pct)}</b></div> : null}
            {ok.worstWeek ? <div style={{ padding: '3px 0', color: 'var(--mc-text-2)' }}>Worst 5 sessions to {dm(ok.worstWeek.d)}: <b>{p(ok.worstWeek.pct)}</b></div> : null}
            <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 4 }}>A replay with today&apos;s shares, not your real account result.{ok.missing.length ? ` Left out (too little history): ${ok.missing.join(', ')}.` : ''}{ok.proxied.length ? ` ${ok.proxied.length} newer listing${ok.proxied.length === 1 ? '' : 's'} use the index for the days before they traded.` : ''}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SinceLast({ changes, at }: { changes: Change[] | null; at: string | null }) {
  const [all, setAll] = useState(false);
  if (!changes || !at) return null;
  const when = new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  const C = { bad: 'var(--mc-bearish)', good: 'var(--mc-bullish)', info: 'var(--mc-text-2)' } as const;
  return (
    <div data-testid="home-since-last" style={{ fontSize: 14, color: 'var(--mc-text-3)', display: 'flex', flexWrap: 'wrap', gap: '4px 8px', alignItems: 'baseline' }}>
      <b style={{ color: 'var(--mc-text-1)' }}>Since {when}:</b>
      {changes.length === 0 ? <span>no change in market state or sell signals.</span> : (all ? changes : changes.slice(0, 6)).map((c) => <span key={c.key} style={{ border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '1px 9px', fontWeight: 700, color: C[c.tone] }}>{c.text}</span>)}
      {changes.length > 6 ? <button type="button" onClick={() => setAll((v) => !v)} style={{ border: 0, background: 'transparent', color: 'var(--mc-cyan)', cursor: 'pointer', fontSize: 14, fontWeight: 700 }}>{all ? 'fewer' : `+${changes.length - 6} more`}</button> : null}
    </div>
  );
}
