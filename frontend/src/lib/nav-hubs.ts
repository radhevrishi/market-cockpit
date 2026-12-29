// ═══════════════════════════════════════════════════════════════════════════
// NAVIGATION HUBS (zzz1294). Pure.
//
// The portal had ~57 favourite chips and ~100 sidebar links in 12 groups. Every page stays where it is (no URL moves, so
// no link or bookmark can break), and the pages are now grouped into SEVEN main hubs. A hub has a home page and
// sub-tabs; India / USA twins are ONE sub-tab with an IN / US switch; saved screens and page sections (Pine presets,
// Theme Rotation, Technicals, Stress) are sub-tabs of their parent instead of separate favourites.
//
//   🛩️ Today · 📅 Earnings · 💼 My Book · 🔍 Discover · 📈 Charts · 🌐 Markets & News · 🧮 Tools & Learn
//
// System pages (status, health, AI runs, settings, diagnostics) are not a hub: they sit in a small System group.
// A test (zzz1294-nav-hubs) checks that every page of the old sidebar and every old favourite is in a hub.
// ═══════════════════════════════════════════════════════════════════════════

import { mergedTarget } from './page-merges';

export interface HubTab {
  /** the sub-tab's own link; for an India / USA pair this is the India one */
  href: string;
  label: string;
  /** the USA twin of the same tool */
  us?: string;
  /** further pages / presets that belong to this sub-tab (matched for highlighting, listed as small links) */
  more?: Array<{ href: string; label: string }>;
  ext?: boolean;
  secondary?: boolean; // specialist tools remain accessible, but do not crowd the primary strip
}
export interface Hub { id: string; label: string; icon: string; home: string; blurb: string; tabs: HubTab[] }

