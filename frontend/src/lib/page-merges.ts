// ═══════════════════════════════════════════════════════════════════════════
// PAGE MERGES (zzz1296). Pure.
//
// Pages that did the same job now live as tabs of one workspace page (components/Workspace). Their old addresses
// forward to the workspace tab, KEEPING every address value (?ticker=, ?theme=, ?p= …), so bookmarks, alert links and
// links inside other pages keep working. The page files stay — the workspaces load them as tabs.
//
//   🔔 /alerts-center   price-alerts · news-alerts · eo-alerts · alerts
//   🧮 /valuation       valuation-calc · auto-valuation · valuations · valuation-bands
//   🔎 /screeners       stock-screener · pine-screener · screener-screens · screener
//   📒 /journal         decisions · thesis · activity-log
//   📈 /guidance        guidance-upgrades · growth-guidance · earnings-guidance · guidance-extractor
//   🧱 /bottlenecks     bottleneck-intel · bottleneck-workbench · transmission · strategic-visibility
//   🧭 /theme-library   critical-themes · themes
//   🎲 /simulators      smallcap / qqq simulators · historical-returns · portfolio-simulator · monte-carlo · return-simulator · buy-strategy
//   📊 /market-snapshot movers · heatmap · in-play · breadth · rrg            (?tab=)
//   📅 /earnings-hub    earnings (scan) · earnings-analysis · pead-tracker   (?tab=)
//   🎙️ /concall-intel   company-intel                                         (?tab=library)
// zzz1319:
//   🩺 /system          status · system-status · system-health · ai-runs · screener-sync
//   🎯 /ideas           intelligence · best-picks
//   🔬 /research        search-docs · ai-desk
//   📚 /library         learn · earnings-mastery · earnings-trigger-masterclass · winning-playbook · gautam-baid · news-triage ·
//                       volume-rules · bottom-picking · double-bottom · fan-principle
//   🧭 /my-system       playbook · investing-os · journey
//   🛡 /book-tools      risk · position-sizing · coffee-can · tax-planner · book-watch
//   📡 /event-trackers  strategic-hires · marquee-capital · marketing-auth
// zzz1445:
//   🧬 /business-change inflection-radar · transformational-gainers · the Transformation screen
//   🔎 /screeners also  rs-scanner · ai-screeners · J-Curve;  🎟 /special-situations also warrants
//   💸 /flows           fii-dii · smart-money · ipos
// ═══════════════════════════════════════════════════════════════════════════

