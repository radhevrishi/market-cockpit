// zzz1310e — INTELLIGENCE TAB: the inventory of every hub tab and how it feeds the ranking. Pure.
// Every main tab of every hub (lib/nav-hubs HUBS) must appear in TAB_FEEDS — a test (zzz1310-intelligence) fails when a new tab is
// added without saying how (or why not) it feeds the Intelligence tab, so no tab can be missed silently.
import type { Family } from '@/lib/best-picks/score';

export type SourceKind = 'stock' | 'context' | 'marks' | 'placeholder';
export interface SourceMeta {
  id: string; label: string; kind: SourceKind;
  /** families the source adds evidence to */
  families: Family[];
  /** the tab that shows this source (link from a chip) */
  href: string;
  /** one plain line: what is read */
  what: string;
}

/** Every source the Intelligence run reads (status ids in the run's coverage list start with these ids). */
export const SOURCES: SourceMeta[] = [
  // ── shared with the Daily Best Picks email ──
  { id: 'regime', label: 'Market regime', kind: 'context', families: [], href: '/market-leadership', what: 'Bull / pullback / correction / bear per market — sets how careful the list is.' },
  { id: 'panel', label: 'VIX + breadth panel', kind: 'context', families: [], href: '/options-ideas', what: 'Fear gauge and % of stocks above their 50 / 200-day lines.' },
  { id: 'snap', label: 'Stock screener snapshot', kind: 'stock', families: [], href: '/screeners?view=fundamentals', what: 'Price, trend, size, stage, Rule of 40, ROCE for every company — the base of every check.' },
  { id: 'earnings', label: 'Earnings Ops / Conviction Beats', kind: 'stock', families: ['EARNINGS'], href: '/earnings-opportunities', what: 'BLOCKBUSTER / STRONG results of the last 45 days (the Conviction Beats bench).' },
  { id: 'guidance', label: 'Guidance Upgrades', kind: 'stock', families: ['GUIDANCE'], href: '/guidance?view=upgrades', what: 'Formal guidance raises and cuts (a cut is a veto).' },
  { id: 'events', label: 'Transformational Gainers', kind: 'stock', families: ['EVENT'], href: '/transformational-gainers', what: 'Orders, capacity, approvals, new business, deals from AI Daily Gainers (multibagger chance high / medium).' },
  { id: 'radar', label: 'Transformation Radar', kind: 'stock', families: ['RADAR'], href: '/concall-intel?tab=radar', what: 'Confirmed and watch-list business changes read from concalls and presentations.' },
  { id: 'setups', label: 'Options Ideas', kind: 'stock', families: ['SETUP'], href: '/options-ideas', what: 'Call setups graded A+ / A (VCP and multi-year breakout at B).' },
  { id: 'book', label: 'Your book + logbook', kind: 'marks', families: [], href: '/portfolio', what: 'Holdings (marked HELD) and the decision logbook (REJECTED names left out unless something new).' },
  { id: 'results', label: 'Results calendar', kind: 'context', families: [], href: '/calendars', what: 'Next results date — a warning when results are within 7 days.' },
  // ── added for the Intelligence tab ──
  { id: 'rs', label: 'RS Scanner', kind: 'stock', families: ['MOMENTUM'], href: '/rs-scanner', what: 'RS line new high before price, rising RS rank, top RS in top industry groups.' },
  { id: 'tech', label: 'Technicals (chart patterns, volume, entries, movers)', kind: 'stock', families: ['SETUP', 'VOLUME'], href: '/multibagger?tab=technicals-ind', what: 'Pattern breakouts (VCP, multi-year, cup, flat base…), trend template, 21-day EMA entries, accumulation grade, volume breakouts, pocket pivots, big up days on volume.' },
  { id: 'screens', label: 'Your stock-screener screens', kind: 'stock', families: ['SCREEN'], href: '/screeners?view=fundamentals', what: 'How many of your built-in screens a company passes (bear / crash screens left out).' },
  { id: 'specsit', label: 'Special Situations', kind: 'stock', families: ['EVENT'], href: '/special-situations', what: 'Tier 1 / Tier 2 tradable events (spin-offs, tenders, buybacks, open offers…).' },
  { id: 'filings', label: 'Order book + rating actions', kind: 'stock', families: ['EVENT'], href: '/concall-intel', what: 'Exchange filings: orders received and credit-rating upgrades (India).' },
  { id: 'signals', label: 'Signals', kind: 'stock', families: ['EVENT'], href: '/orders', what: 'Filed orders / deals the Signals engine rates BUY or ADD from actual values.' },
  { id: 'deals', label: 'Smart money (bulk / block deals)', kind: 'stock', families: ['FLOW'], href: '/smart-money', what: 'Last session\'s bulk / block BUYS by funds — trading desks and same-day round trips left out (India).' },
  { id: 'inflection', label: 'Inflection Radar', kind: 'stock', families: ['THEME'], href: '/inflection-radar', what: 'Companies in industries with a strong inflection signal.' },
  { id: 'choke', label: 'Choke-Point Themes', kind: 'stock', families: ['THEME'], href: '/news?choke=1', what: 'Small / mid candidates of qualifying choke-point themes.' },
  { id: 'themes', label: 'Theme Rotation', kind: 'stock', families: ['THEME'], href: '/multibagger?tab=theme-rotation', what: 'Members of themes whose verdict is BUY or EARLY BUY.' },
  { id: 'watch', label: 'Watchlist', kind: 'marks', families: [], href: '/watchlists', what: 'Names on your watchlist are marked WATCH.' },
  // ── built by other patches: wired after they merge (reported as "not available yet") ──
  { id: 'forensic', label: 'Company Lab forensic score', kind: 'placeholder', families: [], href: '/company-lab', what: 'Worked out per company when you load it in Company Lab (not for the whole market) — open a name there before buying.' },
  { id: 'next-pgel', label: 'Next PGEL score', kind: 'stock', families: ['RADAR'], href: '/transformational-gainers', what: 'The 10-test PG Electroplast score of Transformational Gainers companies — 60+ confirms a name already on the list.' },
  { id: 'capex', label: 'Capex Tracker', kind: 'stock', families: ['EVENT'], href: '/capex-tracker', what: 'Capex projects of the last 120 days with a PGEL-pattern capex score of 60+ (small / mid caps).' },
  { id: 'vwap', label: 'IPO / Earnings anchored VWAP', kind: 'placeholder', families: [], href: '/multibagger?tab=technicals-ind', what: 'Read from the screener rows: a warning when the price is below its Earnings VWAP since results.' },
];
export const SOURCE_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));
/** "snap-IN" → "snap" */
export const sourceIdOf = (statusId: string) => statusId.replace(/-(IN|US)$/, '');

