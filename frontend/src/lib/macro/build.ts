// zzz1310f — turns the raw series (FRED + Yahoo) into the /api/market/macro-cycle payload. Pure: no fetching here (lib/macro/server.ts fetches).
import { addMonths, annualised, change, combine, daysBetween, latest, monthsAgo, num, pctChange, rangeOver, sma, tail, yoy, yoySeries, zScore, type Series } from './series';
import { FRED_SERIES, YAHOO_SERIES, type Freq } from './catalog';
import { classifyCycle, expansionStats, type CycleRead, type MacroInputs, type Tone } from './classify';
import { classifyCurve, type CurveRead } from './curve';
import { dualLabel, riskTilt, subRegime, type MarketInputs, type SubRead, type TiltRead } from './tilt';
import { avoidZone, GOLDEN_RULES, PHASE_GUIDE, SUB_GUIDE, THEMES, themeStatus, typeAChecks, typeBChecks, TYPE_INFO, type AvoidRead, type Check, type ThemeRead, type TriggerInputs } from './playbook';

export const MACRO_VERSION = 1;

export type SeriesMap = Record<string, Series | null>;

export interface Ext {
  /** Market Leadership & Risk (USA): regime + breadth, when its cache answered. */
  equity: { regime: string; label: string; reasons: string[]; ageMin: number | null } | null;
  breadth200: number | null; breadth50: number | null; breadth200MonthAgo: number | null;
}

export interface Tile {
  key: string; label: string; group: string; value: number | null; display: string; unit: string;
  chg: number | null; chgDisplay: string; chgWindow: string; z: number | null; spark: number[]; sparkD: string[];
  tone: Tone; status: string; source: string; asOf: string | null; stale: boolean; note: string;
}

export interface MacroPayload {
  v: number; builtAt: string; fredAt: string | null; marketAt: string | null;
  cycle: CycleRead; tilt: TiltRead; dual: string; sub: SubRead;
  curve: { now: CurveRead; month: CurveRead; points: Array<{ m: string; now: number | null; m3: number | null; y1: number | null }>; spreads: { d: string[]; s2s10: Array<number | null>; s3m10: Array<number | null> } };
  vix: { points: Array<{ k: string; label: string; now: number | null; m1: number | null }>; ratio: { d: string[]; v: number[] }; ratioNow: number | null; state: string };
  tiles: Tile[];
  triggers: { a: Check[]; b: Check[]; avoid: AvoidRead };
  themes: Array<{ id: string; name: string; type: 'A' | 'B' | 'C'; best: string[]; avoidIn: string[]; note: string; read: ThemeRead; examples: Array<{ t: string; mkt: 'US' | 'IN'; cap: number | null; size: 'small/mid' | 'large' | 'not known'; name: string | null }> }>;
  playbook: { phases: typeof PHASE_GUIDE; subs: typeof SUB_GUIDE; types: typeof TYPE_INFO; rules: typeof GOLDEN_RULES };
  equity: Ext['equity'];
  missingSeries: string[];
  sources: Array<{ id: string; from: 'FRED' | 'Yahoo' | 'derived' | 'Market Leadership'; label: string; asOf: string | null }>;
}

const STALE_DAYS: Record<Freq, number> = { D: 7, W: 16, M: 75, Q: 200 };
const FREQ = new Map(FRED_SERIES.map((f) => [f.id, f.freq] as const));

/** 4-week average of a weekly series ending at the latest point, and the same `months` earlier. */
function avg4(s: Series | null, months = 0): number | null {
  if (!s || s.v.length < 4) return null;
  const l = latest(s)!; const end = months ? addMonths(l.d, -months) : l.d;
  const xs: number[] = [];
  for (let i = s.d.length - 1; i >= 0 && xs.length < 4; i--) if (s.d[i] <= end) xs.push(s.v[i]);
  return xs.length === 4 ? xs.reduce((a, b) => a + b, 0) / 4 : null;
}

/** Annualised volatility (%) of daily % changes over the last `n` sessions. */
function vol(s: Series | null, n = 21): number | null {
  if (!s || s.v.length < n + 1) return null;
  const r: number[] = [];
  for (let i = s.v.length - n; i < s.v.length; i++) r.push(Math.log(s.v[i] / s.v[i - 1]));
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)) * Math.sqrt(252) * 100;
}

