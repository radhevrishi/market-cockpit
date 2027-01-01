// zzz1484 — every automatic job in plain words, for the page "Automatic jobs" (System). Pure.
// ai: the job can cost AI money (always inside its own daily ceiling). fixed: other jobs depend on it, so it cannot be paused.
export interface JobWord { group: 'Messages to you' | 'Your book' | 'Results' | 'Prices and screens' | 'Guidance and filings' | 'News and themes' | 'Checks and records'; does: string; ai?: true; fixed?: true }
const M = 'Messages to you', B = 'Your book', R = 'Results', P = 'Prices and screens', G = 'Guidance and filings', N = 'News and themes', C = 'Checks and records';
const w = (group: JobWord['group'], does: string, o: { ai?: true; fixed?: true } = {}): JobWord => ({ group, does, ...o });
export const JOB_WORDS: Readonly<Record<string, JobWord>> = {
  'reviews': w(M, 'Sends your week review on Sunday at 17:00, the month review on the 1st and the year review on 31 December.'),
  'daily-digest': w(M, 'Sends your morning message at 07:30 and your evening message at 22:15.'),
  'movers-alert': w(M, 'Telegram message with the movers of the morning, India.'),
  'watchlist-alert': w(M, 'Telegram message about your watchlist in the morning, India.'),
  'eo-blockbuster-morning': w(M, 'Telegram message with the top India results, morning.'),
  'eo-blockbuster-evening': w(M, 'Telegram message with the top India results, afternoon.'),
  'eo-bb-evening': w(M, 'Telegram message with the top India results, evening.'),
  'daily-summary': w(M, 'Telegram summary of the day.'),
  'user-alerts': w(M, 'Checks the alert rules you saved.'),
  'in-earnings-alert': w(M, 'Sends new top-graded India results that pass your quality rules.'),
  'in-earnings-eod': w(M, 'Makes the evening list of all India results of the day.'),
  'us-earnings-watch': w(M, 'Sends new top-graded USA results that pass your quality rules.'),
  'gainers-brief-in': w(M, 'Writes the brief about the India gainers of the day.'),
  'best-picks': w(M, 'Sends the best picks of the day.'),
  'conviction-catalyst-brief': w(M, 'Writes the brief about the catalysts of your bench.', { ai: true }),
  'portfolio-thesis-watch': w(M, 'Checks if the reasons to own your India holdings changed.'),
  'price-alerts': w(M, 'Checks your price alerts every minute while a market is open.', { fixed: true }),
  'alert-delivery': w(M, 'Delivers fired alerts to your phone, Telegram and e-mail.', { fixed: true }),
  'autopilot-in': w(B, 'Sets and moves your automatic price alerts for India and notes your trades.'),
  'autopilot-us': w(B, 'Sets and moves your automatic price alerts for the USA and notes your trades.'),
  'book-watch-in': w(B, 'Looks for news on your India holdings: sell signals, results, new to-dos.'),
  'book-watch-us': w(B, 'Looks for news on your USA holdings: sell signals, results, new to-dos.'),
  'book-watch': w(B, 'Refreshes the bench and checks your book against it.'),
  'daily-research-portfolio': w(B, 'Reads the fresh results of your holdings.', { ai: true }),
  'us-evidence-check': w(B, 'Finds new company filings for your USA names and reads the newest.', { ai: true }),
  'refresh-earnings-calendar': w(R, 'Updates the results calendar.'),
  'hub-ingest': w(R, 'Fills this month in the India results calendar.'),
  'hub-ingest-next': w(R, 'Fills next month in the India results calendar.'),
  'prewarm-earnings': w(R, 'Grades the newest India results so the page opens fast.'),
  'prewarm-us-earnings': w(R, 'Grades the newest USA results so the page opens fast.'),
  'refresh-bench': w(R, 'Updates the list behind Conviction Beats, India.'),
  'refresh-us-bench': w(R, 'Updates the list behind Conviction Beats, USA.'),
  'results-pdf': w(R, 'Reads new India results from the filed document when no table is out yet.', { ai: true }),
  'results-book': w(R, 'Puts every new result into the ranked results list.', { fixed: true }),
  'nse-results-feed': w(R, 'Reads the exchange feed with new India results.'),
  'india-basis-check': w(R, 'Corrects India grades that were made on parent-only figures.'),
  'india-coverage': w(R, 'Looks for missing or misdated India results and repairs them.'),
  'us-final-grades': w(R, 'Replaces early USA grades when the full report is out.'),
  'eo-track-record': w(R, 'Measures how India results did afterwards.'),
  'eo-track-record-us': w(R, 'Measures how USA results did afterwards.'),
  'build-screener-in': w(P, 'Rebuilds the India stock screener.', { fixed: true }),
  'build-screener-us': w(P, 'Rebuilds the USA stock screener.', { fixed: true }),
  'screener-fill-us': w(P, 'Rebuilds the USA screener once when new figures were added.'),
  'refresh-movers': w(P, 'Refreshes prices and movers.'),
  'us-movers-prewarm': w(P, 'Prepares the USA movers with their reasons.'),
  'options-ideas-in': w(P, 'Looks for chart setups with option plans, India.'),
  'options-ideas-us': w(P, 'Looks for chart setups with option plans, USA.'),
  'options-ideas-chains': w(P, 'Refreshes option prices of the ideas.'),
  'rs-history-in': w(P, 'Keeps the daily relative strength of India companies.'),
  'rs-history-us': w(P, 'Keeps the daily relative strength of USA companies.'),
  'rotation-engine-in': w(P, 'Updates Rotation and Leadership, India.'),
  'rotation-engine-us': w(P, 'Updates Rotation and Leadership, USA.'),
  'theme-cycle-in': w(P, 'Updates the history of sector cycles, India.'),
  'theme-cycle-us': w(P, 'Updates the history of sector cycles, USA.'),
  'leadership-regime-in': w(P, 'Checks if the India market state changed.'),
  'leadership-regime-us': w(P, 'Checks if the USA market state changed.'),
  'home-ema-reclaims': w(P, 'Checks for strong stocks recovering their 50-day or 200-day EMA and confirms the Home alerts after the close.', { fixed: true }),
  'allocation-breadth': w(P, 'Keeps the paper tracker for market breadth.'),
  'macro-warm': w(P, 'Updates the macro cycle page.'),
  'fii-dii': w(P, 'Reads the buying and selling of foreign and domestic funds, India.'),
  'refresh-guidance': w(G, 'Refreshes the growth guidance ledger.'),
  'refresh-guidance-upgrades': w(G, 'Refreshes the guidance lists.'),
  'guidance-board': w(G, 'Updates the raise board with prices and scores.'),
  'earnings-guidance-ingest': w(G, 'Collects guidance from India results.'),
  'ai-guidance-extract': w(G, 'Reads guidance out of new company documents.', { ai: true }),
  'us-guide-check': w(G, 'Checks the guidance of the best USA results.', { ai: true }),
  'radar-coverage': w(G, 'Reads new concall documents for the transformation radar.'),
  'filing-archive-in': w(G, 'Stores new India exchange filings.'),
  'capex-news': w(G, 'Collects news about new plants and capacity.'),
  'strategic-hires': w(G, 'Reads new senior appointments, India.'),
  'intelligence-compute': w(N, 'Rebuilds the Signals page.'),
  'intelligence': w(N, 'Combines the evidence of all pages for the Intelligence list.'),
  'refresh-news-feed': w(N, 'Refreshes the news feed.'),
  'news-archive': w(N, 'Stores the news of the day.'),
  'refresh-special-situations': w(N, 'Refreshes special situations.'),
  'inflection-radar': w(N, 'Searches industry news for turning points.'),
  'choke-themes-weekly': w(N, 'Makes the weekly report on supply bottlenecks.', { ai: true }),
  'transformational-archive': w(N, 'Adds the events of the day to Transformational Gainers.', { ai: true }),
  'daily-research-gainers-us': w(N, 'Finds the reasons behind the USA gainers.', { ai: true }),
  'gainers-in-backup': w(N, 'Steps in when the India gainers research did not run.', { ai: true }),
  'next-cupid-in': w(N, 'Scores every India company against the Cupid pattern.'),
  'next-cupid-us': w(N, 'Scores every USA company against the Cupid pattern.'),
  'ai-screen-text': w(N, 'Collects document lines for the AI screens. No AI cost.'),
  'doc-search-index': w(N, 'Makes new documents searchable.', { ai: true }),
  'data-watch': w(C, 'Checks all data sources, repairs what it can and tells you about faults.', { fixed: true }),
  'ai-verify': w(C, 'Checks AI statements against their source.', { ai: true }),
  'ai-eval': w(C, 'Weekly test of the AI reading quality.', { ai: true }),
  'score-ai-ledger': w(C, 'Scores old AI statements against what happened.', { ai: true }),
  'bets-in': w(C, 'Asks the ten Multibagger Bets questions of every India company.'),
  'bets-us': w(C, 'Asks the ten Multibagger Bets questions of every USA company.'),
  'bets-review-in': w(C, 'Lets the AI compare the new India list of Multibagger Bets once after each trading day.', { ai: true }),
  'bets-review-us': w(C, 'Lets the AI compare the new USA list of Multibagger Bets once after each trading day.', { ai: true }),
  'list-record-in': w(C, 'Notes the names on every India list and how they did.'),
  'list-record-us': w(C, 'Notes the names on every USA list and how they did.'),
  'archive-to-postgres': w(C, 'Moves older data into the archive.'),
  'kv-maintenance': w(C, 'Cleans up expired data.', { fixed: true }),
};
export interface JobRow { name: string; does: string; group: string; ai: boolean; fixed: boolean; last: string | null; ok: boolean | null; error: string | null; next: string | null; paused: boolean; /** switched off through the message choice "Never" */ off: boolean; running: boolean; light: boolean }
/** Failed first, then paused, then by group; inside a group the next one to run first. */
export function orderJobs(rows: readonly JobRow[]): JobRow[] {
  const g = [M, B, R, P, G, N, C] as string[], k = (r: JobRow) => (r.paused || r.off ? 1 : r.ok === false ? 0 : 2 + g.indexOf(r.group));
  return [...rows].sort((a, b) => k(a) - k(b) || String(a.next ?? '9').localeCompare(String(b.next ?? '9')) || a.name.localeCompare(b.name));
}
/** A technical error in words. */
export function plainError(e: string | null): string {
  const s = String(e || '');
  if (!s) return 'It stopped without a reason. The next run tries again.';
  if (/timeout|abort|time budget/i.test(s)) return 'It took too long and was stopped. The next run tries again.';
  if (/40[13]|refus|forbidden|unauthor/i.test(s)) return 'The source refused the request.';
  if (/429|limit|cap/i.test(s)) return 'A limit was reached. It continues when the limit is free again.';
  if (/5\d\d|fetch failed|ECONN|network/i.test(s)) return 'The source did not answer. The next run tries again.';
  return s.slice(0, 160);
}
