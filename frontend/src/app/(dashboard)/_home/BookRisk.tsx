'use client';
// zzz1407 — the EUR bar of the Home book: everything in euros, risk of the whole book, what-if losses and what changed since the
// last visit. Numbers come from lib/home-risk (server) and the live prices the brief already holds. No AI.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import NavLink from '@/components/NavLink';
import { bookTotals } from '@/lib/home-state';
import { stressBook, type AddRead, type ResizeRead, type RiskRead, type VarCheck } from '@/lib/home-risk';
import { AddText, readAdd } from './IdeasList';
import type { Decisions } from './useDecisions';
import type { Change } from '@/lib/home-actions';

export interface EurPos { sym: string; market: 'IN' | 'US'; valueLocal: number; valueEur: number; dayEur: number | null; costEur: number | null; qty?: number }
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

/** zzz1428 — what Home keeps of the risk read (offline page, ⌘K answers, briefing). */
export interface HomeRisk { scope: 'BOTH' | 'IN' | 'US'; badDayEur: number; bets: number | null; top: Array<{ m: 'IN' | 'US'; sym: string; riskPct: number; weightPct: number }> }

export default function BookRisk({ scope, onRisk, openRisk, positions, cashEur, usCashEur, unpriced, fx, pricesAt, stale, euro, usEuro }: {   // zzz1407
  scope: 'BOTH' | 'IN' | 'US'; onRisk?: (r: HomeRisk | null) => void; openRisk?: boolean;
  positions: EurPos[] | null; cashEur: number; usCashEur: number; unpriced: string[];
  fx: { eurUsd: number; usdInr: number; live: boolean; asOf: string | null } | null; pricesAt: string; stale: boolean; euro?: Decisions['euro']; usEuro?: Decisions['euro'];
}) {
  const [risk, setRisk] = useState<RiskRead | null | undefined>(undefined);
  const [check, setCheck] = useState<VarCheck | null>(null);   // zzz1416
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
      .then((j) => { if (alive) { setRisk(j.risk); setCheck(j.check ?? null); } })
      .catch((e) => { if (alive) { setRisk(null); setErr(e?.name === 'TimeoutError' ? 'took too long' : String(e?.message || e)); } });
    return () => { alive = false; };
  }, [setKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  const box = useRef<HTMLDivElement>(null);
  const plain = check?.ok === false && check.scaled && check.scaled.worse <= 20 * (check.days / 250) ? check.scaled.varPct : risk?.ok ? risk.var95Pct : null;
  const shareValue = useMemo(() => (positions || []).reduce((a, x) => a + x.valueEur, 0), [positions]);
  const badDay = plain != null ? Math.round((plain / 100) * shareValue) : null;
  useEffect(() => {
    onRisk?.(risk?.ok && badDay != null && fx ? { scope, badDayEur: badDay, bets: risk.bets, top: risk.contrib.slice(0, 5).map((c) => ({ m: c.market, sym: c.key, riskPct: c.riskPct, weightPct: c.weightPct })) } : null);
  }, [risk, badDay, scope]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openRisk && risk?.ok) { setOpen(true); box.current?.scrollIntoView({ block: 'center' }); } }, [openRisk, risk]);

  if (!positions?.length) return null;
  if (!fx) return <div style={{ fontSize: 14, color: 'var(--mc-warn)', marginBottom: 10 }}>Euro total not shown: the exchange rate could not be read.</div>;
  const { value, day, dayPct } = bookTotals(positions, cashEur);
  const costed = positions.filter((x) => x.costEur != null);
  const inEur = positions.filter((x) => x.market === 'IN').reduce((a, x) => a + x.valueEur, 0), usEur = value - inEur;
  const sorted = [...positions].sort((a, b) => b.valueEur - a.valueEur);
  const top = sorted[0], topPct = (top.valueEur / value) * 100, top5 = (sorted.slice(0, 5).reduce((a, x) => a + x.valueEur, 0) / value) * 100;
  const total = value + cashEur;
  // zzz1416 / 1422 — cost at the euro rate of each buy day, only where the trades on file hold the same number of shares
  const dated = costed.map((x) => { const e = x.market === 'IN' ? euro : usEuro, g = e?.by[x.sym]; return g && x.qty && Math.abs((e!.qty[x.sym] ?? 0) / x.qty - 1) < 0.01 ? { x, buy: g.costEur } : null; });
  const inCosted = costed.filter((x) => x.market === 'IN').length, hits = dated.filter((y): y is { x: EurPos; buy: number } => !!y);
  const fxPart = hits.reduce((a, y) => a + y.x.costEur! - y.buy, 0), inHits = hits.filter((y) => y.x.market === 'IN').length, usHits = hits.length - inHits, usCosted = costed.length - inCosted, useDated = hits.length > 0 && inHits >= inCosted * 0.8;
  const gainNow = costed.reduce((a, x) => a + x.valueEur - x.costEur!, 0), gain = useDated ? gainNow + fxPart : gainNow;
  const ok = risk?.ok ? risk : null;
  // zzz1416 — over 20 worse days in 250 = the plain number was too low: show the one scaled to today's volatility, if that one held
  const scaled = !!check && !check.ok && !!check.scaled && check.scaled.worse <= 20 * (check.days / 250), badPct = ok ? (scaled ? check!.scaled!.varPct : ok.var95Pct!) : 0;
  const stress = ok ? stressBook({ inEur, usEur, usCashEur, beta: ok.beta }) : [];
  const worstC = ok?.contrib.filter((c) => c.riskPct > c.weightPct * 1.5 && c.riskPct >= 2).slice(0, 3) || [];
  return (
    <div ref={box} data-testid="home-eur-bar" style={{ border: '1px solid var(--mc-border-2)', borderRadius: 12, padding: '10px 14px', marginBottom: 12, background: 'var(--mc-bg-2, transparent)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 28px' }}>
        <Stat label="Whole book" value={eur(total)} sub={`${eur(value)} shares${cashEur > 0 ? ` + ${eur(cashEur)} cash` : ''}`} why={`India ₹ ÷ ${(fx.eurUsd * fx.usdInr).toFixed(2)} + USA $ ÷ ${fx.eurUsd.toFixed(4)}, at today's exchange rates. Cash counted only where it is known.`} />
        <Stat label="Last move" value={eur(day, true)} color={tone(day)} sub={p(dayPct, 2)} why="Σ shares × (price − previous close), at today's exchange rate. The move of the euro itself is not in this number. India and the US can be on different days." />
        <Stat label="Gain on cost" value={eur(gain, true)} color={tone(gain)} sub={useDated ? <>shares {eur(gainNow, true)} · {usHits ? 'currency' : 'rupee'} {eur(fxPart, true)}</> : "at today's rates"}
          why={useDated ? `Value − purchase cost. ${[inCosted ? `${inHits} of ${inCosted} India` : '', usCosted ? `${usHits} of ${usCosted} US` : ''].filter(Boolean).join(' and ')} holdings: cost at the euro rate of each buy day (oldest shares sold first). "${usHits ? 'Currency' : 'Rupee'}" is what the exchange rates alone did. The rest use today's rate${usCosted && !usHits ? ': the US holdings have no buy dates until an IBKR statement with trades is read (US Portfolio Book, Manage tab)' : ''}. A guide, not a tax figure.` : "Value − purchase cost, both turned into euros at TODAY'S rate. It is not your tax gain: German tax uses the euro rate on each buy and sell day."} />
        <Stat label="Split" value={`${((inEur / value) * 100).toFixed(0)}% / ${((usEur / value) * 100).toFixed(0)}%`} sub="India / USA shares" why="Share of the holdings' value by market. Nothing in it is priced in euros, so all of it carries currency risk." />
        <Stat label="Biggest name" value={p(topPct, 1, false)} color={topPct > 10 ? 'var(--mc-warn)' : undefined} sub={`${top.sym} · top 5 = ${top5.toFixed(0)}%`} why="Largest holding ÷ value of all holdings. Shown in amber above 10%." />
        {risk === undefined ? <Stat label="Risk" value="…" sub="reading a year of prices" why="Loading" /> : ok ? (
          <>
            <Stat label="Bad day (1 in 20)" value={eur(-(badPct / 100) * value)} color="var(--mc-warn)" sub={<>{p(-badPct)}; when worse, {p(-ok.cvar95Pct!)} on average{check ? <span style={{ display: 'block', color: check.ok ? undefined : 'var(--mc-warn)' }}>check: {check.worse} worse days of {check.days} ({Math.round(check.expected)} expected){check.ok ? '' : scaled ? ' — too low, so scaled to today’s swings' : ' — number is too low'}</span> : null}</>}
              why={`1-day 95% VaR by historical simulation: today's holdings and weights replayed over the last ${ok.sessions} sessions (${ok.from} to ${ok.to}), in euros. 5th percentile of the daily result; the second figure is the average of the days beyond it (CVaR). The past year may be calmer than the next one.${check ? ` Checked on each of the last ${check.days} sessions with the number known the evening before (today's holdings): ${check.worse} days were worse, ${check.expected.toFixed(0)} expected; chance of that by luck ${(check.pValue * 100).toFixed(0)}%.` : ''}`} />
            <Stat label="Independent bets" value={ok.bets!.toFixed(1)} sub={`from ${positions.length} holdings`} color={ok.bets! < 5 ? 'var(--mc-warn)' : undefined}
              why="Diversification ratio squared: (weighted sum of each stock's volatility ÷ volatility of the book)². 60 names that move together behave like a handful of bets." />
          </>
        ) : <Stat label="Risk" value="not shown" color="var(--mc-warn)" sub={risk?.reason || err || 'could not be read'} why="Risk is only shown when at least 80% of the book has a usable price history and the index and currency histories were read." />}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'center', marginTop: 8, fontSize: 13.5, color: 'var(--mc-text-3)' }}>
        <span style={{ color: stale ? 'var(--mc-warn)' : undefined }}>{pricesAt}{stale ? ' — not refreshing, treat as old' : ''}</span>
        <span>€1 = ${fx.eurUsd.toFixed(3)} = ₹{(fx.eurUsd * fx.usdInr).toFixed(1)}{fx.live ? '' : ' (last known rate)'}</span>
        {unpriced.length ? <span style={{ color: 'var(--mc-warn)' }}>⚠ not in these totals: {unpriced.join(', ')}</span> : null}
        {ok ? <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{ marginLeft: 'auto', border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-cyan)', borderRadius: 999, padding: '3px 12px', fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}>{open ? 'Hide risk detail' : 'What if? · resize a holding · test a buy · riskiest names'}</button> : null}
      </div>
      {open && ok ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--mc-border-1)', fontSize: 14 }}>
          <div>
            <b style={{ color: 'var(--mc-text-1)' }}>What if?</b>
            {stress.map((s) => <div key={s.id} title={s.how} style={{ display: 'flex', gap: 10, padding: '3px 0', color: 'var(--mc-text-2)' }}><span>{s.label}</span><b style={{ marginLeft: 'auto', color: tone(s.eur), fontVariantNumeric: 'tabular-nums' }}>{eur(s.eur)} ({p((s.eur / total) * 100)})</b></div>)}
            <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 4 }}>Market shocks use each side&apos;s beta (India {ok.beta.IN?.toFixed(2) ?? '—'}, USA {ok.beta.US?.toFixed(2) ?? '—'}). In a real crash small caps usually fall more than their beta says.</div>
          </div>
          <Resize positions={positions} first={ok.contrib[0] ? `${ok.contrib[0].market}:${ok.contrib[0].key}` : ''} />
          <TestBuy positions={positions} />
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