export function macroInputs(F: SeriesMap): MacroInputs {
  const g = (id: string) => F[id] || null;
  const L = (id: string) => latest(g(id))?.v ?? null;
  const t2 = g('T10Y2Y'), t3 = g('T10Y3M');
  const gdp = g('A191RL1Q225SBEA');
  const rec = g('USREC');
  const ex = rec ? expansionStats(rec.d, rec.v) : { months: null, avg: null };
  const pce = g('PCEPILFE');
  const unr = g('UNRATE');
  const c4 = avg4(g('ICSA')), c4p = avg4(g('ICSA'), 6);
  return {
    s2s10: L('T10Y2Y'), s3m10: L('T10Y3M'), s2s10_6m: monthsAgo(t2, 6),
    min2s10_12m: rangeOver(t2, 12)?.min ?? null, min2s10_24m: rangeOver(t2, 24)?.min ?? null,
    min3m10_12m: rangeOver(t3, 12)?.min ?? null, min3m10_24m: rangeOver(t3, 24)?.min ?? null,
    d2y_3m: change(g('DGS2'), 3), d10y_3m: change(g('DGS10'), 3), dReal10_3m: change(g('DFII10'), 3), dBE10_3m: change(g('T10YIE'), 3),
    d2y_1m: change(g('DGS2'), 1), d10y_1m: change(g('DGS10'), 1), dReal10_1m: change(g('DFII10'), 1), dBE10_1m: change(g('T10YIE'), 1),
    nfci: L('NFCI'), nfci_3m: change(g('NFCI'), 3), hy: L('BAMLH0A0HYM2'), hy_3m: change(g('BAMLH0A0HYM2'), 3), hyMax12m: rangeOver(g('BAMLH0A0HYM2'), 12)?.max ?? null,
    cfnai3: L('CFNAIMA3'), cfnai3Min12m: rangeOver(g('CFNAIMA3'), 12)?.min ?? null, permitYoY: yoy(g('PERMIT')), phci6m: pctChange(g('USPHCI'), 6), neworderYoY: yoy(g('NEWORDER')),
    unrate: L('UNRATE'), unrate_6m: change(unr, 6), unrateMin36m: rangeOver(unr, 36)?.min ?? null,
    claims4w: c4, claimsChgPct: num(c4) && num(c4p) && c4p > 0 ? (c4 / c4p - 1) * 100 : null, sahm: L('SAHMREALTIME'),
    gdp: L('A191RL1Q225SBEA'), gdpPrev: gdp && gdp.v.length >= 2 ? gdp.v[gdp.v.length - 2] : null,
    corePce: yoy(pce), corePce3m: annualised(pce, 3), fedFunds: L('DFF'),
    usrec: L('USREC'), expansionMonths: ex.months, avgExpansionMonths: ex.avg,
  };
}

export function marketInputs(Y: SeriesMap, x: MacroInputs, ext: Ext): MarketInputs {
  const L = (k: string) => latest(Y[k])?.v ?? null;
  const rel = (a: string, b: string) => { const pa = pctChange(Y[a], 3), pb = pctChange(Y[b], 3); return num(pa) && num(pb) ? pa - pb : null; };
  const du = rel('XLU', 'SPY'), dp = rel('XLP', 'SPY');
  const cg = combine(Y.COPPER, Y.GOLD, 'CUAU', (a, b) => (b > 0 ? a / b : null));
  const dxy = Y.DXY, d200 = sma(dxy, 200), dl = latest(dxy)?.v;
  return {
    breadth200: ext.breadth200, breadth50: ext.breadth50, iwmVsSpy3m: rel('IWM', 'SPY'), defVsSpy3m: num(du) && num(dp) ? (du + dp) / 2 : num(du) ? du : dp,
    vix: L('VIX'), vix3m: L('VIX3M'), vix9d: L('VIX9D'), vix6m: L('VIX6M'), vvix: L('VVIX'), skew: L('SKEW'),
    hy_3m: x.hy_3m, copperGold3m: pctChange(cg, 3), copper3m: pctChange(Y.COPPER, 3), oil3m: pctChange(Y.OIL, 3),
    dxy3m: pctChange(dxy, 3), dxyAbove200: num(d200) && num(dl) ? dl > d200 : null,
    equityRegime: ext.equity?.regime ?? null, equityRegimeLabel: ext.equity?.label ?? null,
  };
}

