// zzz1415 — "Why is this name missing?" on the Command Center: the numbered screens, rule by rule, with the company's own figure.
// The screens themselves stay in screens.ts; zzz1415-why-missing.test.ts checks on random companies that "all rules met" here is
// exactly what the screen's own test says, so the two can never drift apart unnoticed.
import type { ScreenRow } from '../screener/types';
import { showMoney, showNum, showPct, showPrice, strongCloseSteps, NOT_KNOWN, type WhyStep } from '../why-missing';
import { above200, gapTo, STRETCH, trendGate, CAP_BAND, inCapBand, LIQ_TEXT, liquid, NO_200_RULE, rvolBar, type CcCtx, type CcScreen } from './screens';

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const DAY = 86_400_000;
type R = Record<string, any>;
const ge = (label: string, v: unknown, min: number, detail: string): WhyStep => ({ label, ok: fin(v) && v >= min, detail });
/** price (or an average) above another average */
const over = (label: string, a: unknown, b: unknown, c: CcCtx): WhyStep => ({ label, ok: fin(a) && fin(b) && a > b, detail: fin(a) && fin(b) ? `${showPrice(a, c.market)} against ${showPrice(b, c.market)}` : NOT_KNOWN });
const over50 = (r: R, c: CcCtx) => over('Price above the 50-day average', r.px, r.sma50, c);
const nearHigh = (r: R, min: number): WhyStep => {
  const h = fin(r.px) && fin(r.hi52) && r.hi52 > 0 ? r.px / r.hi52 : null;
  return { label: `Within ${Math.round((1 - min) * 100)}% of the 52-week high`, ok: h != null && h >= min, detail: h == null ? NOT_KNOWN : `${((1 - h) * 100).toFixed(1)}% below it` };
};
const liq = (r: ScreenRow, c: CcCtx): WhyStep => ({ label: `Liquid: ${LIQ_TEXT[c.market]}`, ok: liquid(r, c.market), detail: fin(r['adv$']) ? `${showMoney(r['adv$'], c.market)} a day` : NOT_KNOWN });

const RULES: Record<string, (r: ScreenRow, c: CcCtx) => WhyStep[]> = {
  'ipo-leaders': (r, c) => {
    const age = fin(r.ipoD) ? c.now.getTime() / DAY - r.ipoD : null;
    return [{ label: 'Listed in the last 12 months', ok: age != null && age >= 0 && age <= 365, detail: fin(r.ipoD) ? `first trading day ${new Date(r.ipoD * DAY).toISOString().slice(0, 10)}` : NOT_KNOWN },
      over50(r, c), ge('Up 20% or more in a month', r.perf1M, 20, showPct(r.perf1M))];
  },
  'daily-gainers': (r, c) => [ge('Up 5% or more today', r.chg, 5, showPct(r.chg)), ge(`Price ${c.market === 'US' ? '$5' : '₹20'} or more`, r.px, c.market === 'US' ? 5 : 20, showPrice(r.px, c.market)), liq(r, c), over50(r, c)],
  'rs-stage2': (r, c) => [nearHigh(r, 0.9), over50(r, c), over('Price above the 200-day average', r.px, r.sma200, c), over('50-day above the 200-day average', r.sma50, r.sma200, c),
    ge('Up 40% or more in 6 months', r.perf6M, 40, showPct(r.perf6M)), { label: 'Confirmed weekly Stage 2', ok: r.twSt === 2, detail: fin(r.twSt) ? `weekly Stage ${r.twSt}` : NOT_KNOWN }],
  'volume-surge': (r, c) => [ge('Up 3% or more today', r.chg, 3, showPct(r.chg)), ge(`Relative volume ${rvolBar(c.sessionDone).toFixed(2)}× or more`, r.rvol, rvolBar(c.sessionDone), showNum(r.rvol, '×', 2)), over50(r, c), nearHigh(r, 0.8)],
  'trend-template': (r) => [{ label: 'All 6 trend-template rules', ok: (r as R).ttOk === 1, detail: fin(r.tt) ? `${r.tt} of 6 met` : NOT_KNOWN }, ge('RS rating 80 or more', (r as R).rsR, 80, showNum((r as R).rsR, '', 0))],
  'stage2-early': (r) => [{ label: 'Confirmed weekly Stage 2', ok: r.twSt === 2, detail: fin(r.twSt) ? `weekly Stage ${r.twSt}` : NOT_KNOWN },
    { label: 'In this stage for 8 weeks or less', ok: fin(r.twWk) && r.twWk <= 8, detail: showNum(r.twWk, ' weeks', 0) },
    { label: 'Stage 2 health is "healthy"', ok: r.twH === 2, detail: r.twH === 1 ? 'losing momentum' : r.twH === 0 ? 'weakening' : r.twH === 2 ? 'healthy' : 'no reading (only read in Stage 2)' }],
  'pocket-pivot': (r, c) => [{ label: 'Volume pocket pivot in the last 2 sessions', ok: fin((r as R).ppD) && (r as R).ppD <= 2, detail: fin((r as R).ppD) ? `${(r as R).ppD} sessions ago` : 'none in the last 10 sessions' }, over50(r, c), liq(r, c)],
  tight: (r, c) => { const a = r as R, p = a.wt3P; const has = fin(p) && fin(r.px); return [
    { label: '3 or more tight weekly closes', ok: fin(a.wt3) && a.wt3 >= 3, detail: fin(a.wt3) ? `${a.wt3} tight weeks` : 'fewer than 3 tight weeks now' },
    { label: 'Price between 5% under and 2% over the pivot', ok: has && r.px! >= p * 0.95 && r.px! <= p * 1.02, detail: has ? `${showPrice(r.px, c.market)}, pivot ${showPrice(p, c.market)}` : 'no pivot without tight weeks' }]; },
  'golden-cross': (r, c) => [{ label: '50-day crossed above the 200-day in the last 20 sessions', ok: fin(r.gcD) && r.gcD <= 19, detail: fin(r.gcD) ? `${r.gcD} sessions ago` : 'no cross in the last 20 sessions' },
    over('50-day still above the 200-day average', r.sma50, r.sma200, c), over50(r, c), liq(r, c)],
  vcp: (r, c) => { const a = r as R; return [ge('VCP score 65 or more', a.ctrS, 65, showNum(a.ctrS, '', 0)), ge('2 or more shrinking pullbacks', a.ctrT, 2, showNum(a.ctrT, '', 0)),
    { label: 'Price between 10% under and 3% over the pivot', ok: fin(a.ctrTp) && a.ctrTp >= -10 && a.ctrTp <= 3, detail: fin(a.ctrTp) ? `${showPct(a.ctrTp)} from the pivot` : NOT_KNOWN }, liq(r, c)]; },
  // this screen has no session, traded-value or liquidity line of its own: the page's switches decide liquidity
  'strong-close': (r, c) => strongCloseSteps(r, c.market, r.sesD ?? null).filter((s) => !/^(Has prices|Liquid|Traded value)/.test(s.label)).concat({ label: 'Average traded value known', ok: fin(r['adv$']) && (r['adv$'] as number) >= 0, detail: showMoney(r['adv$'], c.market) }),
};
export const hasCcRules = (id: string) => id in RULES;

