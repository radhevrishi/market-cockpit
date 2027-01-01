import { endOfLabel, hasFigures, plusDays } from './india-coverage';
import { checkQuarterLabel, decodeEntities, filedAwaitingFigures, prepareDisplayRow, resultsQuarterFor } from './india-eo-card-data';
import { fyQuarterLabelForEnd, istDateOf } from './india-results-filing';
import { BOOK_TIERS, rowFromIndia, type BookAnswer, type BookRow, type BookTier } from './results-book';
import { bigEnough, picksFrom } from './results-picks';

export interface RecentVerdict {
  ticker: string;
  company: string;
  filing_date: string;
  filing_iso: string | null;
  quarter: string | null;
  tier: BookTier | null;
  composite_score: number | null;
  sales_yoy_pct: number | null;
  net_profit_yoy_pct: number | null;
  eps_yoy_pct: number | null;
  turn: BookRow['turn'];
  conviction: boolean | null;
  revised?: boolean;
  grade_date?: string;
  filing_url?: string | null;
  reason?: string | null;
}

export interface RecentVerdictsAnswer {
  ok: true;
  today: string;
  at: string;
  feedOk: boolean;
  rows: RecentVerdict[];
}

interface Filing {
  symbol: string;
  filing_date: string;
  filing_iso?: string | null;
  attachment_url?: string | null;
  company?: string;
  period_end?: string | null;
  quarter_label?: string | null;
}
export interface FilingFeed { date: string; fetched_at: string; filings: Filing[]; revisions?: Filing[]; error?: string }
export interface VerdictDay { date: string; graded: any; feed: FilingFeed | null }
export const verdictDates = (today: string) => [today, plusDays(today, -1), plusDays(today, -2)];

const upper = (t: unknown) => String(t || '').trim().toUpperCase();
function timeOn(iso: string | null | undefined, date: string) {
  return iso && /T\d\d:\d\d/.test(iso) && Number.isFinite(Date.parse(iso)) && istDateOf(iso) === date ? iso : null;
}

function pending(ticker: string, date: string, f?: Filing, revised = false): RecentVerdict {
  return {
    ticker, company: decodeEntities(f?.company || ticker), filing_date: date, filing_iso: timeOn(f?.filing_iso, date),
    filing_url: f?.attachment_url || null, quarter: f?.quarter_label || fyQuarterLabelForEnd(f?.period_end),
    tier: null, composite_score: null, sales_yoy_pct: null, net_profit_yoy_pct: null,
    eps_yoy_pct: null, turn: null, conviction: null, ...(revised ? { revised: true } : {}),
  };
}

// A match requires the same filing and reporting period. A name on the
// previous quarter's Conviction Beats list is no evidence about this release.
export function recentVerdicts(days: VerdictDay[], book: BookAnswer | null, reviewed: RecentVerdict[]): RecentVerdict[] {
  const dates = new Set(days.map(d => d.date));
  const saved = new Map((book?.market === 'IN' ? book.rows : []).filter(r => dates.has(r.fd)).map(r => [r.t, r]));
  const picks = new Set(picksFrom([...saved.values()]).filter(p => bigEnough('IN', p)).map(p => p.t));
  const latest = new Map<string, RecentVerdict>();
  const filed = new Set<string>();
  const add = (r: RecentVerdict) => {
    const old = latest.get(r.ticker);
    // Home has one slot per issuer. A correction to an earlier quarter must
    // not obscure a distinct new result confirmed by the exchange that day.
    const oldEnd = endOfLabel(old?.quarter), nextEnd = endOfLabel(r.quarter);
    if (r.revised && old?.filing_date === r.filing_date && oldEnd && nextEnd && oldEnd > nextEnd
      && filed.has(`${r.ticker}|${r.filing_date}|${oldEnd}`)) return;
    if (dates.has(r.filing_date) && (!old || r.filing_date >= old.filing_date)) latest.set(r.ticker, r);
  };

  for (const { date, graded, feed } of days) {
    const rows = new Map<string, RecentVerdict>();
    const earlier = new Set((graded?._other_day_cards || []).map((r: any) => upper(r?.ticker)));
    for (const ticker of filedAwaitingFigures(graded)) rows.set(ticker, pending(ticker, date));
    for (const f of feed?.filings || []) {
      const t = upper(f.symbol);
      if (!t || f.filing_date !== date || earlier.has(t)) continue;
      const end = f.period_end || endOfLabel(f.quarter_label);
      if (end) filed.add(`${t}|${date}|${end}`);
      rows.set(t, pending(t, date, f));
    }

    function match(r: BookRow, score: number | null, figuresEnd?: string | null) {
      if (!r.t || r.fd !== date || earlier.has(r.t)) return;
      const base = rows.get(r.t) || pending(r.t, date);
      base.company = r.c === r.t ? base.company : r.c;
      base.filing_iso ||= timeOn(r.tm, date);
      base.filing_url ||= r.url;
      const checked = checkQuarterLabel(r.q, date);
      // A malformed or mismatched label must not be relabelled to this quarter.
      const q = endOfLabel(r.q) ? r.q : (r.q && !checked.corrected ? checked.label : null);
      const want = endOfLabel(base.quarter || resultsQuarterFor(date));
      if (!want || endOfLabel(q) !== want || (figuresEnd && figuresEnd !== want)) {
        rows.set(r.t, base);
        return;
      }
      const b = saved.get(r.t);
      rows.set(r.t, {
        ...base, quarter: q, tier: r.tier, composite_score: score,
        sales_yoy_pct: r.sg, net_profit_yoy_pct: r.pg, eps_yoy_pct: r.eg, turn: r.turn,
        conviction: b?.fd === date && b.tier === r.tier && endOfLabel(b.q) === want ? picks.has(r.t) : null,
      });
    }

    // Only fall back to a dated book row if the entire day is unavailable.
    // A cached book must never bring back a removed or downgraded card.
    if (!graded?.by_tier) for (const r of saved.values()) if (r.fd === date) match(r, null);
    for (const tier of BOOK_TIERS) {
      for (const raw of graded?.by_tier?.[tier] || []) {
        if (raw?.filing_date !== date) continue;
        const card = prepareDisplayRow({ ...raw, tier });
        const r = rowFromIndia(card, card.tier, date);
        if (!r || earlier.has(r.t)) continue;
        if (card._tier_unconfirmed || (!hasFigures(card) && r.eg == null)) {
          const base = rows.get(r.t) || pending(r.t, date);
          rows.set(r.t, { ...base, company: r.c, filing_iso: base.filing_iso || timeOn(r.tm, date) });
          continue;
        }
        const had = card.grade_input?.latest_quarter_end_iso ?? card.latest_quarter_end_iso;
        match(r, Number.isFinite(card.composite_score) ? card.composite_score : null, had ? String(had).slice(0, 10) : null);
      }
    }
    for (const row of rows.values()) add(row);
    for (const f of feed?.revisions || []) {
      const t = upper(f.symbol);
      if (t && f.filing_date === date) add(pending(t, date, f, true));
    }
  }
  for (const row of reviewed) add(row);
  return [...latest.values()].sort((a, b) => b.filing_date.localeCompare(a.filing_date)
    || (Date.parse(b.filing_iso || '') || 0) - (Date.parse(a.filing_iso || '') || 0)
    || a.ticker.localeCompare(b.ticker));
}