// ── tiles ──────────────────────────────────────────────────────────────────
interface TileSpec { key: string; label: string; group: string; s: Series | null; unit: '%' | 'bp' | 'pp' | 'idx' | 'k' | '$' | '$B' | 'x'; chgMode: 'bp' | 'pct' | 'abs'; chgMonths: number; source: string; note: string; freq: Freq; scale?: number; status: (v: number) => [Tone, string] }

const band = (v: number, cuts: Array<[number, Tone, string]>, last: [Tone, string]): [Tone, string] => { for (const [c, t, s] of cuts) if (v < c) return [t, s]; return last; };

function tileOf(sp: TileSpec, now: number): Tile {
  const s = sp.s, l = latest(s), k = sp.scale ?? 1;
  const v = l ? l.v * k : null;
  let chg: number | null = null;
  if (s && l) {
    const p = monthsAgo(s, sp.chgMonths);
    if (num(p)) chg = sp.chgMode === 'pct' ? (p !== 0 ? (l.v / p - 1) * 100 : null) : sp.chgMode === 'bp' ? (l.v - p) * 100 : (l.v - p) * k;
  }
  const disp = (x: number) => sp.unit === '%' ? `${x.toFixed(2)}%` : sp.unit === 'bp' ? `${Math.round(x)}bp` : sp.unit === 'pp' ? `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(0)}bp` : sp.unit === 'k' ? `${Math.round(x / 1000)}k` : sp.unit === '$' ? (x >= 1000 ? `$${Math.round(x).toLocaleString('en-US')}` : `$${x.toFixed(2)}`) : sp.unit === '$B' ? `$${(x / 1000).toFixed(2)}T` : sp.unit === 'x' ? x.toFixed(2) : x.toFixed(Math.abs(x) >= 100 ? 1 : 2);
  const chgDisp = !num(chg) ? '—' : sp.chgMode === 'bp' ? `${chg >= 0 ? '+' : '−'}${Math.abs(chg).toFixed(0)}bp` : sp.chgMode === 'pct' ? `${chg >= 0 ? '+' : '−'}${Math.abs(chg).toFixed(1)}%` : `${chg >= 0 ? '+' : '−'}${sp.unit === 'k' ? `${Math.abs(chg / 1000).toFixed(0)}k` : Math.abs(chg).toFixed(2)}`;
  const tl = tail(s, 24, 104);
  const [tone, status] = num(v) ? sp.status(v) : ['neutral', 'not known'] as [Tone, string];
  const stale = !!l && daysBetween(l.d, new Date(now).toISOString().slice(0, 10)) > STALE_DAYS[sp.freq];
  return { key: sp.key, label: sp.label, group: sp.group, value: v, display: num(v) ? disp(v) : 'not known', unit: sp.unit, chg, chgDisplay: chgDisp, chgWindow: sp.chgMonths === 1 ? '1 mo' : `${sp.chgMonths} mo`, z: zScore(s, 5), spark: tl.v.map((x) => +(x * k).toPrecision(5)), sparkD: tl.d, tone, status: stale ? `${status} · data older than usual` : status, source: sp.source, asOf: l?.d ?? null, stale, note: sp.note };
}