/** the page's own two switches (every screen that obeys them) */
export function switchSteps(r: ScreenRow, c: CcCtx): WhyStep[] {
  const out: WhyStep[] = [];
  if (c.smallMid) out.push({ label: `Small or mid size: ${CAP_BAND[c.market].text} (switch on this page)`, ok: inCapBand(r, c.market), detail: showMoney(r.mc, c.market) });
  if (c.liquidOnly !== false) { const l = liq(r, c); out.push({ ...l, label: `${l.label} (switch on this page)` }); }
  return out;
}
/** zzz1507 — the page's two trend rules, for every list (see STRETCH in screens.ts) */
const gapText = (r: ScreenRow, n: 50 | 200) => { const g = gapTo(r, n); return g == null ? `no ${n}-day line yet` : `${Math.abs(g).toFixed(1)}% ${g > 0 ? 'above' : 'below'} the ${n}-day`; };
export const underStep = (r: ScreenRow): WhyStep => ({ label: 'Not below the 200-day line (this page)', ok: trendGate(r) !== 'under', detail: gapText(r, 200) });
export const stretchStep = (r: ScreenRow): WhyStep => ({ label: `Not both more than ${STRETCH.over50}% above the 50-day and more than ${STRETCH.over200}% above the 200-day line (this page)`, ok: trendGate(r) !== 'stretched', detail: `${gapText(r, 50)}, ${gapText(r, 200)}` });
export function ccSteps(r: ScreenRow, s: CcScreen, c: CcCtx): WhyStep[] {
  const out: WhyStep[] = [{ label: 'Has a price', ok: fin(r.px) && r.px > 0, detail: showPrice(r.px, c.market) }, ...switchSteps(r, c)];
  if (!c.pricePass && !NO_200_RULE.has(s.id)) {
    const e = (r as R).ema200, line = fin(e) ? e : r.sma200;
    out.push({ label: 'Price above the 200-day line', ok: above200(r), detail: fin(line) ? `${showPrice(r.px, c.market)} against ${showPrice(line, c.market)}` : 'fewer than 200 sessions of prices' });
  } else if (!c.pricePass) out.push(underStep(r));
  const own = RULES[s.id]?.(r, c) ?? [{ label: s.plain, ok: s.test(r, c) }];
  // the page switch already said the same about liquidity
  return [...out, ...own.filter((x) => !(c.liquidOnly !== false && x.label === `Liquid: ${LIQ_TEXT[c.market]}`))];
}
