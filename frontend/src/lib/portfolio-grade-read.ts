import { parseListSymbol } from './instrument-id';
const tierSet = ['BLOCKBUSTER', 'STRONG', 'AVOID', 'MIXED'] as const;
type Tier = (typeof tierSet)[number];

export function gradeTickers(raw: readonly string[]) {
  const values = raw
    .map(parseListSymbol)
    .filter((r) => r.m !== 'US' && r.x !== 'BSE' && /^[A-Z0-9&-]+$/.test(r.t))
    .map((r) => r.t);
  return [...new Set(values)].sort();
}
export const gradeKey = (ticker: string) => ticker.replace(/-(BE|BZ|BL|EQ|SM|T)$/i, '');
export const validTier = (x: unknown): x is Tier => tierSet.some((t) => t === x);

export function validGradeCache(value: any, tickers: string[], now = Date.now()) {
  return !!(
    value?.grades &&
    Array.isArray(value.tickers) &&
    Number.isFinite(value.ts) &&
    now >= value.ts &&
    now - value.ts < 15 * 60_000 &&
    value.tickers.join(',') === tickers.join(',') &&
    tickers.every(
      (t) =>
        Object.prototype.hasOwnProperty.call(value.grades, t) &&
        (value.grades[t] === null || validTier(value.grades[t]?.tier)),
    )
  );
}

/** Use the quarter end for a recency guard only. No filing date, score or
 * price reaction is inferred. Missing growth is not evidence of weakness. */
export function provisionalGrade(card: any, now = Date.now()) {
  const period = String(card?.period || card?.resultDate || '');
  const match = /^(Mar|Jun|Sep|Dec) (20\d\d)$/.exec(period);
  if (
    !match ||
    String(card?.dataAge).toLowerCase() === 'missing' ||
    (card.totalScore === 0 && card.grade === 'BAD')
  )
    return null;
  const month = (['Mar', 'Jun', 'Sep', 'Dec'].indexOf(match[1]) + 1) * 3;
  const end = Date.UTC(Number(match[2]), month, 0);
  if (end > now || now - end > 225 * 86400_000) return null;
  const fy = Number(match[2]) + (month === 3 ? 0 : 1);
  const quarter = 'Q' + (month === 3 ? 4 : month / 3 - 1) + ' FY' + String(fy).slice(2);
  const rev = card.revenueYoY,
    pat = card.patYoY;
  if (!Number.isFinite(rev) || !Number.isFinite(pat)) return null;
  const tier: Tier =
    rev >= 25 && pat >= 40
      ? 'BLOCKBUSTER'
      : rev >= 12 && pat >= 15
        ? 'STRONG'
        : (rev < 0 && pat < 0) || pat < -10
          ? 'AVOID'
          : 'MIXED';
  return {
    quarter,
    tier,
    rev_yoy: rev,
    pat_yoy: pat,
    estimated: true,
    composite_score: null,
    pead_score: null,
    filing_date: '',
  };
}
export function quarterOrder(q?: string | null) {
  const m = /^Q([1-4])\s+FY(?:20)?(\d{2})$/i.exec(String(q || '').trim());
  return m ? Number(m[2]) * 10 + Number(m[1]) : 0;
}

export function recentFiling(
  date: string | undefined,
  window: 'all' | '7d' | '1m' | '2m' | '3m',
  today: string,
) {
  if (window === 'all') return true;
  const iso = date?.slice(0, 10) ?? '';
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(iso) ||
    !Number.isFinite(Date.parse(iso)) ||
    new Date(iso).toISOString().slice(0, 10) !== iso
  )
    return false;
  const days = (Date.parse(today) - Date.parse(iso)) / 86_400_000;
  return days >= 0 && days < { '7d': 7, '1m': 30, '2m': 60, '3m': 90 }[window];
}
export function quarterFromPeriod(period?: string) {
  const match = /^(Mar|Jun|Sep|Dec) (20\d\d)$/.exec(String(period ?? ''));
  if (!match) return null;
  const n = ['Jun', 'Sep', 'Dec', 'Mar'].indexOf(match[1]);
  return 'Q' + (n + 1) + ' FY' + String(Number(match[2]) + (n === 3 ? 0 : 1)).slice(2);
}

/** One bounded page per visible refresh. Unseen filings first, then least
 * recently attempted. An unavailable scan cannot hold up the whole queue. */
export function dueEliteFilings(
  filings: Map<string, { date: string }>,
  hidden: Set<string>,
  attempts: Record<string, number>,
  now: number,
) {
  const at = (s: string) => attempts[s + ':' + filings.get(s)!.date] || 0;
  return [...filings.keys()]
    .filter((s) => !hidden.has(s) && (!at(s) || at(s) > now || now - at(s) >= 4 * 3600_000))
    .sort(
      (a, b) =>
        at(a) - at(b) || filings.get(b)!.date.localeCompare(filings.get(a)!.date) || a.localeCompare(b),
    )
    .slice(0, 15);
}
