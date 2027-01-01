'use client';
// zzz1431 — Command Center control panel: the whole book on one screen (India + USA, in euros). Holdings and prices are read with Home's own
// code (_home/book-read), risk with Home's own engine (lib/home-risk), so the figures are the same on both pages.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { eurPositions, readIndia, readQuotes, readUs, usDroppedNow, type EurHolding, type Held, type Px } from '@/app/(dashboard)/_home/book-read';
import { BuyResult } from '@/components/portfolio/BuyCheck';
import type { BuyCheck } from '@/lib/buy-check';
import { readChecks } from '@/lib/buy-check-client';
import { stressBook, type Mk, type RiskRead, type VarCheck } from '@/lib/home-risk';
import { ageDays, exposure, LIMITS, mbLabel, NO_SECTOR, sizeOf, style, topMultibaggers, type CardItem, type CardState, type MbLite, type MbTop, type SnapRow } from '@/lib/command-center/control';
import { ModuleCard } from './ModuleCard';

type Fx = { eurUsd: number; usdInr: number; live: boolean; asOf: string | null };
type Snap = { by: Map<string, SnapRow>; at: Record<Mk, string | null> };
type Together = { avg: number | null; pairs: Array<{ a: string; am: Mk; b: string; bm: Mk; corr: number; weightPct: number }> };
const LOAD: CardState = { s: 'loading' }, bad = (e: unknown): CardState => ({ s: 'error', error: (e as Error)?.name === 'TimeoutError' ? 'it took too long' : String((e as Error)?.message || e).slice(0, 120) });
const eur = (v: number, signed = false) => `${v < 0 ? '−' : signed && v > 0 ? '+' : ''}€${Math.abs(v).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
const pc = (v: number, d = 0) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`;
const chart = (m: Mk, t: string) => `/charts?t=${encodeURIComponent(t)}&m=${m}`;
const getJson = async (url: string, init: RequestInit = {}, ms = 25_000) => { const r = await fetch(url, { signal: AbortSignal.timeout(ms), ...init }), j = await r.json().catch(() => null); if (!r.ok || !j || j.ok === false) throw new Error(j?.error || `HTTP ${r.status}`); return j; };

