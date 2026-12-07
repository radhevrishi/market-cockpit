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
  {
    id: 'today', label: 'Today', icon: '🛩️', home: '/cockpit', blurb: 'What needs doing now: actions, alerts, the weekly review.',
    tabs: [
      { href: '/cockpit', label: 'Action Cockpit' },
      { href: '/ideas', label: 'Daily Ideas', more: [{ href: '/ideas?view=ranking', label: 'Intelligence ranking' }, { href: '/ideas?view=picks', label: 'Best Picks email' }] },   // zzz1319 — Intelligence + Best Picks
      { href: '/', secondary: true, label: 'Home Dashboard' },
      { href: '/orders', secondary: true, label: 'Signals', more: [{ href: '/signals', label: 'Signals board' }] },
      { href: '/alerts-center', label: 'Alerts' },
      { href: '/weekly-review', label: 'Weekly Review' },
      { href: '/calendars', secondary: true, label: 'Calendar' },
    ],
  },
  {
    id: 'earnings', label: 'Earnings', icon: '📅', home: '/earnings-opportunities', blurb: 'Results, guidance and the gainers they cause — India and USA.',
    tabs: [
      { href: '/earnings-opportunities', label: 'Earnings Ops', us: '/us-earnings-opportunities' },
      { href: '/watchlists?tab=conviction', label: 'Conviction Beats', us: '/us-conviction-beats' },
      { href: '/guidance', secondary: true, label: 'Guidance' },
      { href: '/ai-gainers', label: 'AI Daily Gainers' },
      { href: '/transformational-gainers', label: 'Transformational Gainers' },
      { href: '/concall-intel?tab=radar', secondary: true, label: 'Transformation Radar' },
      { href: '/concall-intel', label: 'Concall Intelligence', more: [{ href: '/concall-intel?tab=library', label: 'Company library' }] },
      { href: '/research', secondary: true, label: 'Research', more: [{ href: '/research?view=search', label: 'Document search' }, { href: '/research?view=desk', label: 'AI Research Desk' }] },   // zzz1319
      { href: '/earnings-hub', secondary: true, label: 'Earnings Hub', more: [{ href: '/earnings-scan', label: 'Earnings Scan (new)' }] },
    ],
  },
  {
    id: 'book', label: 'My Book', icon: '💼', home: '/portfolio', blurb: 'What you own, why, and what changed.',
    tabs: [
      { href: '/portfolio', label: 'Portfolio Book', us: '/us-portfolio-book' },
      { href: '/portfolio?tab=tradebook', secondary: true, label: 'Tradebook' },
      { href: '/portfolio-catalysts', label: 'Portfolio Catalysts', us: '/us-portfolio-catalysts' },
      { href: '/exit-radar', label: 'Exit Radar' },
      { href: '/exit-rules', label: 'Exit Rule (EMA)' },   // zzz1334 — price exit rule, every holding
      { href: '/fundamentals?scope=portfolio', label: 'Portfolio Fundamentals', more: [{ href: '/fundamentals', label: 'Fundamentals' }, { href: '/fundamentals?scope=watchlist', label: 'Watchlist fundamentals' }] },
      { href: '/watchlists', label: 'Watchlist' },
      { href: '/alerts-center?view=price', secondary: true, label: 'Price Alerts' },
      { href: '/journal', label: 'Journal' },
      { href: '/book-tools', secondary: true, label: 'Risk & Book Tools', more: [{ href: '/book-tools?view=sizing', label: 'Position Sizing' }, { href: '/book-tools?view=coffee', label: 'Coffee Can' }, { href: '/book-tools?view=tax', label: 'Tax Planner' }, { href: '/book-tools?view=watch', label: 'Book Watch' }] },   // zzz1319
    ],
  },
  {
    id: 'discover', label: 'Discover', icon: '🔍', home: '/screeners', blurb: 'Find new names: screens, the lab, radars, multibaggers.',
    tabs: [
      { href: '/screeners', label: 'Screeners', more: [{ href: '/screeners?view=patterns&screen=mtf-aligned', label: 'Weekly + Monthly aligned' }, { href: '/screeners?view=patterns&screen=mtf-eo-strong', label: 'W+M + Strong result' }] },
      { href: '/company-lab', label: 'Company Lab', more: [{ href: '/stock-sheet', label: 'Stock Sheet' }] },
      { href: '/multibagger', label: 'Multibagger', more: [{ href: '/multibagger/screens', label: 'Auto Screens' }, { href: '/rerating', label: 'Re-rating' }] },
      { href: '/capex-tracker', secondary: true, label: 'Capex Tracker', more: [{ href: '/capex-tracker?tab=board', label: 'Capex scoring (uploads)' }, { href: '/capex-tracker?tab=verdict', label: 'Verdict' }] },   // zzz1310c — capex news ranked (home favourite)
      { href: '/hundred-baggers', secondary: true, label: 'Future 100-baggers' },
      { href: '/inflection-radar', secondary: true, label: 'Inflection Radar' },
      { href: '/news?choke=1', secondary: true, label: 'Choke-Point Themes' },
      { href: '/warrants', label: 'Warrants' },   // zzz1331 — preferential warrant register (was only a lane inside Concall Intelligence)
      { href: '/special-situations', label: 'Special Situations', more: [{ href: '/event-trackers?view=hires', label: 'Strategic Hires' }, { href: '/event-trackers?view=capital', label: 'Marquee Capital' }, { href: '/event-trackers?view=pharma', label: 'Pharma approvals' }] },
      { href: '/event-trackers', secondary: true, label: 'Event Trackers' },   // zzz1319
    ],
  },
  {
    id: 'charts', label: 'Charts', icon: '📈', home: '/command-center', blurb: 'Price action: charts, technicals, movers, entries.',
    tabs: [
      { href: '/command-center', label: 'Command Center' },   // zzz1320 — screener + synced charts + watchlist on one screen
      { href: '/charts', label: 'Charts + Watchlist', more: [{ href: '/charts/grid', label: 'Multi-chart · Intraday' }] },
      { href: '/multibagger?tab=technicals-ind', label: 'Technicals', us: '/multibagger?tab=technicals-usa' },
      { href: '/rs-scanner', secondary: true, label: 'RS Scanner' },   // zzz1310e
      { href: '/market-snapshot?tab=movers', secondary: true, label: 'Movers' },
      { href: '/options-ideas', secondary: true, label: 'Options Ideas' },
      { href: '/cheat-entry', secondary: true, label: 'Entry Desk', more: [{ href: '/cheat-entry?lens=bounce', label: 'Oversold bounces' }, { href: '/cheat-entry?lens=retest', label: 'Breakout + retest' }] },
    ],
  },
  {
    id: 'markets', label: 'Markets & News', icon: '🌐', home: '/market-leadership', blurb: 'The market regime, money flows, themes and the news.',
    tabs: [
      { href: '/market-leadership', label: 'Market Leadership & Risk', more: [{ href: '/market-leadership?tab=risk', label: 'Risk & breadth' }, { href: '/market-leadership?tab=leaders', label: 'Stock leadership' }, { href: '/market-leadership?tab=themes', label: 'Theme radar' }, { href: '/market-leadership?tab=performance', label: 'Performance' }, { href: '/market-leadership?tab=cycles', label: 'Historical cycles' }] },
      { href: '/macro', secondary: true, label: 'Macro Cycle' },   // zzz1310f — RADHEV MACRO port
      { href: '/multibagger?tab=theme-rotation', label: 'Theme Rotation', more: [{ href: '/theme-library', label: 'Theme library' }] },
      { href: '/market-cycles', secondary: true, label: 'Market Cycles' },
      { href: '/flows', label: 'Flows', more: [{ href: '/flows?view=smart', label: 'Smart Money' }, { href: '/flows?view=ipos', label: 'IPOs' }] },   // zzz1319 — FII/DII + Smart Money + IPOs
      { href: '/market-snapshot', secondary: true, label: 'Market Snapshot' },
      { href: '/news', label: 'News Feed', more: [{ href: '/library?view=triage', label: 'News Triage' }] },
      { href: '/bottlenecks', secondary: true, label: 'Bottlenecks' },
      { href: '/budget-intel', secondary: true, label: 'Budget Intel' },
      { href: 'https://www.ibef.org/news/past-news', secondary: true, label: 'IBEF', ext: true },
    ],
  },
  {
    id: 'tools', label: 'Tools & Learn', icon: '🧮', home: '/valuation', blurb: 'Valuation, simulators and the playbooks.',
    tabs: [
      { href: '/valuation', label: 'Valuation' },
      { href: '/simulators', label: 'Simulators' },
      { href: '/my-system', label: 'My System', more: [{ href: '/my-system?view=playbook#stress', label: 'Stress' }, { href: '/my-system?view=os', label: 'Investing OS' }, { href: '/my-system?view=journey', label: 'The Journey' }] },   // zzz1319 — Playbook + Investing OS + Journey
      { href: '/library', label: 'Library', more: [{ href: '/library?view=mastery', label: 'Earnings Mastery' }, { href: '/library?view=masterclass', label: 'ET Masterclass' }, { href: '/library?view=winning', label: 'Winning Playbook' }, { href: '/library?view=baid', label: 'Baid Playbook' }, { href: '/library?view=volume', label: 'Volume Rules' }, { href: '/library?view=bottoms', label: 'Bottom Picking' }] },   // zzz1319 — every guide in one place
      { href: '/earnings-trigger', secondary: true, label: 'Earnings Trigger' },
    ],
  },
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