/** How every hub tab feeds the Intelligence tab: source ids, or a plain reason it is not a stock source. */
export const TAB_FEEDS: Record<string, { sources: string[]; note?: string }> = {
  // Today
  '/cockpit': { sources: ['snap', 'earnings', 'setups', 'book'], note: 'The Action Cockpit reads the same holdings, bench, setups and screener rows.' },
  '/ideas': { sources: ['earnings', 'guidance', 'events', 'radar', 'setups'], note: 'This tab (Intelligence ranking) and the daily Best Picks email built from the same families.' },
  '/': { sources: ['snap', 'earnings', 'book'], note: 'Home panels show the same sources.' },
  '/orders': { sources: ['signals'] },
  '/alerts-center': { sources: [], note: 'Your alert rules — not a stock source.' },
  '/weekly-review': { sources: ['book'], note: 'Review of your own book.' },
  '/calendars': { sources: ['results'] },
  // Earnings
  '/earnings-opportunities': { sources: ['earnings'] },
  '/watchlists?tab=conviction': { sources: ['earnings'], note: 'Conviction Beats = the server bench of BLOCKBUSTER / STRONG results.' },
  '/guidance': { sources: ['guidance'], note: 'Growth guidance and guidance signals are counted through the guidance archive.' },
  '/ai-gainers': { sources: ['events'], note: 'AI Daily Gainers events reach the ranking through the Transformational Gainers board (built from them).' },
  '/transformational-gainers': { sources: ['events', 'next-pgel'] },
  '/concall-intel?tab=radar': { sources: ['radar'] },
  '/concall-intel': { sources: ['filings'], note: 'Order receipts and rating actions from the exchange filing feed.' },
  '/research': { sources: [], note: 'Document search + AI briefs on demand — not a stock source.' },
  '/earnings-hub': { sources: ['earnings'], note: 'Same graded results as Earnings Ops.' },
  // My Book
  '/portfolio': { sources: ['book'] },
  '/portfolio?tab=tradebook': { sources: ['book'] },
  '/portfolio-catalysts': { sources: ['book', 'earnings'] },
  '/exit-radar': { sources: ['book'], note: 'Exit signals for holdings — vetoes here come from the stage / trend checks.' },
  '/exit-rules': { sources: ['book'], note: 'EMA exit rule per holding — price only; the Intelligence vetoes already use stage / trend.' },   // zzz1334
  '/fundamentals?scope=portfolio': { sources: ['snap'] },
  '/watchlists': { sources: ['watch'] },
  '/alerts-center?view=price': { sources: [], note: 'Your price alerts — not a stock source.' },
  '/journal': { sources: ['book'], note: 'The decision logbook (REJECTED marks).' },
  '/book-tools': { sources: ['book'] },
  // Discover
  '/screeners': { sources: ['screens', 'tech'] },
  '/company-lab': { sources: ['forensic'], note: 'Company Lab scores are worked out on demand for the companies you load, not for the whole market; quality here comes from the screener (Rule of 40, ROCE).' },
  '/multibagger': { sources: ['screens', 'capex'], note: 'Multibagger screens run on the same screener data as your stock-screener screens.' },
  '/hundred-baggers': { sources: ['snap'], note: 'Built from the same screener data (quality points).' },
  '/inflection-radar': { sources: ['inflection'] },
  '/news?choke=1': { sources: ['choke'] },
  '/special-situations': { sources: ['specsit'] },
  '/ai-screeners': { sources: [], note: 'Reads this tab’s evidence plus the screener figures and runs seven rule screens on them — a consumer of the ranking, not a new source.' },   // zzz1396
  '/warrants': { sources: [], note: 'Preferential warrant issues from filings (stage, in the money, money still to come) — shown on their own page, not yet scored here.' },   // zzz1331
  '/event-trackers': { sources: [], note: 'Hires, marquee investors and pharma approvals from filings — shown on their own tabs, not yet scored here.' },
  '/capex-tracker': { sources: ['capex'] },
  // Charts
  '/charts': { sources: ['watch'], note: 'Chart lists stay in your browser; the watchlist is read.' },
  '/command-center': { sources: ['snap', 'tech', 'watch'], note: 'Your TradingView-style screens (IPO leaders, gainers, RS Stage 2, volume surges) on the same screener data, with charts and the watchlist on one screen.' },
  '/multibagger?tab=technicals-ind': { sources: ['tech', 'vwap'] },
  '/market-snapshot?tab=movers': { sources: ['tech'], note: 'Big up days on heavy volume.' },
  '/options-ideas': { sources: ['setups', 'panel'] },
  '/cheat-entry': { sources: ['tech', 'setups'], note: 'Support entries (50 / 200-day, 21-day EMA) and breakout retests. Oversold bounces are a trading lane, not a pick, and are not counted.' },
  '/rs-scanner': { sources: ['rs'] },
  // Markets & News
  '/market-leadership': { sources: ['regime', 'rs'], note: 'Market leaders are large companies; group leadership is read through RS by industry group.' },
  '/multibagger?tab=theme-rotation': { sources: ['themes'] },
  '/market-cycles': { sources: [], note: 'History handbook — not a stock source.' },
  '/macro': { sources: ['regime'], note: 'The macro cycle reading — context for how careful to be, not a stock source.' },
  '/flows': { sources: ['deals'], note: 'Market-wide flows; company deals come from the bulk / block list.' },
  '/market-snapshot': { sources: ['tech'] },
  '/news': { sources: ['choke'], note: 'News itself is not scored (headlines repeat); its events reach the ranking through filings, Signals and the radars.' },
  '/bottlenecks': { sources: ['choke'], note: 'Bottleneck themes; company names come through the choke-point themes.' },
  '/budget-intel': { sources: [], note: 'Budget notes — not a stock source.' },
  'https://www.ibef.org/news/past-news': { sources: [], note: 'Outside site.' },
  // Tools & Learn
  '/valuation': { sources: [], note: 'Calculators — not a stock source.' },
  '/simulators': { sources: [], note: 'Simulators — not a stock source.' },
  '/my-system': { sources: [], note: 'Playbook / OS — not a stock source.' },
  '/library': { sources: [], note: 'Reading — not a stock source.' },
  '/earnings-trigger': { sources: [], note: 'An upload analyzer — not a stored stock source.' },
};

/** Which hub tab a piece of evidence came from (chip link), by its tool name. */
export const TOOL_HREF: Record<string, string> = {
  'Earnings Ops': '/earnings-opportunities', 'Guidance Upgrades': '/guidance?view=upgrades', 'Transformational Gainers': '/transformational-gainers',
  'Transformation Radar': '/concall-intel?tab=radar', 'Options Ideas': '/options-ideas', 'Entry Desk': '/cheat-entry',
  'RS Scanner': '/rs-scanner', 'Chart patterns': '/screeners?view=patterns', 'Technicals': '/multibagger?tab=technicals-ind', 'Volume': '/library?view=volume',
  'Movers': '/market-snapshot?tab=movers', 'Your screens': '/screeners?view=fundamentals', 'Special Situations': '/special-situations',
  'Order book': '/concall-intel', 'Rating action': '/concall-intel', 'Signals': '/orders', 'Smart money': '/smart-money',
  'Inflection Radar': '/inflection-radar', 'Choke-Point Themes': '/news?choke=1', 'Theme Rotation': '/multibagger?tab=theme-rotation',
};
