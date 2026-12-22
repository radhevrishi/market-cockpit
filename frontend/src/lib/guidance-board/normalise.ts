// zzz1429 — turns the engine's events into board records: the kind is decided by the numbers, never by the headline; the same raise told
// twice is kept once; an old figure that is not the newest one we hold is replaced by the newest. Pure.
import type { GuChange, GuGuidancePoint, GuidanceEvent, GuMetric, GuReviewItem } from '../guidance-upgrades-types';
import { REPEAT_DAYS } from './config';
import type { GbChange, GbFlag, GbKind, GbMarket, GbRecord } from './types';

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const mid = (r: readonly [number, number]) => (r[0] + r[1]) / 2;
export const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const DAY = 86_400_000;
const SALES = new Set<GuMetric>(['REVENUE', 'REVENUE_GROWTH', 'ORGANIC_GROWTH', 'VOLUME', 'PRODUCTION', 'ORDER_INTAKE', 'BACKLOG']);
const PROFIT = new Set<GuMetric>(['EBITDA', 'EBIT', 'EPS', 'ADJ_EPS', 'FCF', 'NET_PROFIT', 'OP_MARGIN']);
export const familyOf = (m: GuMetric): 'sales' | 'profit' | null => (SALES.has(m) ? 'sales' : PROFIT.has(m) ? 'profit' : null);
const NAME: Partial<Record<GuMetric, string>> = { REVENUE: 'Sales', REVENUE_GROWTH: 'Sales growth', ORGANIC_GROWTH: 'Organic growth', EBITDA: 'EBITDA', EBIT: 'Operating profit', OP_MARGIN: 'Margin', EPS: 'EPS', ADJ_EPS: 'Adj. EPS', FCF: 'Cash flow', NET_PROFIT: 'Net profit', VOLUME: 'Volume', PRODUCTION: 'Production', ORDER_INTAKE: 'Orders', BACKLOG: 'Order book', OTHER: 'Other measure' };

const pair = (p: GuGuidancePoint | null | undefined): [number, number] | null => {
  if (!p) return null;
  const lo = p.low ?? p.midpoint ?? p.high, hi = p.high ?? p.midpoint ?? p.low;
  return isNum(lo) && isNum(hi) ? [Math.min(lo, hi), Math.max(lo, hi)] : null;
};
/** The change of the middle, and the same change as an effect on sales or profit. */
export function measure(m: GuMetric, pct: boolean, b: [number, number] | null, a: [number, number]): { d: number | null; e: number | null } {
  if (!b) return { d: null, e: null };
  const x = mid(b), y = mid(a);
  if (pct) {
    const d = r2(y - x);
    if (m === 'REVENUE_GROWTH' || m === 'ORGANIC_GROWTH' || m === 'VOLUME') return { d, e: x > -100 ? r2(((100 + y) / (100 + x) - 1) * 100) : null };
    if (m === 'OP_MARGIN') return { d, e: x > 0.5 ? r2((y / x - 1) * 100) : null };   // profit at unchanged sales
    return { d, e: null };
  }
  const d = x > 0 ? r2((y / x - 1) * 100) : null;
  return { d, e: familyOf(m) ? d : null };
}
export function toChange(c: GuChange): GbChange | null {
  const a = pair(c.after); if (!a) return null;
  const pct = !!c.after.isGrowthRate, b = pair(c.before);
  const raw = c.metric === 'OP_MARGIN' && /gross/i.test(c.after.raw || '') ? 'Gross margin' : c.metric === 'FCF' && /from operations|operating cash/i.test(c.after.raw || '') ? 'Operating cash flow' : NAME[c.metric] ?? 'Other measure';
  return { m: c.metric, name: raw, per: c.after.period, b, a, cur: pct ? '' : c.after.currency ?? '', u: pct ? '%' : c.after.unit ?? '', pct, ...measure(c.metric, pct, b, a) };
}
/** Raise, cut or both: only from old and new figures. `fallback` = the engine's own reading when no figure moved. */
export function kindOf(ch: readonly GbChange[], fallback: GbKind): GbKind {
  const up = ch.some((c) => c.b && isNum(c.d) && c.d > 0.05), down = ch.some((c) => c.b && isNum(c.d) && c.d < -0.05);
  if (up && down) return 'MIXED';
  if (up) return 'RAISE';
  if (down) return 'CUT';
  if (ch.some((c) => c.b)) return 'REAFFIRM';
  return fallback;
}
const CURRENCY = /\b(currency|foreign exchange|exchange rates?|FX (?:tailwind|benefit|rates?))\b/i, DEAL = /\b(acquisitions?|acquired|merger|divest\w*|disposal)\b/i;
const ONE_OFF = /\b(one[- ]time|non[- ]recurring|in[- ]process research|IPR&D|insurance (?:recover\w+|proceeds)|legal settlement|tax (?:benefit|credit)|53rd week|refund)\b/i;
export function flagsOf(text: string, ch: readonly GbChange[]): GbFlag[] {
  const f: GbFlag[] = [];
  if (CURRENCY.test(text)) f.push('currency');
  if (DEAL.test(text)) f.push('deal');
  if (ONE_OFF.test(text)) f.push('one-off');
  if (ch.some((c) => isNum(c.e) && Math.abs(c.e) > (familyOf(c.m) === 'sales' ? 25 : 60))) f.push('big');
  return f;
}
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const FALL: Record<string, GbKind> = { RAISE: 'RAISE', DOWNGRADE: 'CUT', MIXED: 'MIXED', REITERATION: 'REAFFIRM' };

