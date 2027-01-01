import type { RecentVerdict } from './recent-verdicts';

const clean = (s: string) => s.toUpperCase().replace(/\s+/g, '');

/** The feed is newest first. Keep the latest filing visible, then give owned
 * and watched companies priority within each day, independently of grade. */
export function homeVerdicts(rows: readonly RecentVerdict[], query: string, held: ReadonlySet<string>, watched: (ticker: string) => boolean) {
  const q = clean(query);
  const hits = rows.filter(r => !q || clean(r.ticker).includes(q) || clean(r.company).includes(q));
  const priority = (r: RecentVerdict) => held.has('IN:' + r.ticker) ? 2 : watched(r.ticker) ? 1 : 0;
  if (q) return hits.sort((a, b) => Number(clean(b.ticker) === q) - Number(clean(a.ticker) === q));
  if (hits.length < 2) return hits;
  return [hits[0], ...hits.slice(1).sort((a, b) =>
    b.filing_date.localeCompare(a.filing_date) || priority(b) - priority(a))];
}

const pct = (n: number) => (n > 0 ? '+' : '') + Number(n.toFixed(1)) + '%';
const turns = { profit: 'Loss → profit', toloss: 'Profit → loss', loss: 'Net loss' };
export function verdictFigures(r: RecentVerdict) {
  const figures: string[] = [];
  if (r.sales_yoy_pct != null) figures.push('Sales ' + pct(r.sales_yoy_pct));
  if (r.turn) figures.push(turns[r.turn]);
  else if (r.net_profit_yoy_pct != null) figures.push('Profit ' + pct(r.net_profit_yoy_pct));
  if (r.eps_yoy_pct != null) figures.push('EPS ' + pct(r.eps_yoy_pct));
  return figures.join(' · ') + (figures.some(f => f.endsWith('%')) ? ' YoY' : '');
}

export function verdictHref(r: RecentVerdict) {
  const ticker = encodeURIComponent(r.ticker);
  // A corrected statement belongs to the original result on the board.
  return r.tier ? '/earnings-opportunities?ticker=' + ticker + '&d=' + (r.grade_date || r.filing_date)
    : '/stock-sheet?market=IN&ticker=' + ticker;
}
