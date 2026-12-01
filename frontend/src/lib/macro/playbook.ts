// zzz1310f — RADHEV MACRO "Cycle Playbook" (old Tab 17, v2.0) ported: phase guide, late-cycle sub-regimes, theme types
// A / B / C, hard entry triggers, avoid zone, regime-weighted sizing, the 25-theme universe and the golden rules.
// Improved: theme status and trigger checks are worked out from live data (the old tab had a typed-in "current status"
// column); checks that macro data cannot answer (order books, earnings revisions, fiscal driver) are shown as YOUR check,
// never ticked for you.
import { num } from './series';
import type { Phase } from './classify';
import type { Tilt, SubRegime } from './tilt';
import type { CurveRead } from './curve';

export interface PhaseGuide { phase: Phase; duration: string; spx: string; feel: string; buy: string[]; avoid: string[]; sectorsOver: string[]; sectorsUnder: string[]; lesson: string }

/** Rough historical averages (US, post-1945, Fidelity-style business-cycle studies). Shown as rough, not precise. */
export const PHASE_GUIDE: PhaseGuide[] = [
  { phase: 'early', duration: '≈ 1 year', spx: '≈ +20% a year', feel: 'Bad news everywhere, but it is getting less bad. Rates are low, unemployment is high and starting to fall.',
    buy: ['True cyclicals: banks, homebuilders, autos, industrials, materials', 'Small caps — they gain most from cheap money', 'Consumer discretionary bought at depressed prices', 'High-yield credit as spreads come off their peak'],
    avoid: ['Defensives (utilities, staples) — they lag the rebound', 'Last cycle’s winners and story stocks', '"Themes" without earnings — this is a cyclical rally, not a theme rally'],
    sectorsOver: ['Financials', 'Consumer discretionary', 'Industrials', 'Materials', 'Real estate', 'Technology'], sectorsUnder: ['Utilities', 'Consumer staples', 'Health care', 'Energy'],
    lesson: 'Pradeep Bonde’s lesson: early cycle pays the beaten-down cyclicals. Buying theme stocks (or second-rate "story" names like mattress makers) instead of true cyclicals lost money.' },
  { phase: 'mid', duration: '≈ 3 years (longest phase)', spx: '≈ +14% a year', feel: 'Steady growth, profits rising, the Fed is near neutral. Corrections are buying chances.',
    buy: ['Quality growth and technology with rising earnings', 'Industrials and capex beneficiaries', 'Stock-specific winners: earnings beats and guidance raises (the site’s Conviction Beats)', 'Small and mid caps with real earnings growth'],
    avoid: ['Paying any price — returns are lower than early cycle', 'Deep-value traps in shrinking industries', 'Over-hedging: mid cycles are long'],
    sectorsOver: ['Technology', 'Communication services', 'Industrials'], sectorsUnder: ['Materials', 'Utilities'],
    lesson: 'Mid cycle is the longest phase. Most corrections in it are buying chances, not the end.' },
  { phase: 'late', duration: '≈ 1.5 years', spx: '≈ +5% a year, wide swings', feel: 'Growth slows, inflation is sticky, the Fed is tight, the curve is flat or inverted. Narrow leadership.',
    buy: ['Theme leaders with real demand (defence, power grid, nuclear) — themes run hardest late, says Bonde', 'Energy and materials if inflationary', 'Quality, cash-rich, low-debt companies', 'Defensives as ballast'],
    avoid: ['Highly leveraged cyclicals', 'Broad small-cap beta', 'Big position sizes in rolling-slowdown phases', 'Long-duration (Type A) themes when real yields rise'],
    sectorsOver: ['Energy', 'Materials', 'Health care', 'Consumer staples', 'Utilities'], sectorsUnder: ['Technology', 'Consumer discretionary'],
    lesson: 'Late cycle is where theme stocks make their biggest run-ups — and where most accounts get hurt when the cycle turns. Size by the regime, not by the story.' },
  { phase: 'contraction', duration: '≈ 10 months', spx: '≈ −15% peak to trough (often −30%+ in real bear markets)', feel: 'Profits fall, unemployment rises, the Fed cuts. Stocks usually bottom BEFORE the economy does.',
    buy: ['Cash and long Treasuries', 'Defensives: staples, utilities, health care', 'Gold', 'A buy list for the recovery — unemployment peaking is the classic entry'],
    avoid: ['Catching falling knives in cyclicals too early', 'Leverage', 'Story stocks and speculation (ARKK fell −81%)', 'Waiting for good news — the bottom comes on bad news'],
    sectorsOver: ['Consumer staples', 'Utilities', 'Health care'], sectorsUnder: ['Industrials', 'Technology', 'Financials', 'Consumer discretionary'],
    lesson: 'Siegel and Templeton: the best returns start in the depths of recessions, when unemployment is still rising.' },
];

