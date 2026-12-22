// zzz1416 — how many INDEPENDENT kinds of evidence a name has. Pure.
// "7 tools" often meant one thing seen seven times: chart setup, relative strength and volume are all read from the same daily
// prices; Earnings Ops, Guidance and Transformation Radar can all come from the same results filing. A name is counted once per
// original source: prices, the company's own results and filings, a business event, other people's money, the industry.
import type { Family } from './best-picks/score';

export type Source = 'PRICE' | 'COMPANY' | 'EVENT' | 'FLOW' | 'INDUSTRY';
export const SOURCE_OF: Record<Family, Source | null> = {
  SETUP: 'PRICE', MOMENTUM: 'PRICE', VOLUME: 'PRICE',
  EARNINGS: 'COMPANY', GUIDANCE: 'COMPANY', RADAR: 'COMPANY',
  EVENT: 'EVENT', FLOW: 'FLOW', THEME: 'INDUSTRY',
  SCREEN: null,   // a screen only re-reads prices and results already counted
};
export const SOURCE_WORD: Record<Source, string> = { PRICE: 'price', COMPANY: 'results / filings', EVENT: 'business event', FLOW: 'large buyers', INDUSTRY: 'industry' };
const ORDER: Source[] = ['COMPANY', 'EVENT', 'FLOW', 'INDUSTRY', 'PRICE'];
const day = (d: string | null | undefined) => String(d || '').slice(0, 10);

export interface EvLite { family: string; date?: string | null; url?: string | null }
/** `concall` = also found in the concall streams (the company's own words). An event read from the very same document, or dated on the
 *  day of the results, is part of the results and not a second source. */
export function independentSources(ev: readonly EvLite[] | null | undefined, families: readonly string[] | null | undefined, concall = false): Source[] {
  const got = new Set<Source>();
  const src = (f: string) => SOURCE_OF[f as Family] ?? null;
  if (ev?.length) {
    const own = ev.filter((e) => src(e.family) === 'COMPANY');
    const urls = new Set(own.map((e) => e.url).filter(Boolean)), days = new Set(own.filter((e) => e.family === 'EARNINGS').map((e) => day(e.date)).filter(Boolean));
    for (const e of ev) { const s = src(e.family); if (!s) continue; if (s === 'EVENT' && ((e.url && urls.has(e.url)) || (e.date && days.has(day(e.date))))) { got.add('COMPANY'); continue; } got.add(s); }
  } else for (const f of families || []) { const s = src(f); if (s) got.add(s); }
  if (concall) got.add('COMPANY');
  return ORDER.filter((s) => got.has(s));
}
