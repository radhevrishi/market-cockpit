'use client';

import PageFlow from '@/components/flow/PageFlow';
import CompanyBar from '@/components/flow/CompanyBar';
import { RENEW_EVENT } from '@/lib/page-flow';
import { tickerFromHref } from '@/lib/desktop-keys';
import { Fragment, ReactNode, type MouseEvent as ReactMouseEvent, useEffect, useState, useMemo } from 'react';
import NavLink from '@/components/NavLink';   // zzz1052 — prefetch on hover / focus / press, not on scroll-into-view
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { getFavourites, toggleFavourite, subscribeFavourites } from '@/lib/nav-favourites';
import { HUBS, MAIN_TABS, SYSTEM_PAGES } from '@/lib/nav-hubs';
import HubTabs from '@/components/HubTabs';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3, Newspaper, Calendar, Briefcase, Compass, Bell, Settings, LogOut, ChevronDown, BookMarked, Search,
  TrendingUp, Grid3X3, RefreshCw, Filter, Globe, Rocket, Shield, LineChart, Star, Microscope, Factory, Zap, ScanSearch,
} from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
// zzz855 — the drawer (react-query + date-fns + its own fetches) only loads when a ticker is opened.
const TickerDrawer = dynamic(() => import('@/components/TickerDrawer'), { ssr: false });
import GlobalSearch from '@/components/GlobalSearch';
import { OPEN_PORTAL_SEARCH } from '@/lib/portal-search';
import { PdfExportButton } from '@/components/PdfExportButton';
import ScreenThemeToggle from '@/components/ScreenThemeToggle';
import MarketHours from '@/components/MarketHours';
import RegimeBanner from '@/components/RegimeBanner'; // zzz524 — portal-wide market regime
import StockPassport from '@/components/StockPassport'; // zzz524 — global one-symbol overlay
// PATCH 0283 — Surface Conviction Beats count in the global header.
import { getConvictionTickers, getConvictionList, readConvictionBin, getBenchSince } from '@/lib/conviction-beats';
import { mergeIndiaBench } from '@/lib/fundamentals/universe';
import { scheduleBookSync } from '@/lib/book-sync-client';
import { startBenchSync } from '@/lib/bench-sync';
import { startVaultSync } from '@/lib/user-vault-client';   // zzz883 — personal data copied to the server
import { startTechRefresh } from './multibagger/tech-refresh';   // zzz1308 — Technicals rows kept current on every page
import VaultSyncNotice from '@/components/VaultSyncNotice';
// zzz796 — installable app: phone tab bar, favourites sheet, menu drawer, install help.
import MobileNav from '@/components/pwa/MobileNav';
import { InstallBanner } from '@/components/pwa/InstallApp';
import QuickNote from '@/components/pwa/QuickNote';   // zzz1428
import Glance from '@/components/pwa/Glance';
import OfflineBar from '@/components/pwa/OfflineBar';
import { clearCopy } from '@/lib/home-copy';
import DesktopShortcuts from '@/components/pwa/DesktopShortcuts';   // zzz1379 — Mac app: ⌘1–7 hubs, ? list
import pwa from '@/components/pwa/pwa.module.css';
import { affectsConvictionBadge, affectsBookSync, navPrefetch, shellFetchJson, whenIdle } from '@/lib/shell-fetch';
const AlertBell = dynamic(() => import('@/components/alerts/AlertBell'), { ssr: false });   // zzz1054

interface NavItem { href: string; label: string; icon: ReactNode; }

// PATCH 0603 — Grouped sidebar. INSTITUTIONAL_REVIEW.md called out the
// 28-item flat nav as cognitive overload. New structure groups every
// surface into 9 collapsible parents. URLs are unchanged so deep links
// and bookmarks still work; only the visual organisation changes.
interface NavGroup { id: string; label: string; icon: ReactNode; items: NavItem[]; }

// zzz707 — the rail has ~40 destinations; the ones opened every morning are
// scattered across five groups. Favourites pins them without reordering
// anything: a starred item still appears in its own group, because a tab
// quietly vanishing from where you expect it is worse than a long rail.

// zzz1294 — the sidebar IS the seven hubs (lib/nav-hubs.ts) plus a small System group. Every page of the old
// 12-group rail is in a hub (test zzz1294-nav-hubs); India / USA twins sit side by side, a tab's extra pages under it.
const HUB_ICON: Record<string, (cls: string) => ReactNode> = {
  today: (c) => <Compass className={c} />, earnings: (c) => <LineChart className={c} />, book: (c) => <Briefcase className={c} />,
  discover: (c) => <ScanSearch className={c} />, charts: (c) => <TrendingUp className={c} />, markets: (c) => <Globe className={c} />, tools: (c) => <BookMarked className={c} />,
};
const NAV_GROUPS: NavGroup[] = [
  ...HUBS.map((h): NavGroup => ({
    id: h.id, label: `${h.label}`, icon: HUB_ICON[h.id]?.('w-5 h-5') ?? <Star className="w-5 h-5" />,
    items: h.tabs.filter((t) => !t.ext).flatMap((t) => [
      { href: t.href, label: t.us ? `${t.label} (India)` : t.label, icon: HUB_ICON[h.id]?.('w-4 h-4') ?? <Star className="w-4 h-4" /> },
      ...(t.us ? [{ href: t.us, label: `${t.label} (USA)`, icon: <Globe className="w-4 h-4" /> }] : []),
      ...(t.more || []).filter((m) => m.href.startsWith('/')).map((m) => ({ href: m.href, label: `· ${m.label}`, icon: <BarChart3 className="w-4 h-4" /> })),
    ]),
  })),
  { id: 'system', label: 'System', icon: <Bell className="w-5 h-5" />, items: SYSTEM_PAGES.map((x) => ({ href: x.href, label: x.label, icon: <Shield className="w-4 h-4" /> })) },
];