export const HUBS: Hub[] = [
  // zzz1362 — slimmer menu (owner approved "full new layout"): 58 tabs → 41. Tabs that opened the same page twice are gone
  // (Calendar, Price Alerts, Movers, Transformation Radar) and related tools are sub-tabs of one tab (the `more` links,
  // or real workspace tabs: Signals in Daily Ideas, Earnings Trigger in Earnings Hub, Market Cycles in Library). No page
  // is deleted; every old address still opens (lib/page-merges).
  {
    id: 'today', label: 'Today', icon: '🛩️', home: '/cockpit', blurb: 'What needs doing now: actions, ideas, alerts, the weekly review.',
    tabs: [
      { href: '/cockpit', label: 'Action Cockpit' },
      { href: '/ideas', label: 'Daily Ideas', more: [{ href: '/ideas?view=ranking', label: 'Intelligence ranking' }, { href: '/ideas?view=picks', label: 'Best Picks email' }, { href: '/ideas?view=signals', label: 'Signals' }] },   // zzz1319 / zzz1362 — Signals joins
      { href: '/alerts-center', label: 'Alerts', more: [{ href: '/alerts-center?view=price', label: 'Price alerts' }, { href: '/alerts-center?view=news', label: 'News alerts' }, { href: '/alerts-center?view=earnings', label: 'Earnings alerts' }] },
      { href: '/weekly-review', label: 'Weekly Review' },
      { href: '/', label: 'Home Dashboard' },
    ],
  },
  {
    id: 'earnings', label: 'Earnings', icon: '📅', home: '/earnings-opportunities', blurb: 'Results, guidance and the gainers they cause — India and USA.',
    tabs: [
      { href: '/earnings-opportunities', label: 'Earnings Ops', us: '/us-earnings-opportunities' },
      { href: '/watchlists?tab=conviction', label: 'Conviction Beats', us: '/us-conviction-beats' },
      { href: '/guidance', label: 'Guidance' },
      { href: '/ai-gainers', label: 'AI Daily Gainers' },
      { href: '/concall-intel', label: 'Concall Intelligence', more: [{ href: '/concall-intel?tab=radar', label: 'Transformation Radar' }, { href: '/concall-intel?tab=library', label: 'Company library' }] },
      { href: '/earnings-hub', label: 'Earnings Hub', more: [{ href: '/earnings-hub?tab=calendar', label: 'Calendar' }, { href: '/earnings-scan', label: 'Earnings Scan (new)' }, { href: '/earnings-hub?tab=trigger', label: 'Earnings Trigger' }, { href: '/research', label: 'Research' }, { href: '/research?view=search', label: 'Document search' }, { href: '/research?view=desk', label: 'AI Research Desk' }] },
    ],
  },
  {
    id: 'book', label: 'My Book', icon: '💼', home: '/portfolio', blurb: 'What you own, why, and what changed.',
    tabs: [
      { href: '/portfolio', label: 'Portfolio Book', us: '/us-portfolio-book', more: [{ href: '/portfolio?tab=tradebook', label: 'Tradebook' }] },
      { href: '/portfolio-catalysts', label: 'Portfolio Catalysts', us: '/us-portfolio-catalysts' },
      { href: '/exit-radar', label: 'Exits', more: [{ href: '/exit-rules', label: 'Exit Rule (EMA)' }] },   // zzz1334 / zzz1362 — Exit Radar + EMA rule
      { href: '/fundamentals?scope=portfolio', label: 'Portfolio Fundamentals', more: [{ href: '/fundamentals', label: 'Fundamentals' }, { href: '/fundamentals?scope=watchlist', label: 'Watchlist fundamentals' }] },
      { href: '/watchlists', label: 'Watchlist' },
      { href: '/journal', label: 'Journal' },
      { href: '/book-tools', label: 'Risk & Book Tools', more: [{ href: '/book-tools?view=sizing', label: 'Position Sizing' }, { href: '/book-tools?view=coffee', label: 'Coffee Can' }, { href: '/book-tools?view=tax', label: 'Tax Planner' }, { href: '/book-tools?view=watch', label: 'Book Watch' }] },   // zzz1319
    ],
  },
  {
    id: 'discover', label: 'Discover', icon: '🔍', home: '/screeners', blurb: 'Find new names: screens, the lab, radars, multibaggers.',
    tabs: [
      { href: '/business-change', label: 'Business Change', more: [{ href: '/business-change?view=industry', label: 'Industry news (Inflection Radar)' }, { href: '/business-change?view=companies', label: 'Companies (Transformational Gainers)' }, { href: '/business-change?view=proof', label: 'Proof (Transformation screen)' }] },   // zzz1445
      { href: '/bets', label: 'Multibagger Bets', more: [{ href: '/bets?view=proof', label: 'Did the rules work?' }] },   // zzz1490
      { href: '/screeners', label: 'Screeners', more: [{ href: '/screeners?view=jcurve', label: 'J-Curve' }, { href: '/screeners?view=patterns', label: 'Chart patterns' }, { href: '/screeners?view=strength', label: 'RS Scanner' }, { href: '/screeners?view=ai', label: 'AI Screeners' }, { href: '/screeners?view=ai&ai=CV', label: 'Convergence' }, { href: '/screeners?view=ai&ai=SD', label: 'Hold / Sell check' }, { href: '/screeners?view=patterns&screen=mtf-aligned', label: 'Weekly + Monthly aligned' }, { href: '/screeners?view=patterns&screen=mtf-eo-strong', label: 'W+M + Strong result' }] },
      { href: '/company-lab', label: 'Company Lab', more: [{ href: '/stock-sheet', label: 'Company page' }] },
      { href: '/multibagger', label: 'Multibagger', more: [{ href: '/multibagger?tab=five', label: '5-Bagger Path' }, { href: '/multibagger?tab=hundred', label: '100-Bagger screen' }, { href: '/multibagger/screens', label: 'Auto Screens' }, { href: '/rerating', label: 'Re-rating' }, { href: '/hundred-baggers', label: 'Future 100-baggers' }] },
      { href: '/capex-tracker', label: 'Capex Tracker', more: [{ href: '/capex-tracker?tab=board', label: 'Capex scoring (uploads)' }, { href: '/capex-tracker?tab=verdict', label: 'Verdict' }] },   // zzz1310c
      { href: '/special-situations', label: 'Special Situations', more: [{ href: '/special-situations?tab=deals', label: 'Takeover offers' }, { href: '/special-situations?tab=warrants', label: 'Warrants' }, { href: '/event-trackers', label: 'Event Trackers' }, { href: '/event-trackers?view=hires', label: 'Strategic Hires' }, { href: '/event-trackers?view=capital', label: 'Marquee Capital' }, { href: '/event-trackers?view=pharma', label: 'Pharma approvals' }] },
    ],
  },
  {
    id: 'charts', label: 'Charts', icon: '📈', home: '/command-center', blurb: 'Price action: charts, technicals, relative strength, entries.',
    tabs: [
      { href: '/command-center', label: 'Command Center' },   // zzz1320
      { href: '/charts', label: 'Charts + Watchlist', more: [{ href: '/charts/grid', label: 'Multi-chart · Intraday' }] },
      { href: '/multibagger?tab=technicals-ind', label: 'Technicals', us: '/multibagger?tab=technicals-usa' },
      { href: '/cheat-entry', label: 'Entry Desk', more: [{ href: '/cheat-entry?lens=bounce', label: 'Oversold bounces' }, { href: '/cheat-entry?lens=retest', label: 'Breakout + retest' }] },
      { href: '/options-ideas', label: 'Options Ideas' },
    ],
  },
  {
    id: 'markets', label: 'Markets & News', icon: '🌐', home: '/market-leadership', blurb: 'The market regime, money flows, themes and the news.',
    tabs: [
      // zzz1424 — Theme Rotation and Market Leadership are one page
      { href: '/market-leadership', label: 'Rotation & Leadership', more: [{ href: '/market-leadership?tab=evidence', label: 'Theme evidence' }, { href: '/market-leadership?tab=themes', label: 'Theme cycle' }, { href: '/market-leadership?tab=leaders', label: 'Large leaders + holdings' }, { href: '/market-leadership?tab=risk', label: 'Risk & breadth' }, { href: '/market-leadership?tab=performance', label: 'Performance' }, { href: '/market-leadership?tab=cycles', label: 'Past cycles' }, { href: '/theme-library', label: 'Theme library' }, { href: '/market-snapshot', label: 'Market Snapshot' }, { href: '/market-snapshot?tab=movers', label: 'Movers' }] },
      { href: '/macro', label: 'Macro Cycle' },   // zzz1310f
      { href: '/flows', label: 'Flows', more: [{ href: '/flows?view=smart', label: 'Smart Money' }, { href: '/flows?view=ipos', label: 'IPOs' }] },   // zzz1319
      { href: '/news', label: 'News Feed', more: [{ href: '/library?view=triage', label: 'News Triage' }, { href: 'https://www.ibef.org/news/past-news', label: 'IBEF ↗' }] },
      { href: '/bottlenecks', label: 'Bottlenecks', more: [{ href: '/news?choke=1', label: 'Choke-Point Themes' }, { href: '/budget-intel', label: 'Budget Intel' }] },
    ],
  },
  {
    id: 'tools', label: 'Tools & Learn', icon: '🧮', home: '/valuation', blurb: 'Valuation, simulators and the playbooks.',
    tabs: [
      { href: '/valuation', label: 'Valuation' },
      { href: '/simulators', label: 'Simulators' },
      { href: '/my-system', label: 'My System', more: [{ href: '/my-system?view=playbook#stress', label: 'Stress' }, { href: '/my-system?view=os', label: 'Investing OS' }, { href: '/my-system?view=journey', label: 'The Journey' }] },   // zzz1319
      { href: '/library', label: 'Library', more: [{ href: '/library?view=mastery', label: 'Earnings Mastery' }, { href: '/library?view=masterclass', label: 'ET Masterclass' }, { href: '/library?view=winning', label: 'Winning Playbook' }, { href: '/library?view=baid', label: 'Baid Playbook' }, { href: '/library?view=volume', label: 'Volume Rules' }, { href: '/library?view=bottoms', label: 'Bottom Picking' }, { href: '/library?view=cycles', label: 'Market Cycles' }] },   // zzz1319 / zzz1362
    ],
  },
];

