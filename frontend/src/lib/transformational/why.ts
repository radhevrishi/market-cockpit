// zzz1415 — the Transformational Gainers board's filters as a list of reasons. The page keeps an event when this list is empty, and
// "Why is this name missing?" prints it, so both always say the same. Pure.
import { rankMatches, SCORE_TICKER_EXACT } from '../earnings-search';
import { decide, absentAnswer, chooseAnswer, showMoney, type WhyAnswer, type WhyStep } from '../why-missing';
import { isSmallMid, isStrong, usFails } from './board-filters';
import { MB_WORD, OTHER_THEME, chanceOf, type MbLabel, type TgItem, type TgStrength } from './core';

const RANK: Record<MbLabel, number> = { HIGH: 3, MEDIUM: 2, LOW: 1, UNLIKELY: 0 };
export interface TgFilters {
  mkt: 'ALL' | 'IN' | 'US'; theme: string | null; strength: TgStrength | null; mbMin: MbLabel | null; smallMid: boolean; strongOnly: boolean; usQuality: boolean;
  onlyNew: boolean; chainMin: number | null; turnOnly: boolean; pgelMin: number | null; cupidMin: number | null; q: string;
}
export interface TgAux { isNew: (key: string) => boolean; isTurnaround: (id: string) => boolean; pgel: (key: string) => number | null; cupid: (key: string) => number | null }
export const tgKey = (x: Pick<TgItem, 'market' | 'ticker'>) => `${x.market}:${x.ticker}`;

/** Every filter that is on, for one event: met or not. */
export function tgSteps(x: TgItem, f: TgFilters, a: TgAux): WhyStep[] {
  const out: WhyStep[] = [], k = tgKey(x);
  const add = (on: boolean, label: string, ok: boolean, detail?: string) => { if (on) out.push({ label, ok, detail }); };
  add(f.mkt !== 'ALL', `Market: ${f.mkt === 'IN' ? 'India' : 'USA'}`, x.market === f.mkt);
  add(!!f.theme, `Theme: ${f.theme === OTHER_THEME ? 'Other' : f.theme}`, x.theme === f.theme, x.theme === OTHER_THEME ? 'Other' : x.theme);
  add(!!f.strength, `Strength: ${f.strength?.toLowerCase()}`, x.strength === f.strength, x.strength.toLowerCase());
  if (f.mbMin) add(true, `Multibagger potential ${MB_WORD[f.mbMin]} or better`, RANK[chanceOf(x).label] >= RANK[f.mbMin], MB_WORD[chanceOf(x).label]);
  add(f.smallMid, `Small & mid only (${x.market === 'IN' ? 'under ₹25,000 Cr' : 'under $10B'})`, isSmallMid(x) || x.marketCap == null, x.marketCap == null ? 'size not known, so it stays' : showMoney(x.marketCap, x.market));
  add(f.strongOnly, 'Strong only (a transformational event, or high multibagger potential)', isStrong(x), `${x.strength.toLowerCase()} event, potential ${MB_WORD[chanceOf(x).label]}`);
  add(f.usQuality && x.market === 'US', 'US quality', !usFails(x), x.usGate?.fails.length ? x.usGate.fails.join(', ') : x.usGate?.missing.length ? `no data for ${x.usGate.missing.join(', ')}, so it stays` : undefined);
  add(f.onlyNew, 'New this week', a.isNew(k));
  if (f.chainMin != null) {
    const met = x.chain?.met ?? 0, missing = x.chain?.missing;
    add(true, `Evidence chain ${f.chainMin === 5 ? 'all 5' : `${f.chainMin}+`} met`, met >= f.chainMin && (f.chainMin < 5 || (missing ?? 1) === 0) && (missing ?? 0) <= (f.chainMin >= 4 ? 0 : 1), x.chain ? `${met} met, ${missing ?? 0} failing` : 'no chain read');
  }
  add(f.turnOnly, 'Turnarounds only', a.isTurnaround(x.id));
  if (f.pgelMin != null) { const s = a.pgel(k); add(true, `Next PGEL ${f.pgelMin} or more`, (s ?? 0) >= f.pgelMin, s == null ? 'no score' : String(s)); }
  if (f.cupidMin != null) { const s = a.cupid(k); add(true, `Next Cupid ${f.cupidMin} or more`, (s ?? 0) >= f.cupidMin, s == null ? 'no score' : String(s)); }
  add(!!f.q, `Search text "${f.q}"`, `${x.ticker} ${x.company} ${x.headline} ${x.theme}`.toLowerCase().includes(f.q.toLowerCase()));
  return out;
}
export const tgKeeps = (x: TgItem, f: TgFilters, a: TgAux): boolean => tgSteps(x, f, a).every((s) => s.ok !== false);