// Flat NAV preserved for any code that still iterates flatly (e.g. CmdK
// search). Auto-derived from groups so we don't maintain two arrays.
const NAV: NavItem[] = NAV_GROUPS.flatMap(g => g.items);

// _LEGACY_NAV_FOR_REFERENCE_ — keep the old flat list compiled-out so future
// readers can see the pre-0603 ordering / comments at a glance.
const _LEGACY_NAV: NavItem[] = [
  { href: '/news',          label: 'News Feed',          icon: <Newspaper className="w-5 h-5" /> },
        { href: '/fundamentals', label: 'Fundamentals', icon: <BarChart3 className="w-4 h-4" /> },
  // PATCH 0090: heatmap + movers merged into Market Snapshot (toggle inside)
  { href: '/market-snapshot', label: 'Market Snapshot',  icon: <Grid3X3 className="w-5 h-5" /> },
  { href: '/portfolio',     label: 'Portfolio',          icon: <Briefcase className="w-5 h-5" /> },
  { href: '/watchlists',    label: 'Watchlist',          icon: <BookMarked className="w-5 h-5" /> },
  // PATCH 0209: 'Intelligence' was confusing — it routed to /orders, suggesting a
  // trade-order page, but the content is a signals workbench. Relabel to 'Signals'.
  { href: '/orders',        label: 'Signals',            icon: <Shield className="w-5 h-5" /> },
  // PATCH 0092: Special Situations pillar (SPIN / M&A / TURN / CAP scanners)
  { href: '/special-situations', label: 'Special Situations', icon: <Compass className="w-5 h-5" /> },
  // PATCH 0773 — Rating Actions legacy flat-nav entry DELETED (matches
  // the grouped-nav removal at line ~89). Page route also removed.
  // PATCH 0091: Earnings + Earnings AI + Calendar merged into Earnings Hub (sub-tabs inside)
  { href: '/earnings-hub',  label: 'Earnings Hub',       icon: <LineChart className="w-5 h-5" /> },
  // PATCH 0123: bring back the legacy /earnings page (Portfolio + Watchlist + 750-company
  // custom universe earnings cards with YoY/QoQ + EPS deltas).  The page file was never
  // deleted, only the sidebar link.  Restored as a separate entry so Earnings Hub is
  // untouched.  User: 'don't change earnings hub — that is my best use functionality'.
  { href: '/earnings',      label: 'Earnings Scan',      icon: <BarChart3 className="w-5 h-5" /> },
  // PATCH 0130: Earnings Opportunities Pro — BLOCKBUSTER/STRONG/MIXED/AVOID
  // grading of Indian earnings filings, modelled on earningspulse.ai.
  { href: '/earnings-opportunities', label: 'Earnings Opportunities', icon: <Star className="w-5 h-5" /> },
  { href: '/guidance-upgrades', label: 'Guidance Upgrades', icon: <LineChart className="w-5 h-5" /> },
  { href: '/growth-guidance', label: 'Growth Guidance', icon: <TrendingUp className="w-5 h-5" /> },
  // PATCH 0350 — Strategic Visibility moved next to the earnings intelligence
  // cluster (it surfaces transformational-contract / mega-deal wins which is
  // an earnings-adjacent decision surface). Was previously sandwiched between
  // Bottleneck Workbench and RRG which obscured its connection to earnings.
  { href: '/strategic-visibility', label: 'Strategic Visibility', icon: <Star className="w-5 h-5" /> },
  { href: '/multibagger',   label: 'Multibagger',        icon: <Star className="w-5 h-5" /> },
  // VALUATION-C — automated valuation models (DCF / EV-EBITDA / Graham / EPV
  // / Reverse-DCF / Justified-P/E / P/B-ROE / Sector-PE / Owner-Earnings /
  // Asset-Floor) with Bull/Base/Bear cases and bulk-import for concall
  // guidance text. Slots next to Multibagger because it shares the same
  // localStorage upload universe (mb_excel_scored_v2).
  { href: '/valuations',    label: 'Valuations',         icon: <Star className="w-5 h-5" /> },
  // PATCH 0107 / 0171: Concall Intelligence Engine v2.
  // PATCH 0553/0554 — above Decision Logbook (zzz935: Super Investors removed).
  { href: '/concall-intel', label: 'Concall Intelligence', icon: <Microscope className="w-5 h-5" /> },
  // PATCH 0454 TIER1-A — Decision Logbook (queryable journal of every BUY /
  // WATCH / NEUTRAL / REJECTED across both markets, with CSV export).
  { href: '/decisions',     label: 'Decision Logbook',   icon: <BookMarked className="w-5 h-5" /> },
  // PATCH 0093: Single-Stock Sheet — 16-section institutional checklist runner
  { href: '/stock-sheet',   label: 'Company page',       icon: <BookMarked className="w-5 h-5" /> },
  // PATCH 0094: Re-rating Screener — margin expansion + model shift + multiple expansion
  { href: '/rerating',      label: 'Re-rating',          icon: <TrendingUp className="w-5 h-5" /> },
  { href: '/bottleneck-intel', label: 'Bottleneck Intel', icon: <Microscope className="w-5 h-5" /> },
  // PATCH 0235 — Per-theme workbench (frontend v0 on existing data)
  { href: '/bottleneck-workbench', label: 'Bottleneck Workbench', icon: <Microscope className="w-5 h-5" /> },
  { href: '/rrg',           label: 'RRG',                icon: <RefreshCw className="w-5 h-5" /> },
  { href: '/screener',      label: 'Screener',           icon: <Filter className="w-5 h-5" /> },
  { href: '/stock-screener', label: 'Stock Screener',   icon: <Filter className="w-5 h-5" /> },
  { href: '/pine-screener',  label: 'Pine Screener',    icon: <ScanSearch className="w-5 h-5" /> },   // zzz983
  { href: '/charts',        label: 'Charts',             icon: <LineChart className="w-5 h-5" /> },
  { href: '/charts/grid',   label: 'Multi-chart · Intraday', icon: <LineChart className="w-5 h-5" /> },   // zzz1088
  // PATCH 0168: Market Breadth Indicator
  { href: '/breadth',       label: 'Breadth',            icon: <BarChart3 className="w-5 h-5" /> },
  // PATCH 0096 / 0170: Live Input Cost → Equity Transmission
  { href: '/transmission',  label: 'Transmission',       icon: <TrendingUp className="w-5 h-5" /> },
  // PATCH 0455 — Company Intelligence Hub. Upload concall transcripts /
  // PPTs / guidance docs once → site-wide retrievable corpus + auto-
  // extracted guidance items (revenue / EBITDA / capex / peak / orderbook).
  { href: '/company-intel', label: 'Company Intelligence', icon: <BookMarked className="w-5 h-5" /> },
  { href: '/ipos',          label: 'IPOs',               icon: <Rocket className="w-5 h-5" /> },
  // PATCH 0237: Client-side news alert rules v0
  { href: '/news-alerts',   label: 'News Alerts',        icon: <Bell className="w-5 h-5" /> },
  // PATCH 0219: System Status — per-pipeline heartbeats for institutional trust.
  { href: '/status',        label: 'System Status',      icon: <Bell className="w-5 h-5" /> },
  // zzz1050: AI runs (model calls, cost vs cap, failures)
  { href: '/ai-runs',       label: 'AI runs',            icon: <BarChart3 className="w-5 h-5" /> },
  // PATCH 0089: macro-maps removed — header ticker covers global indices/currencies/commodities
  // PATCH 0091: standalone /calendars also merged into Earnings Hub above
];