/** zzz1445 — the main tabs (13, 14 since zzz1490), in the order of the question they answer (owner chose "Merge to 13", 22 Dec 2026). Alerts opens from Home. */
export const MAIN_TABS: Array<{ group: string; tabs: Array<{ href: string; label: string; what: string; us?: string }> }> = [
  { group: 'Today', tabs: [{ href: '/', label: 'Home', what: 'What needs you today' }] },
  { group: 'My money', tabs: [
    { href: '/portfolio', label: 'Portfolio Book', us: '/us-portfolio-book', what: 'What you own and where it needs a look' },
    { href: '/command-center', label: 'Command Center', what: 'Lists, charts and the state of the book' }] },
  { group: 'Evidence', tabs: [
    { href: '/guidance?view=upgrades', label: 'Guidance Upgrades', what: 'Who raised the outlook' },
    { href: '/earnings-opportunities', label: 'Earnings Opportunities', us: '/us-earnings-opportunities', what: 'New strong results' },
    { href: '/watchlists?tab=conviction', label: 'Conviction', us: '/us-conviction-beats', what: 'The strong results worth keeping' },
    { href: '/concall-intel?tab=library', label: 'Company Library', what: 'What a company said, in its own words' }] },
  { group: 'Ideas', tabs: [
    { href: '/business-change', label: 'Business Change', what: 'Industry news, companies, proof' },
    { href: '/bets', label: 'Multibagger Bets', what: 'Your ten questions: company and chart in one list' },   // zzz1490, the owner asked for this one new tab
    { href: '/multibagger', label: 'Multibagger', what: 'Long-term ranking with 5- and 100-Bagger scores' },
    { href: '/special-situations', label: 'Special Situations', what: 'Takeovers, warrants and other events' },
    { href: '/ai-gainers', label: 'AI Daily Gainers', what: 'Why a share jumped today' }] },
  { group: 'Charts', tabs: [
    { href: '/charts', label: 'Chart + Watchlist', what: 'One chart, your lists' },
    { href: '/screeners', label: 'Screeners', what: 'J-Curve, patterns, strength, AI screens' }] },
];