export interface TgWhyInput {
  items: readonly TgItem[]; needsCheck: readonly TgItem[]; rejected: ReadonlyArray<TgItem & { verify?: { verdict?: string; reason?: string | null } | null }>;
  days: number; filters: TgFilters; aux: TgAux;
  /** company-level rules of the page (your marks, entry only), worked out by the page */
  company: (key: string) => WhyStep[]; shown: (key: string) => boolean;
}
export function whyTg(q: string, d: TgWhyInput): WhyAnswer {
  const all = [...d.items, ...d.needsCheck, ...d.rejected];
  const keys = new Map<string, TgItem>();
  for (const x of all) if (!keys.has(tgKey(x))) keys.set(tgKey(x), x);
  // the board holds only some companies, so a partial match is asked back ("ABB" must not be answered with ABBOTINDIA). The same
  // ticker can exist in both markets: then the page's market filter decides, or the owner does.
  const mk = /^(IN|US):(.+)$/i.exec(q.trim()), text = mk ? mk[2] : q, only = mk ? mk[1].toUpperCase() : d.filters.mkt === 'ALL' ? null : d.filters.mkt;
  const hits = rankMatches([...keys.values()], text, 8);
  let exact = hits.filter((h) => h.score >= SCORE_TICKER_EXACT).map((h) => h.row);
  if (exact.length > 1 && only) exact = exact.filter((x) => x.market === only);
  if (!hits.length) return absentAnswer(q, `No event is stored for this company in the last ${d.days} days.`, [
    { label: 'How a company gets here', ok: null, detail: 'It must be one of the day\'s gainers on AI Daily Gainers, with a filing or news item that can change future earnings (order, capacity, approval, new business, deal, raised guidance, earnings inflection). A strong company without such a day is not here.' }]);
  if (exact.length !== 1) return chooseAnswer(q, (exact.length ? exact : hits.map((h) => h.row)).map((x) => ({ t: `${x.market === 'IN' ? '🇮🇳' : '🇺🇸'} ${x.ticker}`, n: x.company, q: tgKey(x) })));
  const f = { row: exact[0] };
  const { ticker, company } = f.row, key = tgKey(f.row);
  const mine = d.items.filter((x) => tgKey(x) === key);
  if (!mine.length) {
    const no = d.rejected.find((x) => tgKey(x) === key), held = d.needsCheck.find((x) => tgKey(x) === key);
    const x = (no ?? held)!;
    return decide(ticker, company, [
      { label: 'Has an event', ok: true, detail: `${x.sessionDate}: ${String(x.headline || '').slice(0, 160)}` },
      { label: no ? 'Event confirmed by the check' : 'Event confirmed', ok: false, detail: no ? `${String(no.verify?.verdict || 'not accepted').toLowerCase().replace(/_/g, ' ')}${no.verify?.reason ? `: ${no.verify.reason}` : ''}` : 'held back until it is checked: the stored text does not prove the event yet' }]);
  }
  // the event that comes closest: the fewest filters against it, then the newest
  const read = mine.map((x) => ({ x, s: tgSteps(x, d.filters, d.aux) }));
  const bad = (s: WhyStep[]) => s.filter((y) => y.ok === false).length;
  read.sort((a, b) => bad(a.s) - bad(b.s) || b.x.sessionDate.localeCompare(a.x.sessionDate));
  const top = read[0];
  return decide(ticker, company, [
    { label: mine.length > 1 ? `Has ${mine.length} events; the closest one` : 'Has an event', ok: null, detail: `${top.x.sessionDate}: ${String(top.x.headline || '').slice(0, 160)}` },
    ...top.s, ...d.company(key)], { listed: d.shown(key) });
}