export function buildTiles(F: SeriesMap, Y: SeriesMap, now: number): Tile[] {
  const note = (id: string) => FRED_SERIES.find((f) => f.id === id)?.note || YAHOO_SERIES.find((y) => y.key === id)?.note || '';
  const net = (() => { const a = combine(F.WALCL, F.RRPONTSYD, 'NL1', (w, r) => w / 1000 - r); return combine(a, F.WTREGEN, 'NETLIQ', (x, t) => x - t / 1000); })();
  const pceY = yoySeries(F.PCEPILFE, 'COREPCE_YOY'), cpiY = yoySeries(F.CPILFESL, 'CORECPI_YOY');
  const ratio = combine(Y.VIX, Y.VIX3M, 'VIXRATIO', (a, b) => (b > 0 ? a / b : null));
  const cg = combine(Y.COPPER, Y.GOLD, 'CUAU', (a, b) => (b > 0 ? (a / b) * 1000 : null));
  const specs: TileSpec[] = [
    { key: 'DGS10', label: 'US 10-year yield', group: 'Rates & curve', s: F.DGS10 ?? null, unit: '%', chgMode: 'bp', chgMonths: 1, freq: 'D', source: 'FRED DGS10', note: note('DGS10'), status: (v) => band(v, [[3, 'good', 'Low'], [4.5, 'neutral', 'Normal']], ['warn', 'High — pressure on valuations']) },
    { key: 'DGS2', label: 'US 2-year yield', group: 'Rates & curve', s: F.DGS2 ?? null, unit: '%', chgMode: 'bp', chgMonths: 1, freq: 'D', source: 'FRED DGS2', note: note('DGS2'), status: () => ['neutral', 'Where the Fed rate is expected to go'] },
    { key: 'T10Y2Y', label: '10Y − 2Y', group: 'Rates & curve', s: F.T10Y2Y ?? null, unit: 'pp', chgMode: 'bp', chgMonths: 1, freq: 'D', source: 'FRED T10Y2Y', note: note('T10Y2Y'), status: (v) => band(v, [[0, 'bad', 'Inverted'], [0.25, 'warn', 'Flat'], [1.5, 'good', 'Normal slope']], ['good', 'Steep']) },
    { key: 'T10Y3M', label: '10Y − 3M', group: 'Rates & curve', s: F.T10Y3M ?? null, unit: 'pp', chgMode: 'bp', chgMonths: 1, freq: 'D', source: 'FRED T10Y3M', note: note('T10Y3M'), status: (v) => band(v, [[0, 'bad', 'Inverted'], [0.25, 'warn', 'Flat']], ['good', 'Positive']) },
    { key: 'DFII10', label: '10Y real yield', group: 'Rates & curve', s: F.DFII10 ?? null, unit: '%', chgMode: 'bp', chgMonths: 1, freq: 'D', source: 'FRED DFII10', note: note('DFII10'), status: (v) => band(v, [[0.5, 'good', 'Low — helps growth stocks'], [2, 'neutral', 'Normal']], ['warn', 'High — tight for long-duration assets']) },
    { key: 'T10YIE', label: '10Y breakeven inflation', group: 'Inflation', s: F.T10YIE ?? null, unit: '%', chgMode: 'bp', chgMonths: 1, freq: 'D', source: 'FRED T10YIE', note: note('T10YIE'), status: (v) => band(v, [[1.8, 'neutral', 'Low'], [2.5, 'good', 'Anchored (1.8–2.5%)']], ['warn', 'Elevated']) },
    { key: 'DFF', label: 'Fed funds rate', group: 'Rates & curve', s: F.DFF ?? null, unit: '%', chgMode: 'bp', chgMonths: 3, freq: 'D', source: 'FRED DFF', note: note('DFF'), status: () => ['neutral', 'Policy rate'] },
    { key: 'HY', label: 'High-yield spread', group: 'Credit & conditions', s: F.BAMLH0A0HYM2 ?? null, scale: 100, unit: 'bp', chgMode: 'bp', chgMonths: 1, freq: 'D', source: 'FRED BAMLH0A0HYM2', note: note('BAMLH0A0HYM2'), status: (v) => band(v, [[350, 'good', 'Tight — credit calm'], [500, 'neutral', 'Normal'], [700, 'warn', 'Wide']], ['bad', 'Stress']) },
    { key: 'IG', label: 'Investment-grade spread', group: 'Credit & conditions', s: F.BAMLC0A0CM ?? null, scale: 100, unit: 'bp', chgMode: 'bp', chgMonths: 1, freq: 'D', source: 'FRED BAMLC0A0CM', note: note('BAMLC0A0CM'), status: (v) => band(v, [[120, 'good', 'Tight'], [180, 'neutral', 'Normal']], ['warn', 'Wide']) },
    { key: 'NFCI', label: 'Financial conditions', group: 'Credit & conditions', s: F.NFCI ?? null, unit: 'idx', chgMode: 'abs', chgMonths: 3, freq: 'W', source: 'FRED NFCI', note: note('NFCI'), status: (v) => band(v, [[-0.3, 'good', 'Loose'], [0, 'neutral', 'A little easy'], [0.5, 'warn', 'Tight']], ['bad', 'Very tight']) },
    { key: 'STLFSI4', label: 'Financial stress', group: 'Credit & conditions', s: F.STLFSI4 ?? null, unit: 'idx', chgMode: 'abs', chgMonths: 3, freq: 'W', source: 'FRED STLFSI4', note: note('STLFSI4'), status: (v) => band(v, [[0, 'good', 'Below normal'], [1, 'warn', 'Above normal']], ['bad', 'High stress']) },
    { key: 'NETLIQ', label: 'Net liquidity', group: 'Credit & conditions', s: net, unit: '$B', chgMode: 'pct', chgMonths: 3, freq: 'W', source: 'Derived: FRED WALCL − RRPONTSYD − WTREGEN', note: 'Fed balance sheet minus reverse repo minus the Treasury’s cash. Rising = more money in markets.', status: () => ['neutral', 'Liquidity in the system'] },
    { key: 'UNRATE', label: 'Unemployment', group: 'Labour', s: F.UNRATE ?? null, unit: '%', chgMode: 'abs', chgMonths: 6, freq: 'M', source: 'FRED UNRATE', note: note('UNRATE'), status: (v) => band(v, [[4.5, 'good', 'Low'], [5.5, 'warn', 'Rising slack']], ['bad', 'High']) },
    { key: 'ICSA', label: 'Initial jobless claims', group: 'Labour', s: F.ICSA ?? null, unit: 'k', chgMode: 'pct', chgMonths: 3, freq: 'W', source: 'FRED ICSA', note: note('ICSA'), status: (v) => band(v, [[260_000, 'good', 'Low layoffs'], [330_000, 'warn', 'Rising']], ['bad', 'Recession-like']) },
    { key: 'CCSA', label: 'Continuing claims', group: 'Labour', s: F.CCSA ?? null, unit: 'k', chgMode: 'pct', chgMonths: 3, freq: 'W', source: 'FRED CCSA', note: note('CCSA'), status: () => ['neutral', 'People still claiming'] },
    { key: 'SAHM', label: 'Sahm rule', group: 'Labour', s: F.SAHMREALTIME ?? null, unit: 'idx', chgMode: 'abs', chgMonths: 3, freq: 'M', source: 'FRED SAHMREALTIME', note: note('SAHMREALTIME'), status: (v) => band(v, [[0.3, 'good', 'Calm'], [0.5, 'warn', 'Warning zone']], ['bad', 'Triggered']) },
    { key: 'GDP', label: 'Real GDP growth', group: 'Growth', s: F.A191RL1Q225SBEA ?? null, unit: '%', chgMode: 'abs', chgMonths: 3, freq: 'Q', source: 'FRED A191RL1Q225SBEA', note: note('A191RL1Q225SBEA'), status: (v) => band(v, [[0, 'bad', 'Shrinking'], [1, 'warn', 'Stall speed'], [2, 'neutral', 'Below trend']], ['good', 'Solid']) },
    { key: 'CFNAI', label: 'Chicago Fed activity', group: 'Growth', s: F.CFNAIMA3 ?? null, unit: 'idx', chgMode: 'abs', chgMonths: 3, freq: 'M', source: 'FRED CFNAIMA3', note: note('CFNAIMA3'), status: (v) => band(v, [[-0.7, 'bad', 'Recession line'], [-0.35, 'warn', 'Below trend'], [0.2, 'neutral', 'Near trend']], ['good', 'Above trend']) },
    { key: 'PERMIT', label: 'Building permits', group: 'Growth', s: F.PERMIT ?? null, unit: 'idx', chgMode: 'pct', chgMonths: 12, freq: 'M', source: 'FRED PERMIT', note: note('PERMIT'), status: () => ['neutral', 'Thousands a year, annualised'] },
    { key: 'UMCSENT', label: 'Consumer sentiment', group: 'Growth', s: F.UMCSENT ?? null, unit: 'idx', chgMode: 'abs', chgMonths: 3, freq: 'M', source: 'FRED UMCSENT', note: note('UMCSENT'), status: (v) => band(v, [[60, 'warn', 'Gloomy'], [85, 'neutral', 'Average']], ['good', 'Upbeat']) },
    { key: 'COREPCE', label: 'Core PCE inflation', group: 'Inflation', s: pceY, unit: '%', chgMode: 'abs', chgMonths: 3, freq: 'M', source: 'Derived: FRED PCEPILFE, year on year', note: note('PCEPILFE'), status: (v) => band(v, [[1.8, 'neutral', 'Below target'], [2.3, 'good', 'Near 2% target'], [3, 'warn', 'Above target']], ['bad', 'Well above target']) },
    { key: 'CORECPI', label: 'Core CPI inflation', group: 'Inflation', s: cpiY, unit: '%', chgMode: 'abs', chgMonths: 3, freq: 'M', source: 'Derived: FRED CPILFESL, year on year', note: '', status: (v) => band(v, [[2.5, 'good', 'Near target'], [3.5, 'warn', 'Above target']], ['bad', 'High']) },
    { key: 'MORT', label: '30-year mortgage', group: 'Rates & curve', s: F.MORTGAGE30US ?? null, unit: '%', chgMode: 'bp', chgMonths: 3, freq: 'W', source: 'FRED MORTGAGE30US', note: '', status: (v) => band(v, [[5, 'good', 'Affordable'], [6.5, 'neutral', 'Normal']], ['warn', 'Expensive']) },
    { key: 'VIX', label: 'VIX', group: 'Volatility', s: Y.VIX ?? null, unit: 'idx', chgMode: 'abs', chgMonths: 1, freq: 'D', source: 'Yahoo ^VIX', note: note('VIX'), status: (v) => band(v, [[15, 'good', 'Calm'], [20, 'neutral', 'Normal'], [30, 'warn', 'Nervous']], ['bad', 'Fear']) },
    { key: 'VIXRATIO', label: 'VIX ÷ VIX 3-month', group: 'Volatility', s: ratio, unit: 'x', chgMode: 'abs', chgMonths: 1, freq: 'D', source: 'Derived: Yahoo ^VIX ÷ ^VIX3M', note: 'Below 1 = normal (contango). Above 1 = near-term fear (backwardation).', status: (v) => band(v, [[0.9, 'good', 'Contango — calm'], [1, 'warn', 'Flat — watch']], ['bad', 'Backwardation — stress']) },
    { key: 'VVIX', label: 'VVIX', group: 'Volatility', s: Y.VVIX ?? null, unit: 'idx', chgMode: 'abs', chgMonths: 1, freq: 'D', source: 'Yahoo ^VVIX', note: note('VVIX'), status: (v) => band(v, [[90, 'good', 'Low'], [110, 'neutral', 'Normal']], ['warn', 'Elevated']) },
    { key: 'SKEW', label: 'SKEW', group: 'Volatility', s: Y.SKEW ?? null, unit: 'idx', chgMode: 'abs', chgMonths: 1, freq: 'D', source: 'Yahoo ^SKEW', note: note('SKEW'), status: (v) => band(v, [[130, 'good', 'Little tail hedging'], [145, 'neutral', 'Normal']], ['warn', 'Heavy tail hedging']) },
    { key: 'DXY', label: 'US dollar index', group: 'Cross-asset', s: Y.DXY ?? null, unit: 'idx', chgMode: 'pct', chgMonths: 1, freq: 'D', source: 'Yahoo DX-Y.NYB', note: note('DXY'), status: (v) => band(v, [[95, 'good', 'Weak dollar'], [103, 'neutral', 'Normal']], ['warn', 'Strong dollar']) },
    { key: 'COPPER', label: 'Copper', group: 'Cross-asset', s: Y.COPPER ?? null, unit: '$', chgMode: 'pct', chgMonths: 1, freq: 'D', source: 'Yahoo HG=F', note: note('COPPER'), status: () => ['neutral', '$ per pound'] },
    { key: 'GOLD', label: 'Gold', group: 'Cross-asset', s: Y.GOLD ?? null, unit: '$', chgMode: 'pct', chgMonths: 1, freq: 'D', source: 'Yahoo GC=F', note: '', status: () => ['neutral', '$ per ounce'] },
    { key: 'OIL', label: 'WTI crude', group: 'Cross-asset', s: Y.OIL ?? null, unit: '$', chgMode: 'pct', chgMonths: 1, freq: 'D', source: 'Yahoo CL=F', note: '', status: (v) => band(v, [[60, 'good', 'Cheap'], [85, 'neutral', 'Fair']], ['warn', 'Expensive']) },
    { key: 'CUAU', label: 'Copper ÷ gold (×1000)', group: 'Cross-asset', s: cg, unit: 'x', chgMode: 'pct', chgMonths: 3, freq: 'D', source: 'Derived: Yahoo HG=F ÷ GC=F', note: 'Rising = growth optimism; falling = investors prefer safety.', status: () => ['neutral', 'Growth vs safety'] },
  ];
  return specs.map((sp) => tileOf(sp, now));
}