export function fromEvent(e: GuidanceEvent, now: string): GbRecord | null {
  if (e.market !== 'IN' && e.market !== 'US') return null;
  const fb = FALL[e.classification || '']; if (!fb || !e.ticker || e.verification !== 'VERIFIED') return null;
  const seen = new Set<string>(), ch: GbChange[] = [];
  for (const c of [...(e.changes || []), ...(e.otherChanges || [])]) {
    const x = toChange(c); if (!x) continue;
    const key = `${x.m}|${x.per}|${x.a}|${x.b}`; if (seen.has(key)) continue;
    seen.add(key); ch.push(x);
  }
  if (!ch.length) return null;
  const k = kindOf(ch, fb), src = e.sources.find((s) => s.tier === 'PRIMARY') ?? e.sources[0];
  const text = [...(e.changes || []).flatMap((c) => [c.after.raw || '', c.before?.raw || '']), e.guidance_driver || '', e.whyNowDriver || ''].join(' ');
  const fl = flagsOf(text, ch);
  if (!ch.some((c) => c.b)) fl.push('no-old');
  if (k !== fb) fl.push('wording');
  // a rise that a company reports next to a cut is shown with it; measures that did not move come last
  ch.sort((x, y) => Math.abs(y.e ?? 0) - Math.abs(x.e ?? 0) || Math.abs(y.d ?? 0) - Math.abs(x.d ?? 0));
  const drv = clean(e.whyNowDriver || '');
  return { id: e.guidance_event_id, m: e.market as GbMarket, t: e.ticker.toUpperCase(), n: clean(e.company || e.ticker), d: e.announcement_date.slice(0, 10), k, ch: ch.filter((c) => c.b).slice(0, 6), also: ch.filter((c) => !c.b).slice(0, 4).map((c) => `${c.name} ${c.per}: ${showRange(c.a, c)}`),
    src: { n: src?.name || 'Company document', u: e.primarySourceUrl || src?.url || null, ty: src?.type || '' }, why: /not stated/i.test(drv) ? '' : drv.slice(0, 220), fl, first: now, next: e.nextResultsDate ?? null,
    text: Array.from(new Set((e.changes || []).map((c) => clean(c.after.raw || '')).filter((s) => s.length > 12))).slice(0, 2).map((s) => s.slice(0, 260)) };
}
/** First guidance: figures as read, no old figure, so no size and no score. */
export function fromFirst(q: GuReviewItem, now: string): GbRecord | null {
  if (q.status !== 'first_guidance' || (q.market !== 'IN' && q.market !== 'US') || !q.ticker || !q.figures?.length) return null;
  const s = q.sources?.[0];
  return { id: q.id, m: q.market, t: q.ticker.toUpperCase(), n: clean(q.company || q.ticker), d: q.announcement_date.slice(0, 10), k: 'INITIATE', ch: [], also: q.figures.slice(0, 3).map((x) => clean(x.replace(/,?\s*old DATA UNAVAILABLE/i, '').replace(/\bnew\b\s*/i, ''))),
    src: { n: s?.name || 'Company document', u: q.primarySourceUrl || s?.url || null, ty: '' }, why: '', fl: [], first: now };
}

