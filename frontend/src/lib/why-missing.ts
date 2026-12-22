// zzz1415 — "Why is this name missing?": type a ticker or company name on a list and see every rule with this company's own figure.
// Pure: no fetch, no storage. Each list's rules are read next to the list's own test (never a second, looser copy — the tests in
// zzz1415-why-missing compare both on thousands of random rows). Nothing is relaxed: a missing figure is said to be missing.
import { normalizeTicker, rankMatches, SCORE_TICKER_EXACT } from './earnings-search';
import { STRONG_RULES, STRONG_LIQ_TEXT, strongStage, sessionOfRows } from './screener/strong-close';
import type { ScreenMarket, ScreenRow } from './screener/types';
import { STAGE_RULES } from './stage-analysis';

/** ok: true = met · false = not met (this is what keeps the company out) · null = a note, decides nothing */
export interface WhyStep { label: string; ok: boolean | null; detail?: string }
/** q = what to ask when it is picked (default: the ticker) */
export interface WhyOption { t: string; n: string; q?: string }
export type WhyVerdict = 'listed' | 'hidden' | 'absent' | 'choose';
export interface WhyAnswer { verdict: WhyVerdict; t: string; n: string; headline: string; steps: WhyStep[]; options?: WhyOption[] }

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const NOT_KNOWN = 'not known, and a missing figure never passes';
export const showNum = (v: unknown, unit = '', d = 1): string => (fin(v) ? `${v.toLocaleString('en-US', { maximumFractionDigits: d })}${unit}` : NOT_KNOWN);
export const showPct = (v: unknown, d = 1): string => (fin(v) ? `${v > 0 ? '+' : ''}${v.toFixed(d)}%` : NOT_KNOWN);
/** a money amount of the snapshot: US $ million, India ₹ crore */
export const showMoney = (v: unknown, m: ScreenMarket): string => (!fin(v) ? NOT_KNOWN : m === 'US' ? (v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${v.toFixed(v < 10 ? 1 : 0)}M`) : `₹${v.toLocaleString('en-IN', { maximumFractionDigits: v < 10 ? 1 : 0 })} Cr`);
export const showPrice = (v: unknown, m: ScreenMarket): string => (!fin(v) ? NOT_KNOWN : `${m === 'US' ? '$' : '₹'}${v.toLocaleString(m === 'US' ? 'en-US' : 'en-IN', { maximumFractionDigits: 2 })}`);

/** One company for what was typed: the exact ticker, else the only name that fits, else the choices. */
export type Found<T> = { kind: 'one'; row: T } | { kind: 'many'; rows: T[] } | { kind: 'none' };
export function findCompany<T>(rows: readonly T[], q: string, of: (r: T) => { t: string; n?: string | null }): Found<T> {
  const seen = new Set<string>();
  const list: Array<{ ticker: string; company: string; row: T }> = [];
  for (const row of rows) {
    const x = of(row), k = normalizeTicker(x.t);
    if (!k || seen.has(k)) continue;
    seen.add(k); list.push({ ticker: x.t, company: String(x.n ?? ''), row });
  }
  const hits = rankMatches(list, q, 8);
  if (!hits.length) return { kind: 'none' };
  if (hits[0].score >= SCORE_TICKER_EXACT || hits.length === 1) return { kind: 'one', row: hits[0].row.row };
  return { kind: 'many', rows: hits.map((h) => h.row.row) };
}
export const chooseAnswer = (q: string, options: WhyOption[]): WhyAnswer => ({ verdict: 'choose', t: q.trim().toUpperCase(), n: '', headline: options.length > 1 ? 'Which company do you mean?' : 'Do you mean this company?', steps: [], options });
export const absentAnswer = (q: string, headline: string, steps: WhyStep[] = []): WhyAnswer => ({ verdict: 'absent', t: normalizeTicker(q) || q.trim().toUpperCase(), n: '', headline, steps });

/** Puts the verdict above the steps. `listed` = what the list on screen says; `unclear` is used when every rule is met but the list does not show it. */
export function decide(t: string, n: string, steps: WhyStep[], opts: { listed?: boolean; unclear?: string } = {}): WhyAnswer {
  const bad = steps.filter((s) => s.ok === false);
  const listed = opts.listed ?? !bad.length;
  const rules = steps.filter((s) => s.ok != null).length;
  return {
    verdict: listed ? 'listed' : 'hidden', t, n, steps,
    headline: listed ? `${t} is on this list.`
      : bad.length ? `${t} is left out by ${bad.length} of ${rules} rules: ${bad.slice(0, 3).map((s) => /^[A-Z][a-z]/.test(s.label) ? s.label.charAt(0).toLowerCase() + s.label.slice(1) : s.label).join('; ')}${bad.length > 3 ? ` and ${bad.length - 3} more` : ''}.`
        : `${t} meets every rule checked here, but is not on the list now. ${opts.unclear || 'Reload the page to read the list again.'}`,
  };
}

// ── Home: strong closes in Stage 2 / 2A ───────────────────────────────────────────────────────────────────────
const dayOf = (sesD: number) => new Date(sesD * 86_400_000).toISOString().slice(0, 10);
export function strongCloseSteps(r: ScreenRow, m: ScreenMarket, sesD: number | null): WhyStep[] {
  const adv = r['adv$'], flat = STAGE_RULES.flatPct;
  const above30 = fin(r.ma30P) && r.ma30P > 0, notFalling = fin(r.ma30S) && r.ma30S >= -flat;
  const stage = strongStage(r);
  const weekly = r.twSt === 2 ? 'weekly Stage 2' : r.twSt === 1 ? `weekly Stage 1, ${fin(r.sesC) && fin(r.sma50) ? (r.sesC > r.sma50 ? 'above' : 'not above') : 'no figure for'} the 50-day average` : fin(r.twSt) ? `weekly Stage ${r.twSt}` : 'weekly stage not known';
  return [
    { label: 'Has prices for the session of the list', ok: fin(r.sesD) && r.sesD === sesD, detail: fin(r.sesD) ? `last completed session read: ${dayOf(r.sesD)}${sesD != null && r.sesD !== sesD ? `, the list is for ${dayOf(sesD)}` : ''}` : 'no completed session read for this company' },
    { label: `Closed up ${STRONG_RULES.chg}% or more`, ok: fin(r.sesChg) && r.sesChg >= STRONG_RULES.chg, detail: showPct(r.sesChg, 2) },
    { label: `Closed near the high (DCR above ${STRONG_RULES.dcr}%)`, ok: fin(r.dcr) && r.dcr > STRONG_RULES.dcr, detail: showNum(r.dcr, '%') },
    { label: `Liquid: ${STRONG_LIQ_TEXT[m]}`, ok: fin(adv) && adv >= STRONG_RULES.adv[m], detail: showMoney(adv, m) },
    { label: 'Traded value of that day known', ok: fin(r.sesV), detail: showMoney(r.sesV, m) },
    { label: `Price ${showPrice(STRONG_RULES.px[m], m)} or more`, ok: fin(r.sesC) && r.sesC >= STRONG_RULES.px[m], detail: showPrice(r.sesC, m) },
    { label: 'Price above its 30-week average', ok: above30, detail: showPct(r.ma30P) },
    { label: '30-week average not falling', ok: notFalling, detail: fin(r.ma30S) ? `${showPct(r.ma30S)} over 5 weeks (down to −${flat}% counts as flat)` : NOT_KNOWN },
    { label: 'Weekly Stage 2, or Stage 1 already above the 50-day (2A)', ok: r.twSt === 2 || (r.twSt === 1 && fin(r.sesC) && fin(r.sma50) && r.sesC > r.sma50), detail: weekly + (stage === '2A' ? ' = 2A' : '') },
  ];
}
export function whyStrongClose(rows: readonly ScreenRow[], q: string, m: ScreenMarket): WhyAnswer {
  const f = findCompany(rows, q, (r) => ({ t: r.t, n: r.n }));
  if (f.kind === 'none') return absentAnswer(q, `No company in our ${m === 'IN' ? 'India' : 'USA'} data matches this. Check the ticker or the market.`);
  if (f.kind === 'many') return chooseAnswer(q, f.rows.map((r) => ({ t: r.t, n: r.n })));
  return decide(f.row.t, f.row.n, strongCloseSteps(f.row, m, sessionOfRows(rows)?.sesD ?? null));
}