export interface Caps { US: Map<string, { mc: number | null; n: string }>; IN: Map<string, { mc: number | null; n: string }> }

export function buildPayload(F: SeriesMap, Y: SeriesMap, ext: Ext, caps: Caps | null, meta: { fredAt: string | null; marketAt: string | null; now?: number }): MacroPayload {
  const now = meta.now ?? Date.now();
  const x = macroInputs(F);
  const cycle = classifyCycle(x);
  const m = marketInputs(Y, x, ext);
  const tilt = riskTilt(m, cycle);
  const curve3 = classifyCurve({ d2: x.d2y_3m, d10: x.d10y_3m, dReal: x.dReal10_3m, dBE: x.dBE10_3m, invertedRecently: cycle.flags.resteep || cycle.flags.inverted, labourWeak: cycle.flags.labourSoft, window: '3 months' });
  const curve1 = classifyCurve({ d2: x.d2y_1m, d10: x.d10y_1m, dReal: x.dReal10_1m, dBE: x.dBE10_1m, invertedRecently: cycle.flags.resteep || cycle.flags.inverted, labourWeak: cycle.flags.labourSoft, window: '1 month' });
  const termRatio = num(m.vix) && num(m.vix3m) && m.vix3m > 0 ? m.vix / m.vix3m : null;
  const sub = subRegime({ hy_3m: x.hy_3m, d2y_3m: x.d2y_3m, d10y_3m: x.d10y_3m, dBE10_3m: x.dBE10_3m, sahm: x.sahm, termRatio, copper3m: m.copper3m, oil3m: m.oil3m, corePce: x.corePce, corePce3m: x.corePce3m, cfnai3: x.cfnai3, breadth200: m.breadth200 }, cycle, curve3, tilt.tilt);
  const cop = Y.COPPER ?? null, c200 = sma(cop, 200), cl = latest(cop)?.v;
  const ti: TriggerInputs = { dReal10_1m: x.dReal10_1m, dReal10_3m: x.dReal10_3m, dxy3m: m.dxy3m, dxyAbove200: m.dxyAbove200, hy: x.hy, hy_3m: x.hy_3m, breadth200: m.breadth200, breadth200Chg: num(ext.breadth200) && num(ext.breadth200MonthAgo) ? ext.breadth200 - ext.breadth200MonthAgo : null, copperAbove200: num(c200) && num(cl) ? cl > c200 : null, copper3m: m.copper3m, neworderYoY: x.neworderYoY, copperVol1m: vol(cop) };
  const a = typeAChecks(ti), b = typeBChecks(ti), avoid = avoidZone(ti, curve3);
  const capOf = (t: string, mk: 'US' | 'IN') => { const r = caps?.[mk].get(t); const cap = r?.mc ?? null; return { t, mkt: mk, cap, name: r?.n ?? null, size: (cap == null ? 'not known' : (mk === 'US' ? cap < 10_000 : cap < 30_000) ? 'small/mid' : 'large') as 'small/mid' | 'large' | 'not known' }; };
  const sizeRank = { 'small/mid': 0, 'not known': 1, large: 2 } as const;
  const themes = THEMES.map((t) => ({
    id: t.id, name: t.name, type: t.type, best: t.best, avoidIn: t.avoidIn, note: t.note, read: themeStatus(t, cycle.phase, a, b, avoid, tilt.tilt),
    examples: [...t.us.map((s) => capOf(s, 'US')), ...(t.india || []).map((s) => capOf(s, 'IN'))].sort((p, q) => sizeRank[p.size] - sizeRank[q.size]),
  }));
  const pt = (id: string) => { const s = F[id] ?? null; return { now: latest(s)?.v ?? null, m3: monthsAgo(s, 3), y1: monthsAgo(s, 12) }; };
  const points = [['3M', 'DGS3MO'], ['1Y', 'DGS1'], ['2Y', 'DGS2'], ['5Y', 'DGS5'], ['10Y', 'DGS10'], ['30Y', 'DGS30']].map(([mm, id]) => ({ m: mm, ...pt(id) }));
  const sp2 = tail(F.T10Y2Y, 120, 260);
  const s3 = F.T10Y3M ?? null;
  const spreads = { d: sp2.d, s2s10: sp2.v, s3m10: sp2.d.map((d) => { if (!s3) return null; let lo = 0, hi = s3.d.length - 1, ans = -1; while (lo <= hi) { const md = (lo + hi) >> 1; if (s3.d[md] <= d) { ans = md; lo = md + 1; } else hi = md - 1; } return ans >= 0 ? s3.v[ans] : null; }) };
  const vixPts = [['VIX9D', '9 days'], ['VIX', '30 days'], ['VIX3M', '3 months'], ['VIX6M', '6 months']].map(([k, label]) => ({ k, label, now: latest(Y[k])?.v ?? null, m1: monthsAgo(Y[k], 1) }));
  const ratioS = combine(Y.VIX, Y.VIX3M, 'R', (p, q) => (q > 0 ? p / q : null));
  const rt = tail(ratioS, 12, 250);
  const vixState = termRatio == null ? 'not known' : termRatio >= 1 ? 'Backwardation — near-term fear is higher than longer-term. Stress now.' : termRatio >= 0.9 ? 'Flat — calm is fading. Watch closely.' : 'Contango — normal, calm markets.';
  const missingSeries = [
    ...FRED_SERIES.filter((f) => !F[f.id]).map((f) => `FRED ${f.id} (${f.label})`),
    ...YAHOO_SERIES.filter((y) => !Y[y.key]).map((y) => `Yahoo ${y.sym} (${y.label})`),
    ...(ext.equity ? [] : ['Market Leadership regime (its cache was not ready)']),
  ];
  const sources: MacroPayload['sources'] = [
    ...FRED_SERIES.map((f) => ({ id: f.id, from: 'FRED' as const, label: f.label, asOf: latest(F[f.id])?.d ?? null })),
    ...YAHOO_SERIES.map((y) => ({ id: y.sym, from: 'Yahoo' as const, label: y.label, asOf: latest(Y[y.key])?.d ?? null })),
    { id: 'breadth', from: 'Market Leadership' as const, label: 'US breadth (% above 200-day) + equity regime', asOf: ext.equity ? 'cached' : null },
  ];
  return {
    v: MACRO_VERSION, builtAt: new Date(now).toISOString(), fredAt: meta.fredAt, marketAt: meta.marketAt,
    cycle, tilt, dual: dualLabel(cycle, tilt.tilt), sub,
    curve: { now: curve3, month: curve1, points, spreads },
    vix: { points: vixPts, ratio: { d: rt.d, v: rt.v.map((q) => +q.toFixed(3)) }, ratioNow: termRatio == null ? null : +termRatio.toFixed(3), state: vixState },
    tiles: buildTiles(F, Y, now), triggers: { a, b, avoid }, themes,
    playbook: { phases: PHASE_GUIDE, subs: SUB_GUIDE, types: TYPE_INFO, rules: GOLDEN_RULES },
    equity: ext.equity, missingSeries, sources,
  };
}