export interface SubGuide { sub: SubRegime; signature: string; behaviour: string; risk: string; trade: string[]; avoid: string[] }
export const SUB_GUIDE: SubGuide[] = [
  { sub: 'INFLATIONARY_LATE', signature: 'Commodities up, yields up, dollar mixed', behaviour: 'Energy and materials lead', risk: 'Valuations of growth stocks shrink', trade: ['Energy, energy services', 'Materials, copper, critical minerals', 'Defence and capex (Type B)'], avoid: ['Long-duration growth (Type A)', 'Bonds'] },
  { sub: 'DISINFLATIONARY_LATE', signature: 'Yields down, inflation down', behaviour: 'Quality growth and defensives both do well', risk: 'A "soft landing" that turns out false', trade: ['Quality growth (Type C)', 'Defensives', 'Long bonds'], avoid: ['Commodity producers', 'Deep cyclicals'] },
  { sub: 'ROLLING_SLOWDOWN', signature: 'Curve steepening for a bad reason, patchy data', behaviour: 'Rotations, no clear trend', risk: 'Whipsaws — the hardest regime; where most accounts get destroyed', trade: ['Only Type B themes with order books', 'Small positions, quick to cut', 'Cash as a position'], avoid: ['Large sizes', 'Chasing breakouts', 'Speculative (Type A) themes'] },
  { sub: 'PRE_RECESSION', signature: 'Spreads up, yields down fast', behaviour: 'Bonds rally, stocks fragile', risk: 'Liquidity trap — cuts do not help yet', trade: ['Treasuries', 'Gold', 'Staples, utilities, health care'], avoid: ['Cyclicals', 'Credit', 'Leverage', 'Small caps'] },
];

export type ThemeType = 'A' | 'B' | 'C';
export const TYPE_INFO: Record<ThemeType, { name: string; short: string; needs: string; why: string }> = {
  A: { name: 'Type A · Liquidity / duration', short: 'Liquidity', needs: 'Falling real yields, a weaker dollar, calm credit, widening breadth — ALL four.', why: 'Most of the value is far in the future, so the price depends on interest rates and risk appetite. Multiple-expansion assets.' },
  B: { name: 'Type B · Capex / scarcity', short: 'Capex', needs: '3 of 4: firm commodities, visible order books, a fiscal / geopolitical driver, steady earnings estimates.', why: 'Cash flow from real, physical demand and policy spending. Works across most of the cycle.' },
  C: { name: 'Type C · Hybrid', short: 'Hybrid', needs: 'Earnings delivery AND acceptable liquidity (at least 2 of the 4 Type A conditions).', why: 'Real earnings but also a high valuation. Where big institutional money concentrates.' },
};

export interface ThemeDef { id: string; name: string; type: ThemeType; best: Phase[]; avoidIn: Phase[]; us: string[]; india?: string[]; note: string }

/** The 25-theme universe of the old Playbook v2.0 (21 named there + AI software, copper, biotech, data centres). Example tickers only —
 *  the page tags each with its live market cap from the stock-screener snapshot and puts small / mid caps first. */
