'use client';
// zzz1331 — ⚖️ Decide + 🏁 Football field: the "is it worth today's price?" tools on top of the calculators.
// Maths: lib/valuation-decision (pure, tested). Saved valuations (P/E, P/S, EV/EBITDA) feed the football field and can
// prefill the scenario tool. Everything runs in the browser.
import { useEffect, useMemo, useState } from 'react';
import { scenarioExpectedValue, maxEntryPrice, sensitivityGrid, axisAround, footballField, type Scenario, type FieldRow, type DecisionVerdict } from '@/lib/valuation-decision';
import { loadSavedValuations, calculatePE, calculatePS, calculateEvEbitda, type SavedValuation, type QuoteAutoFill } from '@/lib/valuation-calculators';
import { NumberInput, TickerCombo, AutoFillBtn } from './components';
import { BORDER, TEXT, DIM } from './constants';

const GREEN = 'var(--mc-bullish)', RED = 'var(--mc-bearish)', AMBER = 'var(--mc-warn)', CYAN = 'var(--mc-cyan)';
const VCOL: Record<DecisionVerdict, string> = { ATTRACTIVE: GREEN, FAIR: CYAN, STRETCHED: AMBER, AVOID: RED, INCOMPLETE: DIM };
const VLABEL: Record<DecisionVerdict, string> = { ATTRACTIVE: 'Attractive', FAIR: 'Fair', STRETCHED: 'Stretched', AVOID: 'Avoid at this price', INCOMPLETE: 'Fill in the inputs' };
const money = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `₹${v >= 1000 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(v >= 100 ? 0 : 1)}`);
const pct = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);
const card: React.CSSProperties = { border: `1px solid ${BORDER}`, borderRadius: 8, padding: '12px 14px', background: 'var(--mc-bg-1)' };
const h2: React.CSSProperties = { margin: 0, fontSize: 17, fontWeight: 900, color: TEXT };
const lead: React.CSSProperties = { fontSize: 12.5, color: DIM, lineHeight: 1.55, margin: '4px 0 10px' };
const th: React.CSSProperties = { padding: '6px 8px', fontSize: 11.5, color: DIM, fontWeight: 800, textAlign: 'right', borderBottom: `1px solid ${BORDER}` };
const td: React.CSSProperties = { padding: '6px 8px', fontSize: 13, textAlign: 'right', borderBottom: `1px solid ${BORDER}`, fontFamily: 'ui-monospace, monospace' };

/** Bear / base / bull target PRICES of a saved valuation (null when the save had no price / shares). */
export function savedPriceRange(v: SavedValuation): { bear: number; base: number; bull: number; cmp?: number } | null {
  try {
    const r = v.calcKind === 'PE' ? calculatePE(v.inputs) : v.calcKind === 'PS' ? calculatePS(v.inputs) : calculateEvEbitda(v.inputs);
    const get = (l: string) => r.cases.find((c) => c.label === l)?.targetPrice;
    const [bear, base, bull] = [get('BEAR'), get('BASE'), get('BULL')];
    if (![bear, base, bull].every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0)) return null;
    return { bear: bear!, base: base!, bull: bull!, cmp: v.inputs?.currentPrice };
  } catch { return null; }
}
const KIND_LABEL: Record<string, string> = { PE: 'P/E', PS: 'P/S', EV_EBITDA: 'EV/EBITDA' };
const norm = (t?: string) => (t || '').toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE):/, '').replace(/\.(NS|BO)$/, '').trim();

function useSaved() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const h = () => setTick((t) => t + 1);
    window.addEventListener('mc:valuations-updated', h); window.addEventListener('storage', h);
    return () => { window.removeEventListener('mc:valuations-updated', h); window.removeEventListener('storage', h); };
  }, []);
  return useMemo(() => loadSavedValuations(), [tick]);   // eslint-disable-line react-hooks/exhaustive-deps
}

/** Trailing figures from our stock-screener snapshot (slim answer) — P/E, P/S, market cap, growth. */
export interface ScreenerFigures { pe?: number; ps?: number; mc?: number; px?: number; scanPx?: number; niFY?: number; epsTTMYoY?: number; revTTMYoY?: number; ebitdaTTMYoY?: number }