const near = (x: number, y: number) => Math.abs(x - y) <= Math.max(1e-6, Math.abs(y) * 0.0005);
const same = (x: GbChange, y: GbChange) => x.m === y.m && x.per === y.per && x.u === y.u && x.pct === y.pct && x.name === y.name;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
/**
 * One company's statements in date order. (1) The same new figures again within 60 days, or twice on one day = the same news: kept once.
 * (2) The old figure must be the newest one the company gave: when a later statement compares with an older figure, it is corrected.
 */
export function tidy(list: readonly GbRecord[]): { rows: GbRecord[]; repeats: number; fixed: number } {
  let repeats = 0, fixed = 0;
  const by = new Map<string, GbRecord[]>(), rows: GbRecord[] = [];
  for (const r of list) by.set(`${r.m}:${r.t}`, [...(by.get(`${r.m}:${r.t}`) || []), r]);
  for (const g of by.values()) {
    g.sort((a, b) => a.d.localeCompare(b.d) || b.ch.length - a.ch.length || a.id.localeCompare(b.id));
    const kept: GbRecord[] = [];
    for (const r0 of g) {
      const moved = r0.ch.filter((c) => c.b && isNum(c.d) && Math.abs(c.d) > 0.05);
      const earlier = kept.filter((k) => k.k !== 'INITIATE' && days(k.d, r0.d) <= REPEAT_DAYS);
      if (moved.length && moved.every((c) => earlier.some((k) => k.ch.some((o) => same(o, c) && near(mid(o.a), mid(c.a)) && isNum(o.d) && Math.sign(o.d) === Math.sign(c.d!))))) { repeats++; continue; }
      if (!moved.length && kept.some((k) => k.d === r0.d)) { repeats++; continue; }
      let r = r0;
      if (moved.length) {
        let touched = false;
        const ch = r0.ch.map((c) => {
          if (!c.b || c.m === 'OTHER') return c;
          const last = [...kept].reverse().find((k) => k.d < r0.d && days(k.d, r0.d) <= 130 && k.ch.some((o) => same(o, c)));
          const o = last?.ch.find((x) => same(x, c));
          if (!o || near(mid(o.a), mid(c.b)) || !near(mid(o.b ?? o.a), mid(c.b))) return c;   // only when the stated old figure is the one before
          touched = true;
          return { ...c, b: o.a, ...measure(c.m, c.pct, o.a, c.a) };
        });
        if (touched) { fixed++; r = { ...r0, ch, k: kindOf(ch, r0.k), fl: [...new Set<GbFlag>([...r0.fl, 'prior-fixed'])] }; }
      }
      kept.push(r);
    }
    rows.push(...kept);
  }
  return { rows, repeats, fixed };
}

type Shape = Pick<GbChange, 'cur' | 'u' | 'pct'>;
const num = (v: number) => { const a = Math.abs(v); return a.toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 1 : a >= 10 ? 2 : 3 }); };
function shown(v: number, c: Shape): string {
  const perShare = !c.pct && !c.u && Math.abs(v) < 100;
  return `${v < 0 ? '−' : ''}${c.cur}${perShare ? Math.abs(v).toFixed(2) : num(v)}`;
}
const tail = (c: Shape) => (c.pct ? '%' : !c.u ? '' : c.u.length > 1 ? ` ${c.u}` : c.u);
/** '$5.2–5.3B' · '20–25%' · '$2.45' */
export function showRange(r: readonly [number, number], c: Shape): string {
  return near(r[0], r[1]) ? shown(r[0], c) + tail(c) : `${shown(r[0], c)}–${r[1] < 0 ? shown(r[1], c) : shown(r[1], { ...c, cur: '' })}${tail(c)}`;
}