export const THEMES: ThemeDef[] = [
  { id: 'ai-infra', name: 'AI infrastructure', type: 'C', best: ['mid', 'late'], avoidIn: ['contraction'], us: ['VRT', 'CLS', 'CRDO', 'ALAB', 'NVDA', 'ANET'], note: 'Chips, networking, servers. Needs earnings and liquidity.' },
  { id: 'semis', name: 'Semiconductors & equipment', type: 'C', best: ['early', 'mid'], avoidIn: ['contraction'], us: ['KLIC', 'VECO', 'UCTT', 'ACMR', 'AMKR', 'ENTG', 'LSCC'], note: 'Deeply cyclical inventory swings around a growth trend.' },
  { id: 'ai-software', name: 'AI software / SaaS', type: 'A', best: ['early', 'mid'], avoidIn: ['late', 'contraction'], us: ['PATH', 'AI', 'BBAI', 'SOUN', 'PLTR'], note: 'Long-duration growth. Very sensitive to real yields.' },
  { id: 'defence', name: 'Defence', type: 'B', best: ['mid', 'late', 'contraction'], avoidIn: [], us: ['KRMN', 'KTOS', 'AVAV', 'MRCY', 'LMT'], india: ['BEL', 'HAL', 'DATAPATTNS', 'ASTRAMICRO'], note: 'Budgets and wars, not the business cycle.' },
  { id: 'nuclear', name: 'Nuclear & uranium', type: 'B', best: ['mid', 'late'], avoidIn: [], us: ['LEU', 'CCJ', 'UEC', 'BWXT', 'SMR', 'OKLO'], note: 'Power scarcity and policy support.' },
  { id: 'grid', name: 'Power grid & electrification', type: 'B', best: ['mid', 'late'], avoidIn: [], us: ['POWL', 'PWR', 'AYI', 'ATKR', 'GEV'], india: ['TARIL', 'POWERINDIA', 'APARINDS', 'VOLTAMP'], note: 'Transformers, switchgear, utility capex. Order books matter.' },
  { id: 'robotics', name: 'Robotics & automation', type: 'C', best: ['early', 'mid'], avoidIn: ['contraction'], us: ['SYM', 'TER', 'CGNX', 'ROK', 'ISRG'], note: 'Labour scarcity theme with cyclical capex exposure.' },
  { id: 'cyber', name: 'Cybersecurity', type: 'B', best: ['mid', 'late'], avoidIn: [], us: ['RPD', 'TENB', 'S', 'CRWD', 'PANW'], note: 'Spending that companies rarely cut.' },
  { id: 'glp1', name: 'GLP-1 / obesity', type: 'C', best: ['mid', 'late'], avoidIn: [], us: ['VKTX', 'HIMS', 'LLY', 'NVO'], note: 'Real demand; valuations high.' },
  { id: 'energy-services', name: 'Energy services', type: 'B', best: ['late'], avoidIn: ['contraction'], us: ['TDW', 'WHD', 'NOV', 'SLB'], note: 'Late-cycle and inflationary-regime winner.' },
  { id: 'gold', name: 'Gold & gold miners', type: 'B', best: ['late', 'contraction'], avoidIn: ['early'], us: ['KGC', 'AGI', 'EGO', 'NEM', 'GLD'], note: 'Hedge for falling real yields and stress.' },
  { id: 'infra', name: 'Infrastructure & engineering', type: 'B', best: ['early', 'mid', 'late'], avoidIn: [], us: ['STRL', 'PRIM', 'ROAD', 'MTZ'], india: ['KPIL', 'NCC', 'PNCINFRA'], note: 'Fiscal spending; backlog-driven.' },
  { id: 'space', name: 'Space', type: 'A', best: ['early', 'mid'], avoidIn: ['late', 'contraction'], us: ['RKLB', 'ASTS', 'LUNR', 'PL'], note: 'Mostly pre-profit. Liquidity-driven.' },
  { id: 'quantum', name: 'Quantum computing', type: 'A', best: ['early', 'mid'], avoidIn: ['late', 'contraction'], us: ['IONQ', 'RGTI', 'QBTS'], note: 'Pure story stage. Only when liquidity is abundant.' },
  { id: 'crypto', name: 'Crypto', type: 'A', best: ['early', 'mid'], avoidIn: ['contraction'], us: ['COIN', 'MSTR', 'MARA', 'IBIT'], note: 'The most liquidity-sensitive asset.' },
  { id: 'rare-earths', name: 'Rare earths & critical minerals', type: 'B', best: ['mid', 'late'], avoidIn: ['contraction'], us: ['MP', 'USAR', 'UUUU'], note: 'Supply security, China export controls.' },
  { id: 'solar', name: 'Solar', type: 'A', best: ['early'], avoidIn: ['late', 'contraction'], us: ['ARRY', 'SHLS', 'NXT', 'FSLR'], india: ['WAAREEENER', 'PREMIERENE'], note: 'Rate-sensitive financing; policy risk.' },
  { id: 'ev', name: 'Electric vehicles', type: 'A', best: ['early'], avoidIn: ['late', 'contraction'], us: ['RIVN', 'LCID', 'TSLA'], note: 'Capital-hungry; Rivian fell −90% from its peak.' },
  { id: 'cannabis', name: 'Cannabis', type: 'A', best: ['early'], avoidIn: ['mid', 'late', 'contraction'], us: ['TLRY', 'CGC', 'MSOS'], note: 'Regulation story; trades only on liquidity spikes.' },
  { id: 'india', name: 'India equities', type: 'C', best: ['early', 'mid'], avoidIn: ['contraction'], us: ['INDA', 'SMIN'], note: 'Domestic growth story, hurt by a strong dollar and FII outflows.' },
  { id: 'japan', name: 'Japan equities', type: 'C', best: ['mid'], avoidIn: ['contraction'], us: ['EWJ', 'DXJ'], note: 'Governance reform; sensitive to the yen.' },
  { id: 'reshoring', name: 'Reshoring / CHIPS Act', type: 'B', best: ['mid', 'late'], avoidIn: [], us: ['FIX', 'EME', 'MYRG', 'ATS'], note: 'Factory building in the US; multi-year backlogs.' },
  { id: 'copper', name: 'Copper', type: 'B', best: ['early', 'late'], avoidIn: ['contraction'], us: ['FCX', 'SCCO', 'ERO', 'COPX'], note: 'Electrification demand meets slow mine supply.' },
  { id: 'biotech', name: 'Biotech', type: 'A', best: ['early'], avoidIn: ['late'], us: ['XBI', 'MDGL', 'KRYS'], note: 'Small biotech needs cheap funding.' },
  { id: 'data-centres', name: 'Data centres & cooling', type: 'C', best: ['mid', 'late'], avoidIn: ['contraction'], us: ['MOD', 'NVT', 'VRT', 'EQIX'], india: ['NETWEB', 'ANANTRAJ'], note: 'Power, cooling and space for AI.' },
];