/** Not a hub — reachable from the sidebar's System group only. */
export const SYSTEM_PAGES: Array<{ href: string; label: string }> = [
  { href: '/system', label: 'System' }, { href: '/system?view=pipelines', label: 'Pipeline status' }, { href: '/system?view=health', label: 'System Health' }, { href: '/system?view=ai', label: 'AI runs' }, { href: '/system?view=sync', label: 'Screens' },   // zzz1319
  { href: '/guidance-diagnostics', label: 'Guidance diagnostics' }, { href: '/settings', label: 'Settings' },
];

/** Every link a hub tab stands for (India, USA, its extra pages). */
export function tabLinks(t: HubTab): string[] { return [t.href, ...(t.us ? [t.us] : []), ...(t.more || []).map((m) => m.href)]; }
export function allHubLinks(): string[] { return HUBS.flatMap((h) => h.tabs.flatMap(tabLinks)); }

/** How well a link matches the current address: -1 = no match; higher = more specific (path + every query key + hash). */
export function linkMatch(link: string, path: string, search: string, hash = ''): number {
  if (/^https?:/.test(link)) return -1;
  const [lp0, lh = ''] = link.split('#');
  const [lp, lq = ''] = lp0.split('?');
  const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
  if (norm(lp) !== norm(path)) return -1;
  const cur = new URLSearchParams(search);
  const want = new URLSearchParams(lq);
  let n = 1;
  for (const [k, v] of want) { if (cur.get(k) !== v) return -1; n += 2; }
  if (lh) { if (hash.replace(/^#/, '') !== lh) return -1; n += 2; }
  // a link without a query loses to the same page opened on one of its own tabs (?tab=… / ?screen=… / ?scope=…)
  if (!lq) for (const k of ['tab', 'screen', 'scope', 'choke', 'view']) if (cur.has(k)) n -= 1;
  return n;
}

/** The hub and sub-tab of the current address (most specific match), or null. */
export function hubFor(path0: string, search0 = '', hash = ''): { hub: Hub; tab: HubTab; link: string; market: 'IN' | 'US' | null } | null {
  // zzz1296 — an old address of a merged page counts as its workspace tab
  // zzz1319 — a hash written into the path ('/playbook#stress') is the hash
  if (path0.includes('#')) { const i = path0.indexOf('#'); if (!hash) hash = path0.slice(i); path0 = path0.slice(0, i); }
  const moved = mergedTarget(path0, search0);
  const [path, search = ''] = moved ? moved.split('?') : [path0, search0];
  let best: { hub: Hub; tab: HubTab; link: string; market: 'IN' | 'US' | null; s: number } | null = null;
  for (const hub of HUBS) for (const tab of hub.tabs) for (const link of tabLinks(tab)) {
    const s = linkMatch(link, path, search, hash);
    if (s >= 0 && (!best || s > best.s)) best = { hub, tab, link, market: tab.us ? (link === tab.us ? 'US' : link === tab.href ? 'IN' : null) : null, s };
  }
  return best ? { hub: best.hub, tab: best.tab, link: best.link, market: best.market } : null;
}