interface UserProfile {
  id: string;
  user_id: string;
  display_name: string | null;
  timezone: string;
  preferred_markets: string[];
  preferred_themes: string[];
  notification_channels: Record<string, boolean>;
}

export default function DashboardClient({ children }: { children: ReactNode }) {
  // zzz707 — favourites, read once and kept in sync across tabs.
  const [favs, setFavs] = useState<string[]>([]);
  // zzz1381 — rail: slim (icons only), which hub groups are open, page filter; kept in this browser
  const [railSlim, setRailSlimState] = useState(false);
  const [railOpen, setRailOpenState] = useState<Record<string, boolean>>({});
  const [railQ, setRailQ] = useState('');
  useEffect(() => {
    try { setRailSlimState(localStorage.getItem('mc:rail:slim:v1') === '1'); const o = JSON.parse(localStorage.getItem('mc:rail:open:v1') || '{}'); if (o && typeof o === 'object') setRailOpenState(o); } catch { /* defaults */ }
  }, []);
  const setRailSlim = (v: boolean) => { setRailSlimState(v); try { localStorage.setItem('mc:rail:slim:v1', v ? '1' : '0'); } catch { /* private mode */ } };
  const setRailOpen = (o: Record<string, boolean>) => { setRailOpenState(o); try { localStorage.setItem('mc:rail:open:v1', JSON.stringify(o)); } catch { /* private mode */ } };
  useEffect(() => {
    const sync = () => setFavs(getFavourites());
    sync();
    return subscribeFavourites(sync);
  }, []);
  const favGroup = useMemo(() => {
    if (!favs.length) return null;
    const all = NAV_GROUPS.flatMap((g) => g.items);
    // Ordered by the rail's own order, not by when each was starred, so the
    // shortcut list reads the same way the sidebar below it does.
    const items = all.filter((i) => favs.includes(i.href));
    return items.length ? { items } : null;
  }, [favs]);
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [drawerTicker, setDrawerTicker] = useState<{ symbol: string; exchange?: string } | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // PATCH 0283 — Global Conviction Beats count chip. Reads bench size from
  // the existing lib + listens for cross-tab updates. Clicking jumps to
  // /earnings-opportunities where the bench lives.
  const [convictionCount, setConvictionCount] = useState<number>(0);
  // zzz813: the badge used to count only THIS BROWSER's copy of the bench
  // (localStorage, often a handful of names) while the Conviction Beats page
  // and Portfolio Catalysts read the SERVER list (~300). It now shows the
  // same merged count they use: server list + names only in this browser −
  // names removed here (mergeIndiaBench).
  const [convictionTitle, setConvictionTitle] = useState<string>('');
  // zzz833: one number, two markets, both named — the US bench comes from the same server list the US pages use
  const [usBenchCount, setUsBenchCount] = useState<number | null>(null);
  // zzz880: the Conviction Beats "bench starts on" date, shown in the chip so a small India count explains itself ("India 4 (from 10-01)")
  const [benchSinceHeader, setBenchSinceHeader] = useState<string | null>(null);
  // zzz855 — read after the page's own requests have started (idle), one shared request.
  useEffect(() => whenIdle(() => {
    shellFetchJson<any>('/api/v1/bench-us?view=tickers')
      .then((j) => { if (j && Array.isArray(j.entries)) setUsBenchCount(new Set(j.entries.map((e: any) => String(e?.ticker || '').toUpperCase()).filter(Boolean)).size); })
      .catch(() => { /* chip shows the India count and says the US list is not read */ });
  }), []);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let server: Array<{ ticker: string; company: string | null; tier: string | null; filing_date: string | null }> | null = null;
    const recount = () => {
      try {
        // zzz880: same scope as the Conviction Beats tab — its "bench starts on" date, and a removal hides only the filing it removed
        const since = getBenchSince();
        setBenchSinceHeader(since);
        if (!server) {
          const count = getConvictionTickers().size;
          setConvictionCount(count);
          setConvictionTitle(`${count} in this browser (server list not read yet)`);
          return;
        }
        const okSince = (d: unknown) => !since || String(d || '').slice(0, 10) >= since;
        const local = (getConvictionList() as any[]).filter((e) => okSince(e?.filing_date)).map((e) => ({ ticker: String(e?.ticker || ''), company: e?.company || null }));
        const removed = (readConvictionBin() as any[]).map((e) => ({ ticker: String(e?.ticker || ''), filing_date: e?.filing_date || null })).filter((e) => !!e.ticker);
        const mg = mergeIndiaBench(server.filter((x) => okSince(x.filing_date)), local, removed);
        setConvictionCount(mg.names.length);
        setConvictionTitle(`${mg.names.length} names: ${mg.server} on the server list${mg.localOnly ? ` + ${mg.localOnly} only in this browser` : ''}${mg.removed ? ` − ${mg.removed} removed here` : ''}`);
      } catch { try { setConvictionCount(getConvictionTickers().size); } catch { setConvictionCount(0); } }
    };
    const refresh = () => recount();
    const onStorage = (event: StorageEvent) => { if (affectsConvictionBadge(event.key)) recount(); };
    recount();
    // zzz855 — idle + shared request (the count from this browser shows meanwhile, title says so)
    let alive = true;
    // zzz880 — one failed read (e.g. during a redeploy) left the chip on "India 5" (this browser's own names) for the whole session.
    // The read now retries (5 s, 20 s, 60 s) and runs again when the tab comes back into view.
    const retryTimers: ReturnType<typeof setTimeout>[] = [];
    const readServer = (attempt: number) => {
      shellFetchJson<any>('/api/v1/bench?view=tickers')
        .then((j) => {
          if (!alive) return;
          if (j && Array.isArray(j.entries)) { server = j.entries; recount(); return; }
          const wait = [5_000, 20_000, 60_000][attempt];
          if (wait != null) retryTimers.push(setTimeout(() => readServer(attempt + 1), wait));
        })
        .catch(() => { /* badge keeps the browser count, title says so */ });
    };
    const cancelIdle = whenIdle(() => readServer(0));
    const onVisible = () => { if (document.visibilityState === 'visible') readServer(3); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('storage', onStorage);
    window.addEventListener('conviction-beats:updated', refresh);
    return () => {
      alive = false;
      cancelIdle();
      retryTimers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('conviction-beats:updated', refresh);
    };
  }, []);

  // zzz397 — Book Watch sync. Keep the server-side "book" (holdings + bench +
  // watchlist + decision snapshots) current from anywhere in the dashboard so
  // the book-watch cron can alert on names you actually own even with no tab
  // open. Debounced, fire-and-forget. Fires on mount, on navigation, and on
  // every relevant cross-tab update event.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    scheduleBookSync(1500);
    const onChange = () => scheduleBookSync();
    const onStorage = (event: StorageEvent) => { if (affectsBookSync(event.key)) onChange(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('conviction-beats:updated', onChange);
    window.addEventListener('mc:decisions:updated', onChange);
    window.addEventListener('mc:watchlist:updated', onChange);
    window.addEventListener('mc:book-flags:updated', onChange);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('conviction-beats:updated', onChange);
      window.removeEventListener('mc:decisions:updated', onChange);
      window.removeEventListener('mc:watchlist:updated', onChange);
      window.removeEventListener('mc:book-flags:updated', onChange);
    };
  }, [pathname]);

  // ── Auth check: mark as checked (public data loads regardless) ──────────
  useEffect(() => {
    setAuthChecked(true);
  }, []);

  useEffect(() => { setSidebarOpen(false); }, [pathname]);
  // zzz883: decisions, theses, ledgers, saved valuations, book and notes are copied to Postgres and restored on a new browser
  useEffect(() => startVaultSync(), []);
  // zzz1455: Conviction Beats (both markets) in this browser follows the server list by itself, on every page
  useEffect(() => startBenchSync(), []);
  useEffect(() => startTechRefresh(), []);

  // zzz1438: pages with their own ?ticker= (Charts, Stock Sheet, Options Ideas …) show the company themselves; the quick card opens
  // from the address only on Home. Before, it covered every chart opened by a link.
  useEffect(() => {
    const tk = pathname === '/' ? searchParams?.get('ticker') : null;
    setDrawerTicker(tk ? { symbol: tk, exchange: searchParams?.get('market') ?? undefined } : null);
  }, [pathname, searchParams]);

  // Open the quote drawer for callers that dispatch a ticker event.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      setDrawerTicker({ symbol: detail.symbol, exchange: detail.exchange });
    };
    window.addEventListener('openTicker', handler);
    return () => window.removeEventListener('openTicker', handler);
  }, []);

  // PATCH 0455 CLEANUP-4 — One-shot scrub of legacy localStorage versions
  // on app mount. Replaces scattered per-page scrub blocks.
  useEffect(() => {
    import('@/lib/kv-keys').then(m => {
      try { m.scrubLegacyLS(); } catch {}
    }).catch(() => {});
  }, []);

  // PATCH 0455 TIER1-C — Cross-page right-click ticker drawer.
  // zzz1485 — pull to refresh / back after half an hour: the page is mounted again, so it reads its figures again
  const [renewed, setRenewed] = useState(0);
  useEffect(() => { const on = () => setRenewed((n) => n + 1); window.addEventListener(RENEW_EVENT, on); return () => window.removeEventListener(RENEW_EVENT, on); }, []);
  // Any element with data-ticker="SYMBOL" attribute (or a nested descendant)
  // captures right-click and opens the existing TickerDrawer. Saves the
  // user a full page navigation when they want quick context on a ticker
  // they see ANYWHERE in the dashboard (table cells, chips, watchlist
  // rows, news cards). Standard institutional UX.
  useEffect(() => {
    // zzz1482 — also every link to a company, and a long press on a phone (iPhones send no contextmenu event)
    const companyAt = (target: EventTarget | null): { symbol: string; exchange?: string } | null => {
      const node = target instanceof Element ? target : null; if (!node || node.closest('[role="dialog"], canvas, input, textarea, [contenteditable]')) return null;
      const el = node.closest('[data-ticker]'), sym = el?.getAttribute('data-ticker')?.trim().toUpperCase();
      if (sym) return { symbol: sym, exchange: el!.getAttribute('data-exchange') || ({ US: 'NASDAQ', IN: 'NSE' } as Record<string, string>)[el!.getAttribute('data-market') || ''] };
      const a = node.closest('a[href]') as HTMLAnchorElement | null; if (!a || a.origin !== window.location.origin) return null;
      const t = tickerFromHref(a.href), q = new URL(a.href).searchParams, m = q.get('market')?.toUpperCase();
      return t ? { symbol: t, exchange: q.get('exchange')?.toUpperCase() || (m === 'US' || m === 'USA' ? 'NASDAQ' : m === 'IN' || m === 'INDIA' ? 'NSE' : undefined) } : null;
    };
    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || e.shiftKey || e.ctrlKey || e.metaKey) return;   // a menu of the page itself, or the browser's own
      const c = companyAt(e.target); if (!c) return;
      e.preventDefault(); setDrawerTicker(c);
    };
    let press: ReturnType<typeof setTimeout> | undefined, from = { x: 0, y: 0 }, opened = 0;
    const stop = () => clearTimeout(press);
    const onDown = (e: PointerEvent) => {
      stop(); if (e.pointerType !== 'touch' || !e.isPrimary) return;
      const c = companyAt(e.target); if (!c) return;
      from = { x: e.clientX, y: e.clientY };
      press = setTimeout(() => { opened = Date.now(); setDrawerTicker(c); }, 550);
    };
    const onMove = (e: PointerEvent) => { if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) stop(); };
    const onClick = (e: MouseEvent) => { if (Date.now() - opened < 900) { e.preventDefault(); e.stopPropagation(); opened = 0; } };   // the finger lifted after the card opened
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerdown', onDown, { passive: true }); document.addEventListener('pointermove', onMove, { passive: true });
    for (const n of ['pointerup', 'pointercancel', 'scroll'] as const) document.addEventListener(n, stop, { passive: true, capture: true });
    document.addEventListener('click', onClick, true);
    return () => {
      stop(); document.removeEventListener('contextmenu', onContextMenu); document.removeEventListener('pointerdown', onDown); document.removeEventListener('pointermove', onMove);
      for (const n of ['pointerup', 'pointercancel', 'scroll'] as const) document.removeEventListener(n, stop, true);
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  // zzz855 — the live indices query that used to sit here fed the header ticker bar,
  // which was removed in zzz240. It still polled /market/indices every 3 minutes,
  // on every window focus and on every mount, and wrote localStorage, while
  // nothing rendered it. Removed; no visible change.

  // Fetch user profile
  // PATCH 0874 — SSR-safe token check. Reading localStorage in render
  // body produced `false` during SSR and (potentially) `true` on client,
  // toggling React Query's `enabled` flag between renders → hydration
  // mismatch warnings on every load. Track via state + effect so server
  // and first client render agree (both `false`), then update post-mount.
  const [hasToken, setHasToken] = useState<boolean>(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setHasToken(!!localStorage.getItem('token'));
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === 'token') setHasToken(!!localStorage.getItem('token'));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const { data: userProfile } = useQuery<UserProfile>({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      const { data } = await api.get('/auth/me');
      return data;
    },
    staleTime: 5 * 60_000,
    retry: 0,
    enabled: hasToken,
  });

  // Don't render anything until auth is verified
  if (!authChecked) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: 'var(--mc-bg-0)' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: '40px', height: '40px', border: '3px solid var(--mc-bg-4)', borderTopColor: 'var(--mc-accent)', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px' }} />
          <p style={{ color: 'var(--mc-text-4)', fontSize: '13px' }}>Loading...</p>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      </div>
    );
  }

  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname === href || pathname?.startsWith(href + '/');

  async function handleSignOut() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Sign-out unavailable');
    } catch {
      toast.error('Could not sign out. Try again when the service is available.');
      return;
    }
    try { localStorage.removeItem('token'); } catch { /* ignore */ }
    await clearCopy().catch(() => undefined);   // zzz1428 — the offline copy of the book leaves with the login
    window.location.replace('/login');
  }

  const openSearch = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.currentTarget.focus({ preventScroll: true });
    window.dispatchEvent(new Event(OPEN_PORTAL_SEARCH));
  };

  return (
    <div className={pwa.shell}>
      <a className="mc-skip-link" href="#main-content">Skip to main content</a>

      {/* ── Desktop Sidebar ───────────────────────────────────────────── */}
      {/*
       * PATCH 0965 UX — Sidebar label truncation.
       * Root cause: the sidebar was 72px wide and rendered each label
       * word-by-word at 9px. Long words like "Bottleneck" / "Intelligence"
       * wrapped *visually* but the per-word block had no overflow handling,
       * producing the awful "BOTTLENE / INTELLIGE" clipping. The Link
       * already had a `title=` so a tooltip existed, but the visible text
       * was unreadable.
       * Fix: widen the rail from 72px → 96px (still compact) so most
       * common words fit, AND add `text-overflow: ellipsis` + `overflow:
       * hidden` to each word span so the rare extra-long word gets a
       * clean "Intellig…" with the existing title-attr tooltip showing
       * the full label on hover.
       */}
      {/* zzz1033 — owner: the left rail shows on the home page only; every other page uses the full width (home via the
          MARKET COCKPIT name / MC badge in the header, pages via search or the home page) */}
      {/* zzz1381 — the left rail redone (owner: "make this all best"): full readable labels on one line, the seven hubs as
          collapsible groups with their emoji, India / USA twins as two small flags on one row, a tab's extra pages under it,
          a page filter, favourites first, stars only on hover, and a slim icon-only mode. Same pages, same favourites store. */}
      <aside className={`desktop-sidebar mc-rail ${pwa.sidebar}${pathname === '/' ? '' : ' rail-hidden'}${railSlim ? ' mc-rail-slim' : ''}`} data-testid="desktop-rail" style={{
        width: railSlim ? '64px' : '248px', flexShrink: 0, backgroundColor: 'var(--mc-bg-1)', borderRight: '1px solid var(--mc-bg-4)',
        display: 'flex', flexDirection: 'column', position: 'relative', zIndex: 40, transition: 'width .15s',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 10px', borderBottom: '1px solid var(--mc-bg-4)' }}>
          <div style={{ width: 34, height: 34, flexShrink: 0, background: 'linear-gradient(135deg, var(--mc-accent), #06B6D4)', borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 800, color: 'white' }}>MC</div>
          {!railSlim && <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--mc-text-2)', letterSpacing: '.4px' }}>All pages</span>}
          <button type="button" onClick={() => setRailSlim(!railSlim)} title={railSlim ? 'Show page names' : 'Icons only'} aria-label={railSlim ? 'Expand the menu' : 'Collapse the menu'}
            style={{ marginLeft: 'auto', background: 'transparent', border: '1px solid var(--mc-bg-4)', borderRadius: 8, color: 'var(--mc-text-3)', cursor: 'pointer', fontSize: 13, padding: '2px 7px' }}>{railSlim ? '»' : '«'}</button>
        </div>
        {railSlim ? (
          <nav style={{ flex: 1, padding: '8px 0', overflowY: 'auto', display: 'grid', gap: 4, alignContent: 'start', justifyItems: 'center' }}>
            {HUBS.map((h) => {
              const on = h.tabs.some((t) => isActive(t.href) || (t.us ? isActive(t.us) : false));
              return (
                <NavLink key={h.id} href={h.home} prefetch={navPrefetch(h.home, null)} title={`${h.label} — ${h.blurb}`}
                  style={{ width: 44, height: 44, borderRadius: 12, display: 'grid', placeItems: 'center', fontSize: 21, textDecoration: 'none', background: on ? 'rgba(15,122,191,0.22)' : 'transparent', border: on ? '1px solid var(--mc-accent)' : '1px solid transparent' }}>
                  {h.icon}
                </NavLink>
              );
            })}
          </nav>
        ) : (
          <nav style={{ flex: 1, padding: '8px 8px 16px', overflowY: 'auto' }}>
            <input value={railQ} onChange={(e) => setRailQ(e.target.value)} placeholder="Find a page…" aria-label="Find a page"
              style={{ width: '100%', boxSizing: 'border-box', margin: '2px 0 8px', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--mc-bg-4)', background: 'var(--mc-bg-2)', color: 'var(--mc-text-1)', fontSize: 13.5 }} />
            {/* zzz1445 — the 13 main tabs first; every other page stays in its hub below */}
            {!railQ && (
              <div style={{ marginBottom: 8 }} data-testid="rail-main-tabs">
                {MAIN_TABS.map((g) => (
                  <div key={g.group}>
                    <div className="mc-rail-head" style={{ cursor: 'default', opacity: 0.75 }}><span>{g.group}</span></div>
                    {g.tabs.map((t) => (
                      <div key={t.href} className="mc-rail-row">
                        <NavLink href={t.href} prefetch={navPrefetch(t.href, null)} title={t.what} className={`mc-rail-link${isActive(t.href) ? ' on' : ''}`}>{t.label}</NavLink>
                        {t.us && <NavLink href={t.us} prefetch={navPrefetch(t.us, null)} title={`${t.label} — USA`} className={`mc-rail-mk${isActive(t.us) ? ' on' : ''}`}>US</NavLink>}
                      </div>
                    ))}
                  </div>
                ))}
                <div className="mc-rail-head" style={{ cursor: 'default', borderTop: '1px solid var(--mc-bg-4)', marginTop: 6 }}><span>All pages</span></div>
              </div>
            )}
            {favGroup && !railQ && (
              <div style={{ marginBottom: 8 }}>
                <div className="mc-rail-head" style={{ cursor: 'default' }}><span>⭐</span><span>Favourites</span></div>
                {favGroup.items.map((item, fi) => (
                  <div key={`fav-${item.href}`} className="mc-rail-row">
                    <NavLink href={item.href} prefetch={navPrefetch(item.href, fi)} title={item.label} className={`mc-rail-link${isActive(item.href) ? ' on' : ''}`}>{item.label.replace(/^· /, '')}</NavLink>
                    <button type="button" className="mc-rail-star starred" title={`Remove ${item.label} from favourites`} onClick={() => setFavs(toggleFavourite(item.href))}>★</button>
                  </div>
                ))}
              </div>
            )}
            {[...HUBS.map((h) => ({ id: h.id, label: h.label, icon: h.icon, tabs: h.tabs.filter((t) => !t.ext) })), { id: 'system', label: 'System', icon: '🩺', tabs: SYSTEM_PAGES.map((x) => ({ href: x.href, label: x.label } as { href: string; label: string; us?: string; more?: Array<{ href: string; label: string }> })) }].map((g) => {
              const q = railQ.trim().toLowerCase();
              const tabs = g.tabs.filter((t) => !q || t.label.toLowerCase().includes(q) || (t.more || []).some((m) => m.label.toLowerCase().includes(q)));
              if (!tabs.length) return null;
              const here = g.tabs.some((t) => isActive(t.href) || (t.us ? isActive(t.us) : false));
              const open = !!q || (railOpen[g.id] ?? (here || g.id === 'today'));
              return (
                <div key={g.id} style={{ marginBottom: 4 }}>
                  <button type="button" className={`mc-rail-head${here ? ' here' : ''}`} aria-expanded={open} onClick={() => setRailOpen({ ...railOpen, [g.id]: !open })}>
                    <span>{g.icon}</span><span>{g.label}</span><span style={{ marginLeft: 'auto', fontSize: 11, opacity: 0.7 }}>{open ? '▾' : '▸'}</span>
                  </button>
                  {open && tabs.map((t) => {
                    const starred = favs.includes(t.href);
                    return (
                      <div key={t.href}>
                        <div className="mc-rail-row">
                          <NavLink href={t.href} prefetch={navPrefetch(t.href, null)} title={t.label} className={`mc-rail-link${isActive(t.href) ? ' on' : ''}`}>{t.label}</NavLink>
                          {t.us && (
                            <span style={{ display: 'inline-flex', gap: 3, marginRight: 2 }}>
                              <NavLink href={t.href} prefetch={navPrefetch(t.href, null)} title={`${t.label} — India`} className={`mc-rail-mk${isActive(t.href) ? ' on' : ''}`}>IN</NavLink>
                              <NavLink href={t.us} prefetch={navPrefetch(t.us, null)} title={`${t.label} — USA`} className={`mc-rail-mk${isActive(t.us) ? ' on' : ''}`}>US</NavLink>
                            </span>
                          )}
                          <button type="button" className={`mc-rail-star${starred ? ' starred' : ''}`} aria-pressed={starred}
                            title={starred ? `Remove ${t.label} from favourites` : `Add ${t.label} to favourites`} onClick={() => setFavs(toggleFavourite(t.href))}>{starred ? '★' : '☆'}</button>
                        </div>
                        {(t.more || []).filter((m) => m.href.startsWith('/') && (!q || m.label.toLowerCase().includes(q) || t.label.toLowerCase().includes(q))).map((m) => (
                          <NavLink key={m.href} href={m.href} prefetch={navPrefetch(m.href, null)} title={m.label} className={`mc-rail-sub${isActive(m.href) ? ' on' : ''}`}>{m.label}</NavLink>
                        ))}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        )}
      </aside>

      {/* ── Main ─────────────────────────────────────────────────────── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>

        {/* Top Bar */}
        <header className={pwa.header} style={{ backgroundColor: 'var(--mc-bg-1)', borderBottom: '1px solid var(--mc-bg-4)', flexShrink: 0, ...(pathname === '/command-center' ? { display: 'none' } : {}) }}>

          {/* zzz240 — Markets ticker bar (NIFTY 50 / BANK NIFTY / SENSEX /
              USD-INR) removed per user request. Full-width index widgets on
              Market Snapshot cover the same ground with more detail. */}

          {/* Header row — compact on mobile */}
          <div className={pwa.headerRow}>
            <div className={pwa.brand}>
              {/* zzz796 — on phones the long name collapses to the MC badge so the chips fit. */}
              <NavLink href="/" className={pwa.brandBadge} aria-label="Market Cockpit home">MC</NavLink>
              <NavLink href="/" prefetch={false} title="Home — all pages" className={pwa.brandText} style={{ fontSize: '15px', fontWeight: '700', textDecoration: 'none', background: 'linear-gradient(90deg, var(--mc-accent), #06B6D4)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                MARKET COCKPIT
              </NavLink>
              <span className="desktop-header-subtitle" style={{ fontSize: '11px', color: 'var(--mc-text-4)' }}>Bloomberg-lite · India + US</span>
            </div>

            {/* Market hours + Theme + PDF + Search + User */}
            <div className={pwa.chips}>
              <div className="desktop-market-hours">
                <MarketHours />
              </div>
              {/* zzz524 — regime pills (🇮🇳/🇺🇸) beside market hours; every
                  tab inherits one shared read of the market state. */}
              <RegimeBanner />

              {/* PATCH 0283 — Global Conviction Beats count chip. Always
                  visible across every dashboard route so the bench size is
                  never more than one glance away. */}
              {convictionCount > 0 && (
                <NavLink
                  href="/earnings-opportunities"
                  prefetch={false}
                  title={`${benchSinceHeader ? `India counts only results filed from ${benchSinceHeader} (the start date set on Conviction Beats — press "Show all" there to see every name). ` : ''}CB ${convictionCount + (usBenchCount || 0)} = India ${convictionCount} + US ${usBenchCount ?? '…'}: names meeting your Conviction Beats criteria in each market, added together (the Portfolio Catalysts pages show the India split as held + bench). Conviction Beats bench — India ${convictionTitle || `${convictionCount} tickers`}${usBenchCount != null ? `; US ${usBenchCount} on the server list` : '; US list not read yet'}. Open Earnings Opportunities to view the India bench.`}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 5,
                    padding: '5px 10px', borderRadius: 8,
                    border: '1px solid rgba(245,158,11,0.4)',
                    backgroundColor: 'rgba(245,158,11,0.10)',
                    color: 'var(--mc-warn)', fontSize: 11, fontWeight: 800,
                    letterSpacing: '0.4px', textDecoration: 'none',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                  className={pwa.benchCount}
                  aria-label={`Conviction Beats: India ${convictionCount}, US ${usBenchCount ?? 'loading'}`}
                >
                  <span>🏆 CB {convictionCount + (usBenchCount || 0)}</span>
                  <b className={pwa.phoneCount}>CB {convictionCount + (usBenchCount || 0)}</b>
                  <span style={{ fontWeight: 600, opacity: 0.85 }}> · India {convictionCount}{benchSinceHeader ? ` (from ${benchSinceHeader.slice(5)})` : ''}{usBenchCount != null ? ` · US ${usBenchCount}` : ' · US …'}</span></NavLink>
              )}

              {/* PATCH 0074: theme cycler + PDF export — visible on every tab */}
              {/* ThemeSwitcher removed — light/pro themes were never wired to page styles */}
              {/* zzz825: ☀/🌙 — light (white, ink-friendly) screens via the --mc-* variable set */}
              <ScreenThemeToggle />
              <PdfExportButton />

              <button
                type="button"
                aria-label="Search Market Cockpit"
                aria-haspopup="dialog"
                className={pwa.desktopOnly}
                onClick={openSearch}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'none',
                  border: '1px solid var(--mc-bg-4)',
                  borderRadius: '10px',
                  padding: '6px 10px',
                  cursor: 'pointer',
                  color: 'var(--mc-text-4)',
                  minHeight: '36px',
                  minWidth: '36px',
                  justifyContent: 'center',
                }}
                title="Search pages and stocks (Ctrl+K / Cmd+K)"
              >
                <Search className="w-4 h-4" />
              </button>

              {/* User menu — hidden on mobile, accessible via bottom nav */}
              <div className="desktop-user-menu" style={{ position: 'relative' }}>
                <button aria-expanded={userMenu} aria-label="Account menu" onClick={() => setUserMenu(v => !v)}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'none', border: '1px solid var(--mc-bg-4)', borderRadius: '10px', padding: '6px 12px', cursor: 'pointer', color: 'var(--mc-text-2)' }}>
                  <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'linear-gradient(135deg, var(--mc-accent), #06B6D4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: '700', color: 'white' }}>
                    {(userProfile?.display_name || 'O').charAt(0).toUpperCase()}
                  </div>
                  <span style={{ fontSize: '13px' }}>{userProfile?.display_name || 'Owner'}</span>
                  <ChevronDown className="w-3 h-3" style={{ color: 'var(--mc-text-4)' }} />
                </button>

                {userMenu && (
                  <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', width: '180px', backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-bg-4)', borderRadius: '12px', boxShadow: '0 20px 40px rgba(0,0,0,0.5)', zIndex: 100, overflow: 'hidden' }}>
                    <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--mc-bg-4)' }}>
                      <p style={{ fontSize: '13px', fontWeight: '600', color: 'var(--mc-text-0)', margin: 0 }}>{userProfile?.display_name || 'Owner'}</p>
                      <p style={{ fontSize: '11px', color: 'var(--mc-text-4)', margin: 0 }}>Market Cockpit</p>
                    </div>
                    <div style={{ padding: '6px 0' }}>
                      <a href="/settings#customers" onClick={() => setUserMenu(false)} style={{ display: 'block', padding: '12px 16px', fontSize: '13px', color: 'var(--mc-cyan)' }}>Customers</a>
                      <NavLink href="/settings" prefetch={false} onClick={() => setUserMenu(false)} style={{ display: 'block', padding: '12px 16px', fontSize: '13px', color: 'var(--mc-text-2)' }}>Settings</NavLink>
                      <button onClick={handleSignOut} style={{ width: '100%', textAlign: 'left', padding: '8px 16px', fontSize: '13px', color: 'var(--mc-bearish)', background: 'none', border: 'none', cursor: 'pointer', borderTop: '1px solid var(--mc-bg-4)' }}>
                        🚪 Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            {/* zzz1054 / zzz1064 — price alerts bell: OUTSIDE the chip row so it is never scrolled away on a narrow phone */}
            <AlertBell />
          </div>
        </header>

        {/* Page content — add bottom padding on mobile for bottom nav */}
        {/* zzz1294 — the seven hubs and the current hub's sub-tabs (every page keeps its own address) */}
        {/* zzz1324 — the Command Center is a full-screen workspace: no header, no hub tabs (it has its own way back) */}
        {pathname !== '/command-center' && <HubTabs pathname={pathname || '/'} search={searchParams?.toString() || ''} />}
        <OfflineBar />
        <VaultSyncNotice />
        <main id="main-content" tabIndex={-1} className={`mobile-main-content ${pwa.main}`} style={{ flex: 1, overflowY: 'auto', backgroundColor: 'var(--mc-bg-0)' }}>
          {pathname === '/stock-sheet' && <CompanyBar search={searchParams?.toString() || ''} />}
          <Fragment key={renewed}>{children}</Fragment>
        </main>
      </div>

      {/* ── Phone navigation (zzz796) ─────────────────────────────────
          Bottom tab bar (Home · Favourites · Search · Menu) at ≤768px. The
          old bar looped over all ~40 pages and could not fit a phone. */}
      <MobileNav
        benchSummary={`Conviction Beats · India ${convictionCount} · US ${usBenchCount ?? '…'}`}
        groups={NAV_GROUPS}
        favs={favs}
        pathname={pathname}
        isActive={isActive}
        onToggleFav={(href) => setFavs(toggleFavourite(href))}
        onSearch={openSearch}
        onSignOut={handleSignOut}
      />
      {pathname !== '/settings' && <InstallBanner />}
      <DesktopShortcuts />
      <PageFlow />
      <QuickNote pathname={pathname || '/'} search={searchParams?.toString() || ''} />
      <Glance />

      {/* Click-away for user menu */}
      {userMenu && (
        // PATCH 1035 — overlay zIndex was 90, sat ABOVE sidebar (z=40), so first sidebar
        // click was consumed by overlay (just closed menu). Drop to z=30 so overlay stays
        // BELOW sidebar — first click reaches the <NavLink> and navigates.
        <div onClick={() => setUserMenu(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 30, background: 'transparent' }} />
      )}

      {/* Ticker drilldown drawer */}
      {drawerTicker && (
        <TickerDrawer
          symbol={drawerTicker.symbol}
          exchange={drawerTicker.exchange}
          onClose={() => setDrawerTicker(null)}
        />
      )}

      {/* Global Search Modal */}
      <GlobalSearch />

      {/* zzz524 — Stock Passport: everything every engine knows about one
          symbol, openable from anywhere via openPassport(sym). */}
      <StockPassport />
    </div>
  );
}