// ── entry triggers ─────────────────────────────────────────────────────────
export type CheckState = 'met' | 'not met' | 'not known' | 'your check';
export interface Check { key: string; label: string; state: CheckState; value: string; source: string }

export interface TriggerInputs {
  dReal10_1m: number | null; dReal10_3m: number | null; dxy3m: number | null; dxyAbove200: boolean | null; hy: number | null; hy_3m: number | null;
  breadth200: number | null; breadth200Chg: number | null; copperAbove200: boolean | null; copper3m: number | null; neworderYoY: number | null;
  copperVol1m: number | null;
}

const fmt = (v: number | null, dp = 2, unit = '') => (num(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(dp)}${unit}` : 'not known');

export function typeAChecks(x: TriggerInputs): Check[] {
  const st = (b: boolean | null): CheckState => (b == null ? 'not known' : b ? 'met' : 'not met');
  const realDown = num(x.dReal10_1m) || num(x.dReal10_3m) ? ((x.dReal10_3m ?? x.dReal10_1m)! < -0.05) : null;
  const usdDown = num(x.dxy3m) ? x.dxy3m < 0 && x.dxyAbove200 !== true : null;
  const hyOk = num(x.hy) ? x.hy < 4 && (!num(x.hy_3m) || x.hy_3m < 0.5) : null;
  const breadthUp = num(x.breadth200) ? x.breadth200 >= 50 && (!num(x.breadth200Chg) || x.breadth200Chg >= 0) : null;
  return [
    { key: 'real', label: 'Real yields falling', state: st(realDown), value: `10Y TIPS ${fmt(x.dReal10_3m ?? x.dReal10_1m, 2, 'pp')} (3 mo)`, source: 'FRED DFII10' },
    { key: 'usd', label: 'US dollar weakening', state: st(usdDown), value: `DXY ${fmt(x.dxy3m, 1, '%')} (3 mo)${x.dxyAbove200 == null ? '' : x.dxyAbove200 ? ', above 200-day' : ', below 200-day'}`, source: 'Yahoo DX-Y.NYB' },
    { key: 'hy', label: 'Credit calm (junk spread < 4%, not widening)', state: st(hyOk), value: num(x.hy) ? `${x.hy.toFixed(2)}% (${fmt(x.hy_3m, 2, 'pp')} 3 mo)` : 'not known', source: 'FRED BAMLH0A0HYM2' },
    { key: 'breadth', label: 'Breadth expanding (≥ 50% above 200-day, rising)', state: st(breadthUp), value: num(x.breadth200) ? `${x.breadth200.toFixed(0)}%${num(x.breadth200Chg) ? ` (${fmt(x.breadth200Chg, 0, 'pts')} vs a month ago)` : ''}` : 'not known', source: 'Market Leadership breadth' },
  ];
}

export function typeBChecks(x: TriggerInputs): Check[] {
  const firm = num(x.copper3m) || x.copperAbove200 != null ? (x.copperAbove200 === true || (num(x.copper3m) && x.copper3m > -5)) : null;
  return [
    { key: 'commod', label: 'Commodities firm (not collapsing)', state: firm == null ? 'not known' : firm ? 'met' : 'not met', value: `copper ${fmt(x.copper3m, 1, '%')} (3 mo)${x.copperAbove200 == null ? '' : x.copperAbove200 ? ', above 200-day' : ', below 200-day'}`, source: 'Yahoo HG=F' },
    { key: 'orders', label: 'Visible order books / backlog', state: 'your check', value: num(x.neworderYoY) ? `macro proxy: core capex orders ${fmt(x.neworderYoY, 1, '%')} y/y` : 'check the company’s order book', source: 'Company filings (proxy: FRED NEWORDER)' },
    { key: 'fiscal', label: 'Fiscal or geopolitical driver present', state: 'your check', value: 'budgets, wars, policy', source: 'Your judgement' },
    { key: 'revisions', label: 'Earnings estimates steady or rising', state: 'your check', value: 'see Guidance Upgrades / Conviction Beats', source: 'Your judgement' },
  ];
}

export interface AvoidRead { checks: Check[]; hits: number; known: number; inZone: boolean }
export function avoidZone(x: TriggerInputs, curve: CurveRead): AvoidRead {
  const badSteep = curve.move == null ? null : curve.verdict === 'bad' && /steepener/.test(curve.move);
  const narrow = num(x.breadth200) ? x.breadth200 < 50 : null;
  const usdStrong = num(x.dxy3m) ? x.dxy3m > 3 || (x.dxyAbove200 === true && x.dxy3m > 0) : null;
  const choppy = num(x.copperVol1m) && num(x.copper3m) ? x.copperVol1m > 25 && Math.abs(x.copper3m) < 5 : null;
  const st = (b: boolean | null): CheckState => (b == null ? 'not known' : b ? 'met' : 'not met');
  const checks: Check[] = [
    { key: 'steep', label: 'Curve steepening for a bad reason', state: st(badSteep), value: curve.label, source: 'FRED DGS2 / DGS10' },
    { key: 'narrow', label: 'Breadth narrow (< 50% above 200-day)', state: st(narrow), value: num(x.breadth200) ? `${x.breadth200.toFixed(0)}%` : 'not known', source: 'Market Leadership breadth' },
    { key: 'usd', label: 'US dollar strong', state: st(usdStrong), value: `DXY ${fmt(x.dxy3m, 1, '%')} (3 mo)`, source: 'Yahoo DX-Y.NYB' },
    { key: 'chop', label: 'Commodities volatile, not trending', state: st(choppy), value: num(x.copperVol1m) ? `copper 1-mo volatility ${x.copperVol1m.toFixed(0)}% a year, 3-mo move ${fmt(x.copper3m, 1, '%')}` : 'not known', source: 'Yahoo HG=F' },
  ];
  const hits = checks.filter((c) => c.state === 'met').length, known = checks.filter((c) => c.state !== 'not known').length;
  return { checks, hits, known, inZone: hits >= 3 };
}

// ── theme status ───────────────────────────────────────────────────────────
export type ThemeStatus = 'GO' | 'SELECTIVE' | 'WAIT' | 'AVOID';
export const STATUS_HELP: Record<ThemeStatus, string> = {
  GO: 'In season and its conditions are met.', SELECTIVE: 'Partly aligned. Only the strongest names, smaller size.',
  WAIT: 'Conditions not met yet. Watch list only.', AVOID: 'Out of season for this phase or blocked by the avoid zone.',
};
export interface ThemeRead { id: string; status: ThemeStatus; alignment: 'aligned' | 'partial' | 'misaligned'; reasons: string[] }

export function themeStatus(t: ThemeDef, phase: Phase | null, a: Check[], b: Check[], avoid: AvoidRead, tilt: Tilt): ThemeRead {
  const reasons: string[] = [];
  const aMet = a.filter((c) => c.state === 'met').length, aKnown = a.filter((c) => c.state !== 'not known').length;
  const inSeason = phase ? t.best.includes(phase) : false, outSeason = phase ? t.avoidIn.includes(phase) : false;
  if (!phase) reasons.push('cycle phase not known');
  else reasons.push(inSeason ? 'in season for this phase' : outSeason ? 'out of season for this phase' : 'neutral for this phase');
  let gate: 'pass' | 'partial' | 'fail';
  if (t.type === 'A') { gate = aMet === 4 ? 'pass' : aMet >= 3 ? 'partial' : 'fail'; reasons.push(`liquidity checks ${aMet}/4 met${aKnown < 4 ? ` (${4 - aKnown} not known)` : ''}`); }
  else if (t.type === 'C') { gate = aMet >= 2 ? 'pass' : aMet === 1 ? 'partial' : 'fail'; reasons.push(`liquidity checks ${aMet}/4 (needs 2) + earnings delivery is your check`); }
  else { const c = b[0]; gate = c.state === 'met' ? 'pass' : 'partial'; /* zzz1314: not known is not a pass */ reasons.push(`commodities ${c.state}; order books, fiscal driver and estimates are your checks (needs 3 of 4)`); }
  let status: ThemeStatus;
  if (outSeason || (avoid.inZone && t.type === 'A')) status = 'AVOID';
  else if (inSeason && gate === 'pass') status = 'GO';
  else if (gate === 'fail') status = 'WAIT';
  else status = 'SELECTIVE';
  if (avoid.inZone && t.type === 'A') reasons.push('avoid zone is on');
  if (status === 'GO' && (tilt === 'DEFENSIVE' || (tilt === 'CAUTIOUS' && t.type !== 'B'))) { status = 'SELECTIVE'; reasons.push(`market risk tilt is ${tilt.toLowerCase()}`); }
  const alignment = status === 'GO' ? 'aligned' : status === 'AVOID' ? 'misaligned' : status === 'SELECTIVE' ? 'partial' : 'misaligned';
  return { id: t.id, status, alignment, reasons };
}

// ── regime-weighted sizing ─────────────────────────────────────────────────
/** Old table: high conviction + aligned 8–12%; medium / partial 4–6%; low / mixed tactical 1–3%; misaligned 0%.
 *  Improved: the band then shrinks with the market risk tilt (cautious ×0.75, defensive ×0.5), and the owner's own
 *  conviction (1–10) picks a point inside the band instead of a fixed range. */
export interface SizeRead { band: [number, number]; pct: number; tier: string; text: string }
export const TILT_MULT: Record<Tilt, number> = { SUPPORTIVE: 1, NEUTRAL: 1, CAUTIOUS: 0.75, DEFENSIVE: 0.5 };

export function sizeFor(alignment: 'aligned' | 'partial' | 'misaligned', regimeConfidence: number, tilt: Tilt, conviction: number): SizeRead {
  let band: [number, number], tier: string;
  if (alignment === 'misaligned') { band = [0, 0]; tier = 'Misaligned'; }
  else if (alignment === 'aligned' && regimeConfidence >= 55) { band = [8, 12]; tier = 'High conviction, aligned'; }
  else if (alignment === 'aligned' || (alignment === 'partial' && regimeConfidence >= 55)) { band = [4, 6]; tier = 'Medium, partial alignment'; }
  else { band = [1, 3]; tier = 'Low / mixed, tactical'; }
  const m = TILT_MULT[tilt];
  const b: [number, number] = [+(band[0] * m).toFixed(1), +(band[1] * m).toFixed(1)];
  const c = Math.max(1, Math.min(10, conviction));
  const pct = b[1] === 0 ? 0 : +(b[0] + (b[1] - b[0]) * ((c - 1) / 9)).toFixed(1);
  const text = b[1] === 0 ? 'Theme does not fit the regime: 0%. Being right on the story but wrong on the regime is how sizing losses happen.'
    : `${tier}: ${b[0]}–${b[1]}% of the portfolio${m < 1 ? ` (band cut ×${m} because the market tilt is ${tilt.toLowerCase()})` : ''}. Your conviction ${c}/10 → ${pct}%.`;
  return { band: b, pct, tier, text };
}

export const GOLDEN_RULES: Array<{ n: number; title: string; text: string }> = [
  { n: 1, title: 'Buy when unemployment peaks', text: 'The best entries come when the news is worst and unemployment is near its top. Stocks bottom before the economy.' },
  { n: 2, title: 'The yield curve is a warning, not a timer', text: 'Inversion says a recession is likely within 6–24 months. The danger is highest when it re-steepens.' },
  { n: 3, title: 'Credit spreads are the canary', text: 'Junk spreads widen before stocks fall hard. Watch the 3-month change, not only the level.' },
  { n: 4, title: 'Sizing beats timing', text: 'You will often be early or late. Position size decides whether that is a small or a big mistake.' },
  { n: 5, title: 'Match the asset to the phase', text: 'Cyclicals early, quality mid, themes and real assets late, defensives and cash in contraction.' },
  { n: 6, title: 'Never size big in a rolling slowdown', text: 'Whipsaw regimes destroy accounts. Smaller positions, faster exits.' },
  { n: 7, title: 'Do not fight the Fed — or the dollar', text: 'Tight policy and a rising dollar drain liquidity from risky assets.' },
  { n: 8, title: 'Expansions do not die of old age', text: 'They die of tight money, credit stress or a shock. Watch those, not the calendar.' },
  { n: 9, title: 'Breadth tells the truth', text: 'An index near highs with fewer stocks rising is a late-cycle sign.' },
  { n: 10, title: 'Inflation above target is not Goldilocks', text: 'Sticky inflation keeps the Fed tight and caps valuations.' },
  { n: 11, title: 'Softening is not breaking', text: 'A small rise in unemployment lowers your size; a Sahm trigger changes the regime.' },
  { n: 12, title: 'Bonds and gold protect in contraction', text: 'Keep a plan for what you own when growth falls.' },
  { n: 13, title: 'Capex themes work across cycles', text: 'Type B themes (defence, grid, nuclear) rest on real orders and policy, so they survive most phases.' },
  { n: 14, title: 'Know WHY the curve steepens', text: 'Bull steepening into recovery is good; out of an inversion, or a bear steepener on real yields, is bad.' },
  { n: 15, title: 'Match the theme type to the liquidity regime', text: 'Type A needs all four liquidity conditions. If one breaks, cut the size at once.' },
];