export default function ControlPanel() {
  const [turn, setTurn] = useState(0), again = useCallback(() => setTurn((n) => n + 1), []);
  const [held, setHeld] = useState<Held[] | null>(null), [usFailed, setUsFailed] = useState(false), [dropped, setDropped] = useState<string[]>([]), [px, setPx] = useState<{ m: Map<string, Px>; at: string } | null>(null), [fx, setFx] = useState<Fx | null | undefined>(undefined), [snap, setSnap] = useState<Snap | string | null>(null);
  const [risk, setRisk] = useState<{ risk: RiskRead; check: VarCheck | null; together?: Together } | string | null>(null), [alerts, setAlerts] = useState<CardState>(LOAD), [mb, setMb] = useState<CardState>(LOAD);

  useEffect(() => {
    let on = true; setPx(null); setSnap(null); setRisk(null); setFx(undefined);
    (async () => {
      const [india, us] = await Promise.all([readIndia(),readUs()]), all = [...(india ?? []), ...(us ?? [])]; if (!on) return; setUsFailed(us === null || india === null); setDropped(usDroppedNow()); setHeld(all);
      void getJson('/api/v1/fx', {}, 12_000).then((j) => on && setFx(typeof j.eurUsd === 'number' && typeof j.usdInr === 'number' ? j : null)).catch(() => on && setFx(null));
      // zzz1477 — a slow price call must not hold every card: the last closes are shown first, live prices follow once they are there
      const syms = (m: Mk) => all.filter((h) => h.market === m).map((h) => h.sym), map = new Map<string, Px>();
      const prices = (ms: readonly Mk[]) => Promise.all(ms.map(async (m) => { if (syms(m).length) for (const [k, v] of await readQuotes(m, syms(m))) map.set(`${m}:${k}`, v); })).then(() => on && setPx({ m: new Map(map), at: new Date().toISOString() }));
      void prices(['IN', 'US']).then(() => { if (on && [...map].filter(([k, q]) => k.startsWith('IN:') && q.close).length > syms('IN').length / 2) setTimeout(() => { if (on) void prices(['IN']); }, 30_000); });
      void Promise.all((['IN', 'US'] as const).map(async (m) => (syms(m).length ? { m, j: await getJson(`/api/v1/stock-screener?market=${m}&tickers=${encodeURIComponent(syms(m).join(','))}`) } : null))).then((rs) => {
        if (!on) return; const by = new Map<string, SnapRow>(), at: Snap['at'] = { IN: null, US: null }; for (const r of rs) if (r) { at[r.m] = r.j.builtAt ?? null; for (const x of r.j.rows || []) by.set(`${r.m}:${String(x.t).toUpperCase()}`, x); } setSnap({ by, at });
      }).catch((e) => on && setSnap(String(e?.message || e)));
    })();
    return () => { on = false; };
  }, [turn]);

  const pos = useMemo<EurHolding[] | null>(() => (held && px && fx ? eurPositions(held, px.m, fx) : null), [held, px, fx]);
  const sig = pos?.map((p) => `${p.market}:${p.sym}`).sort().join(',') ?? '';
  useEffect(() => {
    if (!pos?.length) return; let on = true; setRisk(null);
    getJson('/api/v1/portfolio/home-risk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairs: true, holdings: pos.map((p) => ({ market: p.market, ticker: p.sym, valueLocal: p.valueLocal })) }) }, 65_000).then((j) => on && setRisk(j)).catch((e) => { const s = bad(e); if (on) setRisk(s.s === 'error' ? s.error : 'unknown'); });
    return () => { on = false; };
    // one read per set of holdings; prices moving inside a day do not change it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, turn]);
  useEffect(() => {
    let on = true; setAlerts(LOAD); setMb(LOAD);
    Promise.all([getJson('/api/v1/price-alerts'), getJson('/api/v1/price-alerts?view=events&days=7&limit=100')]).then(([a, e]) => {
      if (!on) return; const live = (a.alerts || []).filter((x: any) => x.status === 'active').length, ev: any[] = e.events || [], ran = a.lastRun?.finishedAt || a.lastRun?.at || null;
      if (!live && !ev.length) return setAlerts({ s: 'empty', text: 'No alert is set. Set one from a chart or on the alerts page.' });
      setAlerts({ s: 'ok', data: { headline: `${ev.length} fired in 7 days`, sub: `${live} active${a.unread ? `, ${a.unread} not read` : ''}`, tone: a.unread ? 'warn' : undefined, asOf: ran || ev[0]?.firedAt || new Date().toISOString(), confidence: 'High', why: 'Read from your saved alerts and the record of fired ones.',
        top: ev.slice(0, 3).map((x) => ({ label: `${x.ticker} · ${x.condition}`, value: x.changePct != null ? `${x.changePct > 0 ? '+' : ''}${Number(x.changePct).toFixed(1)}%` : '', tone: x.changePct > 0 ? 'good' : x.changePct < 0 ? 'bad' : undefined, href: chart(x.market === 'US' ? 'US' : 'IN', x.ticker) })) } });
    }).catch((e) => on && setAlerts(bad(e)));
    readMultibagger().then((s) => on && setMb(s)).catch((e) => on && setMb(bad(e)));
    return () => { on = false; };
  }, [turn]);

  const waiting = !held || !px || fx === undefined, none: CardState | null = waiting ? LOAD : fx === null ? { s: 'error', error: 'the euro exchange rate is missing' } : !held.length ? (usFailed ? { s: 'error', error: 'holdings could not be verified' } : { s: 'empty', text: 'No holdings found on this device. Open Portfolio Book once, then come back.' }) : !pos?.length ? { s: 'error', error: 'no holding has a price right now' } : null;
  const rows = snap && typeof snap !== 'string' ? snap : null, rowOf = (p: { market: Mk; sym: string }) => rows?.by.get(`${p.market}:${p.sym}`) ?? null;
  const x = pos?.length ? exposure(pos, rowOf) : null, priced = pos?.length ?? 0, left = (held?.length ?? 0) - priced;
  const snapAt = rows ? ([rows.at.IN, rows.at.US].filter(Boolean) as string[]).sort()[0] ?? null : null;
  const gap = [left > 0 ? `${left} without a price are left out.` : '', usFailed ? 'A portfolio could not be read. Its positions are excluded.' : '', dropped.length ? `Not counted: ${dropped.join(', ')}.` : ''].filter(Boolean).join(' ') || undefined;
  const closes = held && px ? held.filter((h) => px.m.get(`${h.market}:${h.sym}`)?.close).length : 0, day = pos?.reduce((a, p) => a + (p.dayEur ?? 0), 0) ?? 0, whole: 'High' | 'Medium' | 'Low' = usFailed ? 'Low' : left > 0 || !fx?.live ? 'Medium' : 'High';

  const book: CardState = none ?? { s: 'ok', data: { headline: eur(x!.total), sub: `${priced} holdings · last move ${eur(day, true)}`, asOf: px!.at, confidence: whole, why: 'Shares × last price, at today’s exchange rate. Cash is not in it.', note: [closes ? `${closes} at the last close in our data.` : '', gap].filter(Boolean).join(' ') || undefined,
    top: x!.names.slice(0, 3).map((n) => { const [m, t] = n.label.split(':') as [Mk, string]; return { label: t, value: `${eur(n.eur)} · ${pc(n.pct, 1)}`, share: n.pct, tone: n.pct > LIMITS.name ? 'warn' : undefined, href: chart(m, t) }; }) } };
  const spread: CardState = none ?? (typeof snap === 'string' ? { s: 'error', error: snap } : !rows ? LOAD : (() => {
    const s = x!.sector.filter((i) => i.label !== NO_SECTOR), big = s[0], us = x!.market.find((m) => m.label === 'USA')?.pct ?? 0, small = x!.size.find((m) => m.label === 'Small and mid')?.pct ?? 0;
    if (!big) return { s: 'error', error: 'no sector is known for these holdings' } as CardState;
    return { s: 'ok', data: { headline: `${pc(big.pct)} in ${big.label}`, sub: `India ${pc(100 - us)}, USA ${pc(us)} · small and mid ${pc(small)}`, tone: big.pct > LIMITS.sector ? 'warn' : undefined, asOf: snapAt, confidence: x!.knownPct >= 90 ? 'High' : x!.knownPct >= 70 ? 'Medium' : 'Low',
      why: `Sector known for ${pc(x!.knownPct)} of the money. India uses the finer industry name, so its groups are smaller.`, top: s.slice(0, 3).map((i) => ({ label: `${i.label} (${i.n})`, value: pc(i.pct), share: i.pct, tone: i.pct > LIMITS.sector ? 'warn' : undefined })),
      note: `Currency: ${x!.currency.map((c) => `${c.label} ${pc(c.pct)}`).join(', ')}. Counted by weight, the book behaves like ${x!.effective.toFixed(0)} equal holdings.` } } as CardState;
  })());
  const R = risk && typeof risk !== 'string' ? risk : null, riskWait: CardState | null = none ?? (risk === null ? LOAD : typeof risk === 'string' ? { s: 'error', error: risk } : !R!.risk.ok ? { s: 'error', error: R!.risk.reason || 'not enough price history' } : null);
  const inEur = x?.market.find((m) => m.label === 'India')?.eur ?? 0, usEur = x?.market.find((m) => m.label === 'USA')?.eur ?? 0;
  const sure = R?.risk.ok ? (R.check && !R.check.ok ? 'Low' : R.risk.coveragePct >= 95 ? 'High' : 'Medium') as 'High' | 'Medium' | 'Low' : 'Low';
  // the same choice as Home: when the plain number failed its own check and the one scaled to today's swings held, that one is shown
  const c = R?.check, scaled = !!c && !c.ok && !!c.scaled && c.scaled.worse <= 20 * (c.days / 250), badPct = scaled ? c!.scaled!.varPct : R?.risk.var95Pct ?? 0;
  const danger: CardState = riskWait ?? { s: 'ok', data: { headline: `${eur(-(badPct / 100) * x!.total)} on a bad day`, sub: `1 day in 20 is worse; then ${pc(-(R!.risk.cvar95Pct ?? 0), 1)} on average`, tone: 'warn', asOf: R!.risk.to, confidence: sure,
    why: `VaR 95% and CVaR: today’s holdings replayed over the last ${R!.risk.sessions} sessions, in euros.${c ? ` Check: ${c.worse} worse days of ${c.days}, about ${Math.round(c.expected)} expected.` : ''}`,
    top: [{ label: 'Deepest fall in the past year', value: pc(R!.risk.maxDrawdownPct ?? 0, 1), tone: 'bad' }, ...stressBook({ inEur, usEur, usCashEur: 0, beta: R!.risk.beta }).filter((s) => s.id === 'in10' || s.id === 'us10').map((s): CardItem => ({ label: `If ${s.label}`, value: eur(s.eur), tone: 'bad' }))],
    note: `Most risk: ${R!.risk.contrib.slice(0, 3).map((k) => `${k.key} ${pc(k.riskPct)} (${pc(k.weightPct)} of money)`).join(', ')}.` } };
  const T = R?.together, moves: CardState = riskWait ?? (!T?.pairs.length ? { s: 'empty', text: 'At least two holdings with price history are needed.' } : { s: 'ok', data: { headline: `${R!.risk.bets?.toFixed(1) ?? '—'} independent bets`, sub: `from ${priced} holdings · average link ${T.avg?.toFixed(2)}`, tone: (R!.risk.bets ?? 9) < 5 ? 'warn' : undefined, asOf: R!.risk.to, confidence: sure,
    why: 'Correlation of two-day moves in euros over one year: 1 = always together, 0 = no link. Fewer independent bets mean the names fall together.', top: T.pairs.slice(0, 3).map((p) => ({ label: `${p.a} and ${p.b}`, value: p.corr.toFixed(2), tone: p.corr >= 0.7 ? 'warn' : undefined, href: chart(p.am, p.a) })) } });
  const S = pos && rows ? style(pos, rowOf) : [], by = (id: string) => S.find((l) => l.id === id), st = by('strength');
  const tilt: CardState = none ?? (typeof snap === 'string' ? { s: 'error', error: snap } : !rows ? LOAD : !S.some((l) => l.value != null) ? { s: 'error', error: 'figures are known for less than 60% of the money' } : { s: 'ok', data: { headline: st?.value != null ? `Strength ${Math.round(st.value)} of 99` : 'Strength not known', sub: R?.risk.ok ? `Beta: ${[R.risk.beta.IN != null ? `India ${R.risk.beta.IN.toFixed(2)}` : '', R.risk.beta.US != null ? `USA ${R.risk.beta.US.toFixed(2)}` : ''].filter(Boolean).join(', ')}` : undefined, asOf: snapAt,
    confidence: Math.min(...S.map((l) => l.knownPct)) >= 80 ? 'High' : 'Medium', why: 'Averages weighted by money. Beta: how much the holdings move when their index moves 1%.',
    top: (['stage4', 'loss', 'accounts'] as const).map((id) => by(id)!).filter((l) => l.value != null).map((l) => ({ label: l.label, value: pc(l.value!), share: l.value!, tone: l.value! > 20 ? 'warn' : undefined })),
    note: [by('stage2')?.value != null ? `${pc(by('stage2')!.value!)} of the money is in Stage 2 (rising).` : '', by('growth')?.value != null ? `Average sales growth ${pc(by('growth')!.value!)}.` : ''].filter(Boolean).join(' ') || undefined } });

  return (
    <div data-testid="cc-control" style={{ padding: '10px 12px 24px', color: 'var(--mc-text-1)' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 10 }}>
        <h1 style={{ fontSize: 18, fontWeight: 900, margin: 0 }}>My book at a glance</h1>
        <span style={{ fontSize: 13, color: 'var(--mc-text-3)' }}>India and USA together, in euros. Research help, not financial advice.</span>
        <button type="button" onClick={again} style={{ marginLeft: 'auto', border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-cyan)', borderRadius: 6, padding: '5px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Refresh</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,310px),1fr))', gap: 12, alignItems: 'stretch' }}>
        <ModuleCard id="book" title="Holdings" state={book} href="/portfolio" linkText="Portfolio Book" onRetry={again} />
        <ModuleCard id="spread" title="Where the money sits" state={spread} href="/portfolio" linkText="Portfolio Book" onRetry={again} />
        <ModuleCard id="risk" title="Risk" state={danger} href="/?show=risk" linkText="Risk details" onRetry={again} />
        <ModuleCard id="together" title="Moves together" state={moves} href="/?show=risk" linkText="Test a change" onRetry={again} />
        <ModuleCard id="style" title="Style of the book" state={tilt} href="/risk" linkText="Risk page" onRetry={again} />
        <ModuleCard id="alerts" title="Price alerts" state={alerts} href="/price-alerts" linkText="All alerts" onRetry={again} />
        <ModuleCard id="multibagger" title="Multibagger list" state={mb} href="/multibagger" linkText="Full ranking" onRetry={again} />
        {pos?.length && fx ? <Sizing pos={pos} fx={fx} total={x!.total} /> : null}
      </div>
    </div>
  );
}

/** zzz1477 — the list the site grades itself every night (small and mid caps). Null until it is there; then his uploaded lists are read. */
async function readNightly(): Promise<CardState | null> {
  const [IN, US] = (await Promise.all((['IN', 'USA'] as const).map((k) => getJson(`/api/v1/multibagger/snapshot?top=1&market=${k}`).catch(() => null)))).map((j) => (j?.top?.rows?.length ? j.top as MbTop & { at: string } : null));
  if (!IN || !US) return null;
  const at = [IN.at, US.at].sort()[0], old = ageDays(at) ?? 99; if (old > LIMITS.stale) return null;
  const top = [IN.rows[0], US.rows[0], [IN.rows[1], US.rows[1]].filter(Boolean).sort((p, q) => q.score - p.score)[0]].filter(Boolean);
  return { s: 'ok', data: { headline: [IN.rows[0], US.rows[0]].map(mbLabel).join(' and '), sub: `First of ${IN.n} in India and of ${US.n} in the USA (small and mid caps)`, asOf: at, confidence: 'Medium', why: 'Our own lists, graded every night with the rules of the Multibagger page. India and USA scores use different rules, so do not compare them. In our test the grade avoided losers; it did not find the big winners.',
    top: top.map((r) => ({ label: `${mbLabel(r)} · ${r.market === 'IN' ? 'India' : 'USA'}${r.grade ? ` · ${r.grade}` : ''}`, value: String(Math.round(r.score)), href: chart(r.market, r.sym) })) } };
}
/** The two uploaded Multibagger lists, newest saved copy on the server (the same on phone and computer), scored again with the page's own rules. */
async function readMultibagger(): Promise<CardState> {
  const own = await readNightly(); if (own) return own;
  const got = await Promise.all((['IN', 'USA'] as const).map((k) => getJson(`/api/v1/multibagger/snapshot?latest=1&market=${k}`)));
  const [IN, US] = got.map((j) => { try { const r = JSON.parse(j.snapshot || '[]'); return Array.isArray(r) ? r : []; } catch { return []; } });
  if (!IN.length && !US.length) return { s: 'empty', text: 'No list saved yet. Load one on the Multibagger page and it appears here.' };
  const [a, b] = await Promise.all([import('@/lib/multibagger-india-scoring'), import('@/lib/multibagger-usa-scoring')]);
  const again = <T,>(r: T, f: (r: T) => any) => { try { return f(r); } catch { return r; } };
  const ind = topMultibaggers(a.applyForcedRanking(IN.map((r) => again(r, a.scoreExcelRow as any)).sort((p: any, q: any) => q.score - p.score) as any), 'IN'), usa = topMultibaggers(b.applyUSARanking(US.map((r) => again(r, b.scoreUSARow as any)).sort((p: any, q: any) => q.score - p.score) as any), 'US');
  const pickTop: MbLite[] = ind.length && usa.length ? [ind[0], usa[0], [ind[1], usa[1]].filter(Boolean).sort((p, q) => q.score - p.score)[0]].filter(Boolean) : (ind.length ? ind : usa).slice(0, 3);
  if (!pickTop.length) return { s: 'empty', text: 'No small or mid cap with a known market value in the saved lists.' };
  const dates = got.filter((j, i) => (i ? US : IN).length && j.updatedAt).map((j) => new Date(j.updatedAt).toISOString()).sort(), old = ageDays(dates[0] ?? null);
  const stale = old != null && old > LIMITS.stale;
  return { s: 'ok', data: { headline: [ind[0], usa[0]].filter(Boolean).map(mbLabel).join(' and '), sub: `First of ${[ind.length ? `${ind.length} in India` : '', usa.length ? `${usa.length} in the USA` : ''].filter(Boolean).join(' and of ')} (small and mid caps)`, asOf: dates[0] ?? null, confidence: stale || old == null ? 'Low' : 'Medium', why: 'Your uploaded lists, scored with the rules of the Multibagger page. India and USA scores use different rules, so do not compare them. Not tested against later prices.',
    top: pickTop.map((r) => ({ label: `${mbLabel(r)} · ${r.market === 'IN' ? 'India' : 'USA'}${r.grade ? ` · ${r.grade}` : ''}`, value: String(Math.round(r.score)), href: chart(r.market, r.sym) })), note: stale ? `The older list is ${old} days old. Load a new file before you use this ranking.` : undefined } };
}

/** Shares for a chosen loss, and what the position does to a bad day of the whole book. */
function Sizing({ pos, fx, total }: { pos: EurHolding[]; fx: Fx; total: number }) {
  const [t, setT] = useState(''), [m, setM] = useState<Mk>('IN'), [entry, setEntry] = useState(''), [stop, setStop] = useState(''), [riskPct, setRiskPct] = useState('0.5'), [adv, setAdv] = useState<number | null>(null), [msg, setMsg] = useState(''), [add, setAdd] = useState<BuyCheck | null>(null);
  const perEur = m === 'US' ? fx.eurUsd : fx.eurUsd * fx.usdInr, r = sizeOf({ entry: Number(entry), stop: Number(stop), bookEur: total, riskPct: Number(riskPct), perEur, adv, market: m }), ok = typeof r === 'string' ? null : r, cur = m === 'US' ? '$' : '₹';
  const read = async () => {
    const s = t.trim().toUpperCase(); if (!s) { setMsg('Enter a ticker.'); return; } setMsg('Reading the price…'); setAdd(null); setAdv(null);
    try { const j = await getJson(`/api/v1/stock-screener?market=${m}&tickers=${encodeURIComponent(s)}`), row = j.rows?.[0]; if (!row?.px) { setMsg('Not in our list. Type the prices yourself.'); return; } setEntry(String(row.px)); setAdv(typeof row['adv$'] === 'number' ? row['adv$'] : null); setMsg(`${row.n || s}: last close ${cur}${row.px}. Now enter your stop.`); } catch (e) { const b = bad(e); setMsg(b.s === 'error' ? `Could not be read: ${b.error}` : ''); }
  };
  const effect = async () => { if (!ok || !t.trim()) return; const amount = Math.max(100, Math.min(100_000, Math.round(ok.valueEur))); setMsg('Reading a year of prices…'); try { const a = (await readChecks(pos, [`${m}:${t.trim().toUpperCase()}`], amount))[0]; setAdd(a ?? null); setMsg(a ? '' : 'This name is not in our data.'); } catch (e) { setMsg(String((e as Error).message)); } };
  const f = { fontSize: 14, padding: '6px 8px', borderRadius: 6, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-2)', color: 'var(--mc-text-1)', width: '100%', minWidth: 0, boxSizing: 'border-box' } as const, lab = { fontSize: 12, color: 'var(--mc-text-3)', display: 'grid', gap: 3, minWidth: 0 } as const, b = { ...f, width: 'auto', color: 'var(--mc-cyan)', fontWeight: 700, cursor: 'pointer' } as const;
  return (
    <section data-card="sizing" aria-label="Position size" style={{ border: '1px solid var(--mc-border-2)', borderRadius: 10, background: 'var(--mc-bg-1)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>Position size</h2>
      <form onSubmit={(e) => { e.preventDefault(); void read(); }} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'end' }}>
        <label style={lab}>Ticker<input value={t} onChange={(e) => { setT(e.target.value); setAdd(null); setAdv(null); }} style={f} /></label>
        <label style={lab}>Market<select value={m} onChange={(e) => { setM(e.target.value as Mk); setAdd(null); setAdv(null); }} style={f}><option value="IN">India</option><option value="US">USA</option></select></label>
        <button type="submit" style={b}>Price</button>
        <label style={lab}>Entry {cur}<input inputMode="decimal" value={entry} onChange={(e) => { setEntry(e.target.value); setAdd(null); }} style={f} /></label>
        <label style={lab}>Stop {cur}<input inputMode="decimal" value={stop} onChange={(e) => { setStop(e.target.value); setAdd(null); }} style={f} /></label>
        <label style={{ ...lab, width: 74 }}>Risk, %<input inputMode="decimal" value={riskPct} onChange={(e) => { setRiskPct(e.target.value); setAdd(null); }} style={f} /></label>
      </form>
      {msg && <div role="status" style={{ fontSize: 13, color: 'var(--mc-text-3)' }}>{msg}</div>}
      {ok ? <div aria-live="polite" style={{ fontSize: 13.5, color: 'var(--mc-text-2)' }}>
        <div style={{ fontSize: 21, fontWeight: 900, color: 'var(--mc-text-1)' }}>{ok.shares.toLocaleString('en-GB')} shares</div>
        <div>{eur(ok.valueEur)}, {pc(ok.bookPct, 1)} of the book. Loss at the stop: {eur(ok.lossEur)}.</div>
        {ok.capped && <div style={{ color: 'var(--mc-warn)' }}>Held at {LIMITS.name}% of the book; your risk alone would allow more.</div>}
        {ok.days != null && <div style={{ color: ok.days > 5 ? 'var(--mc-warn)' : undefined }}>{ok.days < 1 ? 'Can be sold within one day' : `Needs about ${Math.ceil(ok.days)} days to sell`} at 10% of usual trading.</div>}
        {add ? <BuyResult c={add} /> : t.trim() && <button type="button" onClick={() => void effect()} style={{ ...b, marginTop: 6 }}>Does it fit my book?</button>}
      </div> : (entry || stop) && <div style={{ fontSize: 13, color: 'var(--mc-warn)' }}>{String(r)}</div>}
      <div style={{ marginTop: 'auto', fontSize: 12, color: 'var(--mc-text-3)' }}>Shares = money at risk ÷ (entry − stop). A gap below the stop loses more. Tax and fees are not in it.</div>
    </section>
  );
}