/** zzz1428 — drag a holding smaller or bigger and see the bad day of the whole book move with it (one read, then instant). */
function Resize({ positions, first }: { positions: EurPos[]; first: string }) {
  const list = useMemo(() => [...positions].sort((a, b) => b.valueEur - a.valueEur), [positions]);
  const [pick, setPick] = useState(first), [size, setSize] = useState(100);
  const [r, setR] = useState<ResizeRead | string | null>(null);
  const key = list.some((x) => `${x.market}:${x.sym}` === pick) ? pick : list[0] ? `${list[0].market}:${list[0].sym}` : '';
  const holdings = useRef(positions); holdings.current = positions;
  useEffect(() => {
    if (!key) return; let alive = true; setR(null); setSize(100);
    fetch('/api/v1/portfolio/home-risk', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(65_000), body: JSON.stringify({ holdings: holdings.current.map((x) => ({ market: x.market, ticker: x.sym, valueLocal: x.valueLocal })), resize: key }) })
      .then(async (x) => { const j = await x.json().catch(() => null); if (!x.ok || !j?.ok) throw new Error(j?.error || `HTTP ${x.status}`); if (alive) setR(j.resize ?? 'Not enough price history for this name.'); })
      .catch((e) => { if (alive) setR(`Could not be read (${String(e?.message || e)})`); });
    return () => { alive = false; };
  }, [key]);
  const c = r && typeof r !== 'string' ? r : null, at = c?.curve.find((x) => x.pct === size), d = at && c ? at.eur - c.baseEur : 0, cash = c ? c.valueEur * (1 - size / 100) : 0;
  const f = { fontSize: 14, padding: '3px 8px', borderRadius: 8, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)' } as const;
  return (
    <div data-testid="home-resize">
      <b style={{ color: 'var(--mc-text-1)' }}>Resize a holding</b>
      <div style={{ margin: '4px 0' }}><select aria-label="Holding" value={key} onChange={(e) => setPick(e.target.value)} style={{ ...f, maxWidth: '100%' }}>{list.map((x) => <option key={`${x.market}:${x.sym}`} value={`${x.market}:${x.sym}`}>{x.sym} · {eur(x.valueEur)}</option>)}</select></div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="range" aria-label="New size in percent of today" min={0} max={200} step={5} value={size} disabled={!c} onChange={(e) => setSize(Number(e.target.value))} style={{ flex: 1 }} /><b style={{ minWidth: 48, textAlign: 'right' }}>{size}%</b></label>
      <div aria-live="polite" style={{ marginTop: 4, color: 'var(--mc-text-3)' }}>{typeof r === 'string' ? r : !c || !at ? 'Reading a year of prices…' : <>
        <div style={{ color: 'var(--mc-text-2)' }}>Average bad day <b>{eur(-c.baseEur)}</b> → <b style={{ color: d < -0.5 ? 'var(--mc-bullish)' : d > 0.5 ? 'var(--mc-warn)' : undefined }}>{eur(-at.eur)}</b> {Math.abs(d) >= 0.5 ? `(${eur(Math.abs(d))} ${d < 0 ? 'less' : 'more'} lost)` : ''}</div>
        <div style={{ fontSize: 13, color: 'var(--mc-text-4)' }} title="The same past year replayed with this one holding at the new size (average of the worst 5% of days). Only this holding changes; tax and fees are not in it.">{size === 100 ? 'Drag to sell part of it or add to it.' : size < 100 ? `Sells ${eur(cash)}, kept as cash.` : `Buys ${eur(-cash)} with cash.`}</div></>}</div>
    </div>
  );
}