function TickerRow({ ticker, setTicker, onFill, onFigures }: { ticker: string; setTicker: (t: string) => void; onFill: (q: QuoteAutoFill) => void; onFigures?: (f: ScreenerFigures) => void }) {
  // zzz1331d — "live price" only after a real fill (it used to show the default typed in the box, e.g. ₹100)
  const [livePx, setLivePx] = useState<number | undefined>();
  useEffect(() => { setLivePx(undefined); }, [ticker]);
  const fill = (q: QuoteAutoFill) => {
    if (q.currentPrice) setLivePx(q.currentPrice);
    onFill(q);
    if (onFigures && q.ticker) {
      fetch(`/api/v1/stock-screener?market=IN&tickers=${encodeURIComponent(norm(q.ticker))}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null)).then((j) => { const row = j?.rows?.[0]; if (row) onFigures(row); }).catch(() => {});
    }
  };
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 10 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
        <span style={{ color: DIM, fontWeight: 700 }}>Company (optional)</span>
        <TickerCombo value={ticker} onChange={setTicker} onSelect={(h) => setTicker(h.ticker)} />
      </label>
      <AutoFillBtn ticker={ticker} market="india" onFill={fill} currentPrice={livePx} />
    </div>
  );
}

// ─── 1. Scenarios & expected value ───────────────────────────────────────
export function ScenarioCalculator() {
  const saved = useSaved();
  const [ticker, setTicker] = useState('');
  const [cmp, setCmp] = useState(100);
  const [years, setYears] = useState(3);
  const [hurdle, setHurdle] = useState(15);
  const [sc, setSc] = useState<Scenario[]>([
    { label: 'Bear', price: 70, prob: 25 }, { label: 'Base', price: 150, prob: 50 }, { label: 'Bull', price: 250, prob: 25 },
  ]);
  const [touched, setTouched] = useState(false);   // zzz1331d — the demo outcomes follow a filled price until you edit one
  const r = useMemo(() => scenarioExpectedValue(sc, cmp, years, hurdle), [sc, cmp, years, hurdle]);
  const mine = saved.filter((v) => !ticker || norm(v.ticker) === norm(ticker)).map((v) => ({ v, rg: savedPriceRange(v) })).filter((x) => x.rg);
  const set = (i: number, k: keyof Scenario, val: string | number) => { setTouched(true); setSc((s) => s.map((x, j) => (j === i ? { ...x, [k]: k === 'label' ? val : val === '' ? NaN : Number(val) } : x))); };
  const shown = (v: number) => (Number.isFinite(v) ? v : '');
  const maxP = Math.max(cmp, ...sc.map((s) => (Number.isFinite(s.price) ? s.price : 0))) * 1.05 || 1;
  return (
    <div>
      <h2 style={h2}>⚖️ Scenarios &amp; expected value</h2>
      <div style={lead}>Give each outcome a price and a chance. The page weighs them, tells you the return you can expect, how likely a loss is, and how much upside you get for each unit of downside. A good idea at the wrong price shows up here.</div>
      <TickerRow ticker={ticker} setTicker={setTicker} onFill={(q) => {
        if (!q.currentPrice) return;
        const p = Math.round(q.currentPrice * 100) / 100;
        setCmp(p);
        if (!touched) setSc((s) => s.map((x, i) => ({ ...x, price: Math.round(p * ([0.7, 1.5, 2.5][i] ?? 1)) })));
      }} />
      {!touched && <div style={{ fontSize: 12.5, color: AMBER, marginBottom: 8 }}>The three outcomes are placeholders (−30% / +50% / +150% of today&apos;s price). Type your own targets, or fill them from a saved valuation.</div>}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 10 }}>
        <NumberInput label="Price today" value={cmp} onChange={setCmp} suffix="₹" />
        <NumberInput label="Years to the target" value={years} onChange={setYears} suffix="yrs" />
        <NumberInput label="Return you want (hurdle)" value={hurdle} onChange={setHurdle} suffix="%/yr" />
      </div>
      {mine.length > 0 && (
        <div style={{ fontSize: 12.5, marginBottom: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ color: DIM }}>Fill from a saved valuation:</span>
          {mine.slice(0, 6).map(({ v, rg }) => (
            <button key={v.id} type="button" onClick={() => { setTouched(true); setSc((s) => [{ label: s[0]?.label || 'Bear', prob: s[0]?.prob ?? 25, price: Math.round(rg!.bear) }, { label: s[1]?.label || 'Base', prob: s[1]?.prob ?? 50, price: Math.round(rg!.base) }, { label: s[2]?.label || 'Bull', prob: s[2]?.prob ?? 25, price: Math.round(rg!.bull) }, ...s.slice(3)]); if (rg!.cmp) setCmp(rg!.cmp); if (v.inputs?.horizonMonths) setYears(Math.round((v.inputs.horizonMonths / 12) * 10) / 10); if (v.ticker) setTicker(v.ticker); }}
              style={{ fontSize: 12, padding: '3px 9px', borderRadius: 999, border: `1px solid ${BORDER}`, background: 'transparent', color: CYAN, cursor: 'pointer' }}>{v.ticker || v.company} · {KIND_LABEL[v.calcKind]}</button>
          ))}
        </div>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 10 }}>
        <thead><tr><th style={{ ...th, textAlign: 'left' }}>Outcome</th><th style={th}>Price</th><th style={th}>Chance %</th><th style={th}>Return</th><th style={th}>Per year</th><th style={{ ...th, width: '34%' }} /><th style={th} /></tr></thead>
        <tbody>
          {sc.map((s, i) => {
            const row = r.rows.find((x) => x.label === s.label && x.price === s.price);
            return (
              <tr key={i}>
                <td style={{ ...td, textAlign: 'left' }}><input value={s.label} onChange={(e) => set(i, 'label', e.target.value)} style={{ width: 110, background: 'var(--mc-bg-0)', color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 4, padding: '4px 6px' }} /></td>
                <td style={td}><input type="number" value={shown(s.price)} onChange={(e) => set(i, 'price', e.target.value)} style={{ width: 90, background: 'var(--mc-bg-0)', color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 4, padding: '4px 6px', textAlign: 'right' }} /></td>
                <td style={td}><input type="number" value={shown(s.prob)} onChange={(e) => set(i, 'prob', e.target.value)} style={{ width: 70, background: 'var(--mc-bg-0)', color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 4, padding: '4px 6px', textAlign: 'right' }} /></td>
                <td style={{ ...td, color: (row?.returnPct ?? 0) >= 0 ? GREEN : RED }}>{pct(row?.returnPct, 0)}</td>
                <td style={td}>{pct(row?.cagrPct)}</td>
                <td style={td}><div style={{ position: 'relative', height: 10, background: 'var(--mc-bg-4)', borderRadius: 5 }}>
                  <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, (s.price / maxP) * 100)}%`, background: s.price >= cmp ? GREEN : RED, opacity: 0.55, borderRadius: 5 }} />
                  <div title="Price today" style={{ position: 'absolute', left: `${(cmp / maxP) * 100}%`, top: -3, bottom: -3, width: 2, background: TEXT }} />
                </div></td>
                <td style={td}>{sc.length > 1 && <button type="button" onClick={() => { setTouched(true); setSc((x) => x.filter((_, j) => j !== i)); }} style={{ background: 'none', border: 'none', color: DIM, cursor: 'pointer' }} title="Remove">✕</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button type="button" onClick={() => { setTouched(true); setSc((s) => [...s, { label: `Case ${s.length + 1}`, price: cmp, prob: 10 }]); }} style={{ fontSize: 12, padding: '4px 10px', borderRadius: 6, border: `1px solid ${BORDER}`, background: 'transparent', color: CYAN, cursor: 'pointer', marginBottom: 12 }}>+ Add an outcome</button>
      {r.probRescaled && <div style={{ fontSize: 12.5, color: AMBER, marginBottom: 8 }}>The chances add up to {r.probTypedPct.toFixed(0)}%, not 100% — they were scaled to 100% for the maths.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        {[
          ['Verdict', VLABEL[r.verdict], VCOL[r.verdict]],
          ['Expected price', money(r.expectedPrice), TEXT],
          ['Expected return', `${pct(r.expectedReturnPct, 0)} · ${pct(r.expectedCagrPct)}/yr`, (r.expectedCagrPct ?? -1) >= hurdle ? GREEN : AMBER],
          ['Chance of a loss', Number.isFinite(r.lossChancePct) ? `${r.lossChancePct.toFixed(0)}%` : '—', r.lossChancePct > 35 ? RED : TEXT],
          ['Worst case', pct(r.worstReturnPct, 0), r.worstReturnPct < -30 ? RED : TEXT],
          ['Reward : risk', r.rewardRisk == null ? (r.rows.length ? 'no losing case' : '—') : `${r.rewardRisk.toFixed(1)} : 1`, (r.rewardRisk ?? 9) >= 2 ? GREEN : AMBER],
        ].map(([l, v, c]) => (
          <div key={l} style={card}><div style={{ fontSize: 11, color: DIM, fontWeight: 800, textTransform: 'uppercase' }}>{l}</div><div style={{ fontSize: 17, fontWeight: 900, color: c }}>{v}</div></div>
        ))}
      </div>
      <div style={{ fontSize: 13, color: TEXT, marginTop: 8 }}>{r.why}</div>
      <div style={{ fontSize: 11.5, color: DIM, marginTop: 6 }}>Rule: Attractive = expected yearly return at or above your hurdle, at least 2 : 1 reward to risk and no case worse than −40%. Fair = at least 60% of the hurdle and 1 : 1. Reward : risk = chance-weighted gains ÷ chance-weighted losses.</div>
    </div>
  );
}

// ─── 2. Entry price for a target return ──────────────────────────────────
export function EntryPriceCalculator() {
  const [ticker, setTicker] = useState('');
  const [target, setTarget] = useState(200);
  const [years, setYears] = useState(3);
  const [hurdle, setHurdle] = useState(15);
  const [div, setDiv] = useState(0);
  const [cmp, setCmp] = useState(120);
  const [targetTouched, setTargetTouched] = useState(false);
  const r = useMemo(() => maxEntryPrice({ targetPrice: target, years, hurdlePct: hurdle, dividendPerYear: div, cmp }), [target, years, hurdle, div, cmp]);
  const ok = r && r.marginOfSafetyPct != null && r.marginOfSafetyPct >= 0;
  const noCmp = !(cmp > 0);
  return (
    <div>
      <h2 style={h2}>🎯 Entry price for the return you want</h2>
      <div style={lead}>Start from where you think the share will be, and the yearly return you demand. The page works back to the most you can pay today. Below that price you have a margin of safety; above it you are paying for hope.</div>
      <TickerRow ticker={ticker} setTicker={setTicker} onFill={(q) => {
        if (!q.currentPrice) return;
        const p = Math.round(q.currentPrice * 100) / 100;
        setCmp(p);
        if (!targetTouched) setTarget(Math.round(p * 1.5));
      }} />
      {!targetTouched && <div style={{ fontSize: 12.5, color: AMBER, marginBottom: 8 }}>The target is a placeholder (+50% of today&apos;s price). Type your own — from a P/E or DCF valuation.</div>}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 12 }}>
        <NumberInput label="Target price" value={target} onChange={(v) => { setTargetTouched(true); setTarget(v); }} suffix="₹" />
        <NumberInput label="In how many years" value={years} onChange={setYears} suffix="yrs" />
        <NumberInput label="Return you want" value={hurdle} onChange={setHurdle} suffix="%/yr" />
        <NumberInput label="Dividend per share per year" value={div} onChange={setDiv} suffix="₹" />
        <NumberInput label="Price today" value={cmp} onChange={setCmp} suffix="₹" />
      </div>
      {r ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            <div style={card}><div style={{ fontSize: 11, color: DIM, fontWeight: 800 }}>MOST YOU CAN PAY</div><div style={{ fontSize: 22, fontWeight: 900, color: CYAN }}>{money(r.maxEntry)}</div></div>
            <div style={card}><div style={{ fontSize: 11, color: DIM, fontWeight: 800 }}>MARGIN OF SAFETY AT TODAY&apos;S PRICE</div><div style={{ fontSize: 22, fontWeight: 900, color: noCmp ? DIM : ok ? GREEN : RED }}>{pct(r.marginOfSafetyPct, 0)}</div><div style={{ fontSize: 12, color: DIM }}>{noCmp ? 'Enter today\'s price' : ok ? 'Today\'s price is below your limit' : 'Today\'s price is above your limit'}</div></div>
            <div style={card}><div style={{ fontSize: 11, color: DIM, fontWeight: 800 }}>RETURN IF YOU BUY TODAY</div><div style={{ fontSize: 22, fontWeight: 900, color: (r.cagrAtCmpPct ?? -1) >= hurdle ? GREEN : AMBER }}>{pct(r.cagrAtCmpPct)}/yr</div></div>
          </div>
          <table style={{ width: '100%', maxWidth: 520, borderCollapse: 'collapse', marginTop: 12 }}>
            <thead><tr><th style={{ ...th, textAlign: 'left' }}>If you want…</th><th style={th}>pay at most</th><th style={th}>vs today</th></tr></thead>
            <tbody>{r.ladder.map((l) => (
              <tr key={l.hurdlePct} style={{ background: l.hurdlePct === hurdle ? 'color-mix(in srgb, var(--mc-cyan) 10%, transparent)' : undefined }}>
                <td style={{ ...td, textAlign: 'left' }}>{l.hurdlePct}% a year</td>
                <td style={td}>{money(l.maxEntry)}</td>
                <td style={{ ...td, color: cmp <= l.maxEntry ? GREEN : RED }}>{cmp > 0 ? pct((cmp / l.maxEntry - 1) * 100, 0) : '—'}</td>
              </tr>))}
            </tbody>
          </table>
          <div style={{ fontSize: 11.5, color: DIM, marginTop: 6 }}>Maths: most you can pay = target ÷ (1 + return)^years + each year&apos;s dividend ÷ (1 + return)^year. Example: ₹200 in 3 years at 15% → 200 ÷ 1.15³ = ₹131.5.</div>
        </>
      ) : <div style={{ color: AMBER, fontSize: 13 }}>Enter a target price above 0 and at least a part of a year.</div>}
    </div>
  );
}