import { ipoWinnerHref, isIpoWinner } from './screener/ipo-winner-route';
export const PAGE_MERGES: Record<string, string> = {
  '/price-alerts': '/alerts-center?view=price',
  '/news-alerts': '/alerts-center?view=news',
  '/eo-alerts': '/alerts-center?view=earnings',
  '/alerts': '/alerts-center?view=rules',
  '/valuation-calc': '/valuation?view=calc',
  '/auto-valuation': '/valuation?view=auto',
  '/valuations': '/valuation?view=table',
  '/valuation-bands': '/valuation?view=bands',
  '/stock-screener': '/screeners?view=fundamentals',
  '/pine-screener': '/screeners?view=patterns',
  '/screener-screens': '/screeners?view=screenerin',
  '/screener': '/screeners?view=results',
  '/decisions': '/journal?view=decisions',
  '/thesis': '/journal?view=thesis',
  '/activity-log': '/journal?view=timeline',
  '/guidance-upgrades': '/guidance?view=upgrades',
  '/growth-guidance': '/guidance?view=growth',
  '/earnings-guidance': '/guidance?view=signals',
  '/guidance-extractor': '/guidance?view=extract',
  '/bottleneck-intel': '/bottlenecks?view=intel',
  '/bottleneck-workbench': '/bottlenecks?view=deepdive',
  '/transmission': '/bottlenecks?view=costs',
  '/strategic-visibility': '/bottlenecks?view=contracts',
  '/critical-themes': '/theme-library?view=structural',
  '/themes': '/theme-library?view=baskets',
  '/smallcap-simulator': '/simulators?view=smallcap',
  '/qqq-simulator': '/simulators?view=nasdaq',
  '/historical-returns': '/simulators?view=history',
  '/portfolio-simulator': '/simulators?view=portfolio',
  '/monte-carlo': '/simulators?view=journey',
  '/return-simulator': '/simulators?view=returns',
  '/buy-strategy': '/simulators?view=buy',
  '/movers': '/market-snapshot?tab=movers',
  '/heatmap': '/market-snapshot?tab=heatmap',
  '/in-play': '/market-snapshot?tab=inplay',
  '/breadth': '/market-snapshot?tab=breadth',
  '/rrg': '/market-snapshot?tab=rrg',
  '/earnings': '/earnings-hub?tab=scan',
  '/earnings-analysis': '/earnings-hub?tab=concall',
  '/pead-tracker': '/earnings-hub?tab=pead',
  '/company-intel': '/concall-intel?tab=library',
  // zzz1319
  '/status': '/system?view=checks',
  '/system-status': '/system?view=pipelines',
  '/system-health': '/system?view=health',
  '/ai-runs': '/system?view=ai',
  '/screener-sync': '/system?view=sync',
  '/intelligence': '/ideas?view=ranking',
  '/best-picks': '/ideas?view=picks',
  '/search-docs': '/research?view=search',
  '/ai-desk': '/research?view=desk',
  '/learn': '/library?view=book',
  '/earnings-mastery': '/library?view=mastery',
  '/earnings-trigger-masterclass': '/library?view=masterclass',
  '/winning-playbook': '/library?view=winning',
  '/gautam-baid': '/library?view=baid',
  '/news-triage': '/library?view=triage',
  '/volume-rules': '/library?view=volume',
  '/bottom-picking': '/library?view=bottoms',
  '/double-bottom': '/library?view=double',
  '/fan-principle': '/library?view=fan',
  '/playbook': '/my-system?view=playbook',
  '/investing-os': '/my-system?view=os',
  '/journey': '/my-system?view=journey',
  '/risk': '/book-tools?view=risk',
  '/position-sizing': '/book-tools?view=sizing',
  '/coffee-can': '/book-tools?view=coffee',
  '/tax-planner': '/book-tools?view=tax',
  '/book-watch': '/book-tools?view=watch',
  '/strategic-hires': '/event-trackers?view=hires',
  '/marquee-capital': '/event-trackers?view=capital',
  '/marketing-auth': '/event-trackers?view=pharma',
  '/fii-dii': '/flows?view=fii',
  '/smart-money': '/flows?view=smart',
  '/ipos': '/flows?view=ipos',
  // zzz1362 — slimmer menu: Signals is a Daily Ideas tab, Earnings Trigger an Earnings Hub tab, Market Cycles a Library
  // tab, and /calendars was the Earnings Hub calendar opened a second time
  '/orders': '/ideas?view=signals',   // /signals redirects to /orders, which lands here
  '/earnings-trigger': '/earnings-hub?tab=trigger',
  '/market-cycles': '/library?view=cycles',
  '/calendars': '/earnings-hub?tab=calendar',
  // zzz1445 — 19 tabs to 13 (owner's choice, 22 Dec 2026)
  '/inflection-radar': '/business-change?view=industry',
  '/transformational-gainers': '/business-change?view=companies',
  '/rs-scanner': '/screeners?view=strength',
  '/ai-screeners': '/screeners?view=ai',
  '/warrants': '/special-situations?tab=warrants',
};

/** Where an old address goes now (its own address values kept; the target's tab wins), or null. */
export function mergedTarget(path: string, search = ''): string | null {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (p === '/stock-screener' || p === '/screeners') {
    const query = new URLSearchParams(search);
    if (isIpoWinner(query.get('screen'))) return ipoWinnerHref(query.get('market'), query.get('symbol'));
  }
  // zzz1424 — Theme Rotation was a Multibagger tab; it is now the Rotation & Leadership page
  if (p === '/multibagger') {
    const old = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    if (old.get('tab') !== 'theme-rotation') return null;
    const region = old.get('region');
    return `/market-leadership${region === 'us' || region === 'india' ? `?market=${region}` : ''}`;
  }
  // zzz1445 — an AI screen was named by ?view=; `view` is the Screeners tab now, so the screen moves to ?ai=
  if (p === '/ai-screeners') {
    const old = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const screen = old.get('view'); old.delete('view');
    if (screen && !old.has('ai')) old.set('ai', screen);
    const rest = old.toString();
    return `/screeners?view=ai${rest ? `&${rest}` : ''}`;
  }
  const to = PAGE_MERGES[p];
  if (!to) return null;
  const [tp, tq = ''] = to.split('?');
  const q = new URLSearchParams(tq);
  const keep = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  // an old ?tab= of the member page itself (e.g. /valuation-calc?tab=learn) stays its own value; the workspace's own
  // key is set by the target and never overwritten
  for (const [k, v] of keep) if (!q.has(k)) q.append(k, v);
  const s = q.toString();
  return s ? `${tp}?${s}` : tp;
}

/** The address a page is shown at now (old address → workspace tab); unchanged when not merged. */
export function currentAddress(href: string): string {
  if (/^https?:/.test(href)) return href;
  const [pq, hash] = href.split('#');
  const [p, q = ''] = pq.split('?');
  const t = mergedTarget(p, q);
  return t ? `${t}${hash ? `#${hash}` : ''}` : href;
}