/** zzz1416 — what would buying this add to a bad day of the whole book? */
function TestBuy({ positions }: { positions: EurPos[] }) {
  const [t, setT] = useState(''), [m, setM] = useState<'IN' | 'US'>('IN'), [amt, setAmt] = useState(1000);
  const [r, setR] = useState<{ a: AddRead; amt: number } | string | null>(null); const run = useRef(0);
  const ask = (amount: number) => { const s = t.trim().toUpperCase(); if (!s) { setR('Enter a ticker'); return; } const me = ++run.current; setR('Reading its prices…');
    readAdd(positions, [`${m}:${s}`], amount).then((x) => { if (me === run.current) setR(x[0] ? { a: x[0], amt: amount } : 'Not a known ticker'); }).catch((e) => { if (me === run.current) setR(`Could not be read (${String(e?.message || e)})`); }); };
  const f = { fontSize: 14, padding: '3px 8px', borderRadius: 8, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)' } as const;
  return (
    <form onSubmit={(e) => { e.preventDefault(); ask(amt); }} data-testid="home-test-buy">
      <b style={{ color: 'var(--mc-text-1)' }}>Test a buy</b>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '4px 0' }}>
        <input aria-label="Ticker" placeholder="Ticker" value={t} onChange={(e) => setT(e.target.value)} style={{ ...f, width: 110 }} />
        <select aria-label="Market" value={m} onChange={(e) => setM(e.target.value as 'IN' | 'US')} style={f}><option value="IN">India</option><option value="US">USA</option></select>
        <button type="submit" style={{ ...f, color: 'var(--mc-cyan)', fontWeight: 700, cursor: 'pointer' }}>Check</button>
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="range" aria-label="Amount in euros" min={250} max={10000} step={250} value={amt} onChange={(e) => setAmt(Number(e.target.value))} onPointerUp={() => { if (r && typeof r !== 'string') ask(amt); }} onKeyUp={() => { if (r && typeof r !== 'string') ask(amt); }} style={{ flex: 1 }} /><b style={{ minWidth: 60, textAlign: 'right' }}>{eur(amt)}</b></label>
      <div aria-live="polite" style={{ marginTop: 4, color: 'var(--mc-text-3)' }}>{typeof r === 'string' ? r : r ? <AddText a={r.a} amount={r.amt} /> : 'Shows what new money in one name adds to the average loss on the worst 1 day in 20.'}</div>
    </form>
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