// ─── 3. Sensitivity grid ─────────────────────────────────────────────────
export function SensitivityGridCalculator() {
  const [ticker, setTicker] = useState('');
  const [kind, setKind] = useState<'PE' | 'PS' | 'EV'>('PE');
  const [driver, setDriver] = useState(100);
  const [growth, setGrowth] = useState(20);
  const [gStep, setGStep] = useState(5);
  const [mult, setMult] = useState(25);
  const [mStep, setMStep] = useState(5);
  const [years, setYears] = useState(3);
  const [shares, setShares] = useState(10);
  const [netDebt, setNetDebt] = useState(0);
  const [cmp, setCmp] = useState(250);
  const [figs, setFigs] = useState<ScreenerFigures | null>(null);
  const [figNote, setFigNote] = useState('');
  useEffect(() => { setFigs(null); setFigNote(''); }, [ticker]);
  // zzz1331d — the company's own trailing profit / sales and P/E (from the screener snapshot) replace the demo inputs
  const applyFigs = (f: ScreenerFigures | null, k: 'PE' | 'PS' | 'EV') => {
    if (!f?.mc) return;
    const round5 = (v: number) => Math.round(v / 5) * 5;
    // shares = market cap ÷ price from the same snapshot (auto-fill does not always send a share count)
    const px = f.px ?? f.scanPx;
    if (px && px > 0) setShares(Math.round((f.mc / px) * 1000) / 1000);
    if (k === 'PE' && f.pe && f.pe > 0) {
      setDriver(Math.round((f.mc / f.pe) * 10) / 10);
      // centre = today's P/E (not capped — a 160× stock must show where the market stands); steps ~15% of it
      setMult(Math.max(5, round5(f.pe)));
      setMStep(Math.max(2, round5(f.pe * 0.15) || 2));
      if (f.epsTTMYoY != null) setGrowth(Math.min(40, Math.max(0, round5(f.epsTTMYoY))));
      setFigNote(`Filled from our screener: profit (last 12 months) ₹${Math.round(f.mc / f.pe).toLocaleString('en-IN')} Cr = market cap ÷ P/E ${f.pe.toFixed(1)}; shares = market cap ÷ price; centre multiple = today's P/E${f.epsTTMYoY != null ? `; centre growth = last year's EPS growth ${f.epsTTMYoY.toFixed(0)}%, kept within 0–40%` : ''}.`);
    } else if (k === 'PS' && f.ps && f.ps > 0) {
      setDriver(Math.round((f.mc / f.ps) * 10) / 10);
      setMult(Math.max(0.5, Math.round(f.ps * 2) / 2));
      setMStep(Math.max(0.5, Math.round(f.ps * 0.25 * 2) / 2));
      if (f.revTTMYoY != null) setGrowth(Math.min(40, Math.max(0, round5(f.revTTMYoY))));
      setFigNote(`Filled from our screener: sales (last 12 months) ₹${Math.round(f.mc / f.ps).toLocaleString('en-IN')} Cr = market cap ÷ P/S ${f.ps.toFixed(1)}; centre multiple = today's P/S.`);
    } else if (k === 'EV') {
      setFigNote('EBITDA is not in our screener data — type the company\'s last-12-month EBITDA and net debt.');
    } else setFigNote(k === 'PE' ? 'No P/E for this company (loss or not in our data) — try P/S, or type the figures.' : 'No P/S for this company in our data — type the figures.');
  };
  const growths = useMemo(() => axisAround(growth, gStep, 2, -50), [growth, gStep]);
  const mults = useMemo(() => axisAround(mult, mStep, 2, 0.5), [mult, mStep]);
  const g = useMemo(() => sensitivityGrid({ driverNowCr: driver, years, sharesCr: shares, cmp, netDebtCr: netDebt, isEv: kind === 'EV', growthsPct: growths, multiples: mults }), [driver, years, shares, cmp, netDebt, kind, growths, mults]);
  const dLabel = kind === 'PE' ? 'Profit (PAT) now' : kind === 'PS' ? 'Revenue now' : 'EBITDA now';
  const mLabel = kind === 'PE' ? 'P/E' : kind === 'PS' ? 'P/S' : 'EV/EBITDA';
  const shade = (cagr: number | null) => cagr == null ? 'transparent' : cagr >= 25 ? 'color-mix(in srgb, var(--mc-bullish) 34%, transparent)' : cagr >= 15 ? 'color-mix(in srgb, var(--mc-bullish) 18%, transparent)' : cagr >= 0 ? 'color-mix(in srgb, var(--mc-warn) 14%, transparent)' : 'color-mix(in srgb, var(--mc-bearish) 20%, transparent)';
  return (
    <div>
      <h2 style={h2}>🧊 Sensitivity grid</h2>
      <div style={lead}>Most valuation mistakes come from two guesses: how fast profits grow and what multiple the market pays at the end. This grid shows the price and the yearly return for every mix of the two. The outlined cell is the break-even mix: at that growth and multiple you only get your money back.</div>
      <TickerRow ticker={ticker} setTicker={setTicker} onFill={(q) => { if (q.currentPrice) setCmp(Math.round(q.currentPrice * 100) / 100); if (q.sharesOutstandingCr) setShares(Math.round(q.sharesOutstandingCr * 1000) / 1000); else if (q.currentMarketCapCr && q.currentPrice) setShares(Math.round((q.currentMarketCapCr / q.currentPrice) * 1000) / 1000); }}
        onFigures={(f) => { setFigs(f); applyFigs(f, kind); }} />
      {figNote && <div style={{ fontSize: 12.5, color: DIM, marginBottom: 8 }}>{figNote}</div>}
      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        {([['PE', 'P/E (profit)'], ['PS', 'P/S (revenue)'], ['EV', 'EV/EBITDA']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => { setKind(k); applyFigs(figs, k); }} style={{ fontSize: 12.5, padding: '4px 11px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${kind === k ? CYAN : BORDER}`, color: kind === k ? CYAN : DIM, background: 'transparent', fontWeight: 800 }}>{l}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 12 }}>
        <NumberInput label={dLabel} value={driver} onChange={setDriver} suffix="₹ Cr" />
        <NumberInput label="Growth (centre)" value={growth} onChange={setGrowth} suffix="%/yr" />
        <NumberInput label="Growth step" value={gStep} onChange={setGStep} suffix="pts" />
        <NumberInput label={`Exit ${mLabel} (centre)`} value={mult} onChange={setMult} suffix="×" />
        <NumberInput label="Multiple step" value={mStep} onChange={setMStep} suffix="×" />
        <NumberInput label="Years" value={years} onChange={setYears} suffix="yrs" />
        <NumberInput label="Shares" value={shares} onChange={setShares} suffix="Cr" />
        {kind === 'EV' && <NumberInput label="Net debt (cash = minus)" value={netDebt} onChange={setNetDebt} suffix="₹ Cr" />}
        <NumberInput label="Price today" value={cmp} onChange={setCmp} suffix="₹" />
      </div>
      {g ? (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse' }}>
            <thead><tr><th style={{ ...th, textAlign: 'left' }}>Growth ↓ · {mLabel} →</th>{mults.map((m) => <th key={m} style={th}>{m}×</th>)}</tr></thead>
            <tbody>{g.cells.map((row, i) => (
              <tr key={i}><td style={{ ...td, textAlign: 'left', color: DIM, fontWeight: 800 }}>{growths[i]}%/yr</td>
                {row.map((c) => {
                  const imp = g.implied && g.implied.growthPct === c.growthPct && g.implied.multiple === c.multiple;
                  return <td key={c.multiple} style={{ ...td, background: shade(c.cagrPct), outline: imp ? `2px solid ${TEXT}` : undefined, outlineOffset: -2 }} title={`${c.growthPct}% growth, ${c.multiple}× → ${money(c.price)} (${pct(c.upsidePct, 0)})`}>
                    <div style={{ fontWeight: 800 }}>{money(c.price)}</div><div style={{ fontSize: 11.5, color: DIM }}>{pct(c.cagrPct)}/yr</div>
                  </td>;
                })}
              </tr>))}
            </tbody>
          </table>
          <div style={{ fontSize: 11.5, color: DIM, marginTop: 6 }}>
            Price = {kind === 'EV' ? '(EBITDA × (1 + growth)^years × multiple − net debt)' : `${kind === 'PE' ? 'PAT' : 'revenue'} × (1 + growth)^years × multiple`} ÷ shares. Green = 15%+ a year, dark green = 25%+, amber = 0–15%, red = a loss.
            {g.implied ? ` Break-even: about ${g.implied.growthPct}% growth and ${g.implied.multiple}× at the end only gives your money back — you need more than that to earn a return.` : ' No cell is within 15% of today\'s price — widen the steps to see the break-even mix.'}
          </div>
        </div>
      ) : <div style={{ color: AMBER, fontSize: 13 }}>Enter the driver, shares, years and today&apos;s price (all above 0).</div>}
    </div>
  );
}

// ─── 4. Football field ───────────────────────────────────────────────────
interface ManualRow { method: string; bear: number; base: number; bull: number; weight: number }
export function FootballFieldPanel() {
  const saved = useSaved();
  const tickers = useMemo(() => Array.from(new Set(saved.filter((v) => savedPriceRange(v)).map((v) => norm(v.ticker)).filter(Boolean))), [saved]);
  const [ticker, setTicker] = useState('');
  useEffect(() => { if (!ticker && tickers[0]) setTicker(tickers[0]); }, [tickers, ticker]);
  const [cmp, setCmp] = useState(0);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [manual, setManual] = useState<ManualRow[]>([]);
  const fromSaved = useMemo(() => {
    const seen = new Set<string>();
    return saved.filter((v) => norm(v.ticker) === norm(ticker)).flatMap((v) => {
      if (seen.has(v.calcKind)) return [];   // newest save per method only
      const rg = savedPriceRange(v); if (!rg) return [];
      seen.add(v.calcKind);
      return [{ id: v.id, method: KIND_LABEL[v.calcKind], ...rg, when: v.savedAt }];
    });
  }, [saved, ticker]);
  useEffect(() => { setCmp(fromSaved.find((r) => r.cmp)?.cmp ?? 0); }, [fromSaved]);
  const horizons = Array.from(new Set(saved.filter((v) => norm(v.ticker) === norm(ticker) && savedPriceRange(v)).map((v) => v.inputs?.horizonMonths).filter(Boolean)));
  const rows: FieldRow[] = [
    ...fromSaved.map((r) => ({ method: r.method, bear: r.bear, base: r.base, bull: r.bull, weight: weights[r.id] ?? 1, source: `saved ${r.when?.slice(0, 10)}` })),
    ...manual.map((m) => ({ method: m.method, bear: m.bear, base: m.base, bull: m.bull, weight: m.weight, source: 'typed here' })),
  ];
  const f = footballField(rows, cmp);
  const lo = f ? Math.min(f.low, cmp || f.low) * 0.92 : 0;
  const hi = f ? Math.max(f.high, cmp || f.high) * 1.05 : 1;
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const agreeCol = f?.agreement === 'HIGH' ? GREEN : f?.agreement === 'MEDIUM' ? AMBER : f?.agreement === 'LOW' ? RED : DIM;
  return (
    <div>
      <h2 style={h2}>🏁 Football field</h2>
      <div style={lead}>Every method you have run for one company, side by side: the bar is bear to bull, the dot is the base case, the white line is today&apos;s price. When the methods agree, you can trust the value more; when they are far apart, find out why before you buy.</div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
          <span style={{ color: DIM, fontWeight: 700 }}>Company (from your saved valuations)</span>
          <select value={ticker} onChange={(e) => setTicker(e.target.value)} style={{ background: 'var(--mc-bg-0)', color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 4, padding: '7px 10px', minWidth: 180 }}>
            {!tickers.length && <option value="">— none saved yet —</option>}
            {tickers.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <NumberInput label="Price today" value={cmp} onChange={setCmp} suffix="₹" />
        <button type="button" onClick={() => setManual((m) => [...m, { method: 'DCF', bear: 0, base: 0, bull: 0, weight: 1 }])} style={{ fontSize: 12.5, padding: '6px 11px', borderRadius: 6, border: `1px solid ${BORDER}`, background: 'transparent', color: CYAN, cursor: 'pointer' }}>+ Add a method by hand (DCF, SOTP…)</button>
      </div>
      {!tickers.length && !manual.length && <div style={{ fontSize: 13, color: AMBER, marginBottom: 10 }}>Save a P/E, P/S or EV/EBITDA valuation with a price (💾 on those tabs), or add methods by hand here.</div>}
      {manual.map((m, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', fontSize: 12.5 }}>
          <input value={m.method} onChange={(e) => setManual((a) => a.map((r, j) => (j === i ? { ...r, method: e.target.value } : r)))} style={{ width: 110, background: 'var(--mc-bg-0)', color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 4, padding: '4px 6px' }} />
          {(['bear', 'base', 'bull', 'weight'] as const).map((k) => (
            <label key={k} style={{ color: DIM }}>{k} <input type="number" value={m[k]} onChange={(e) => setManual((a) => a.map((r, j) => (j === i ? { ...r, [k]: Number(e.target.value) } : r)))} style={{ width: 80, background: 'var(--mc-bg-0)', color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 4, padding: '4px 6px' }} /></label>
          ))}
          <button type="button" onClick={() => setManual((a) => a.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: DIM, cursor: 'pointer' }}>✕</button>
        </div>
      ))}
      {f && (
        <>
          {horizons.length > 1 && <div style={{ fontSize: 12.5, color: AMBER, marginTop: 6 }}>These saves use different horizons ({horizons.map((h) => `${h} months`).join(', ')}) — a 24-month target sits higher than a 12-month one, so compare like with like.</div>}
          <div style={{ position: 'relative', margin: '14px 0 4px' }}>
            {f.rows.map((r, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 70px', alignItems: 'center', gap: 8, height: 30 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: TEXT }}>{r.method}<div style={{ fontSize: 10.5, color: DIM, fontWeight: 400 }}>{r.source}</div></div>
                <div style={{ position: 'relative', height: 14, background: 'var(--mc-bg-4)', borderRadius: 7 }}>
                  <div style={{ position: 'absolute', left: x(r.bear), width: `calc(${x(r.bull)} - ${x(r.bear)})`, top: 0, bottom: 0, background: 'color-mix(in srgb, var(--mc-cyan) 45%, transparent)', borderRadius: 7 }} title={`${money(r.bear)} – ${money(r.bull)}`} />
                  <div style={{ position: 'absolute', left: x(r.base), top: -2, width: 10, height: 18, marginLeft: -5, borderRadius: 3, background: CYAN }} title={`Base ${money(r.base)}`} />
                  {cmp > 0 && <div style={{ position: 'absolute', left: x(cmp), top: -5, bottom: -5, width: 2, background: TEXT }} />}
                </div>
                <div style={{ fontSize: 12, textAlign: 'right', fontFamily: 'ui-monospace, monospace' }}>{money(r.base)}</div>
              </div>
            ))}
            <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr 70px', gap: 8, fontSize: 11, color: DIM }}><span /><div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{money(lo)}</span><span>{money(hi)}</span></div><span /></div>
          </div>
          {fromSaved.length > 1 && (
            <div style={{ fontSize: 12, color: DIM, margin: '6px 0' }}>Weights: {fromSaved.map((r) => (
              <label key={r.id} style={{ marginRight: 10 }}>{r.method} <input type="number" min={0} value={weights[r.id] ?? 1} onChange={(e) => setWeights((w) => ({ ...w, [r.id]: Number(e.target.value) }))} style={{ width: 50, background: 'var(--mc-bg-0)', color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 4, padding: '2px 4px' }} /></label>
            ))}</div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginTop: 8 }}>
            {[
              ['Blended value', money(f.blended), CYAN, 'Weighted average of the base cases'],
              ['Median base', money(f.medianBase), TEXT, 'Not pulled by one wild method'],
              ['Upside to blended', pct(f.upsidePct, 0), (f.upsidePct ?? 0) >= 25 ? GREEN : (f.upsidePct ?? 0) >= 0 ? AMBER : RED, cmp ? `${f.aboveCmp} of ${f.rows.length} methods above today` : 'Enter today\'s price'],
              ['Methods agree?', f.agreement === 'SINGLE' ? 'One method' : f.agreement === 'HIGH' ? 'Yes' : f.agreement === 'MEDIUM' ? 'Partly' : 'No', agreeCol, f.agreement === 'SINGLE' ? 'Add a second method to check it' : `Base cases ${f.spreadPct.toFixed(0)}% apart`],
            ].map(([l, v, c, s]) => (
              <div key={l} style={card}><div style={{ fontSize: 11, color: DIM, fontWeight: 800, textTransform: 'uppercase' }}>{l}</div><div style={{ fontSize: 18, fontWeight: 900, color: c }}>{v}</div><div style={{ fontSize: 11.5, color: DIM }}>{s}</div></div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
