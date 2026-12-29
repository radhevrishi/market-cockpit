'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ModalDialog } from '@/components/ModalDialog';
import { parseListSymbol } from '@/lib/instrument-id';
import {
  COMMON_STOCKS, OPEN_PORTAL_SEARCH, matchPortalPages, matchPortalStocks, stockSheetHref,
  type CommandItem, type StockSearchHit,
} from '@/lib/portal-search';
import { loadUsStocks, searchIndianStocks } from '@/lib/stock-directory';
import { searchAnswers, type HomeState } from '@/lib/home-state';   // zzz1428
import { readCopy } from '@/lib/home-copy';
import { useTheme } from '@/contexts/ThemeContext';
import { parseCommand } from '@/lib/quick-commands';   // zzz1482: “alert HAL 4500”, “watch HAL BEL”, “note HAL …”
import { commandRows, readRecent, remember, undoLast, undoText, type QuickRow, type Recent, type RunResult } from '@/lib/quick-run';
import { recentCompanies, type Co } from '@/lib/page-flow';
import styles from './GlobalSearch.module.css';

export interface CommandPaletteProps {
  extraItems?: CommandItem[];
}

type Result = { key: string; label: string; detail?: string; href?: string; action?: () => void; row?: QuickRow; recent?: Recent };
type Directory = { entries: StockSearchHit[]; failed?: boolean };

function readScoredStocks(): { all: StockSearchHit[]; top: StockSearchHit[] } {
  const all: StockSearchHit[] = [];
  const top: StockSearchHit[] = [];
  try {
    const rows: unknown = JSON.parse(localStorage.getItem('mb_excel_scored_v2') || '[]');
    if (!Array.isArray(rows)) return { all, top };
    for (const row of rows) {
      if (typeof row?.symbol !== 'string' || !row.symbol.trim()) continue;
      const stock: StockSearchHit = {
        ticker: row.symbol.trim().toUpperCase(),
        name: [row.company || row.symbol, row.grade, row.score].filter(Boolean).join(' · '),
        exchange: 'NSE',
        market: 'india',
      };
      all.push(stock);
      if (['A+', 'A', 'B+'].includes(row.grade) && top.length < 6) top.push(stock);
    }
  } catch {
    // The local ranking is optional.
  }
  return { all, top };
}

function SearchDialog({ extraItems, onDismiss }: CommandPaletteProps & { onDismiss: () => void }) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const id = useId();
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string>();
  const [scored, setScored] = useState<{ all: StockSearchHit[]; top: StockSearchHit[] }>({ all: [], top: [] });
  const [india, setIndia] = useState<(Directory & { term: string }) | null>(null);
  const [us, setUs] = useState<Directory | null>(null);
  const term = query.trim();
  const command = useMemo(() => parseCommand(term), [term]);
  const [rows, setRows] = useState<{ term: string; rows: QuickRow[] } | null>(null);
  const [said, setSaid] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [looked, setLooked] = useState<Co[]>([]);
  const enterWaits = useRef(false);   // Enter pressed before the command was looked up: carried out when it is clear what is meant
  const wanted = parseListSymbol(term);
  const indiaTerm = wanted.m !== 'US' && wanted.t.length >= 2 ? wanted.t : '';
  const indiaExchange = wanted.m === 'IN' ? wanted.x : undefined;
  const indiaKey = `${indiaExchange ?? ''}:${indiaTerm}`;
  const searchUs = wanted.m !== 'IN' && wanted.t.length >= 2;

  useEffect(() => { setScored(readScoredStocks()); setRecent(readRecent()); setLooked(recentCompanies().slice(0, 6)); }, []);
  const themeRef = useRef(setTheme); themeRef.current = setTheme;
  useEffect(() => {
    enterWaits.current = false; if (!command) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void commandRows(command, controller.signal, (t) => themeRef.current(t))
        .catch((): QuickRow[] => [{ key: 'failed', label: 'This did not work just now', detail: 'Try again in a moment' }])
        .then((r) => { if (!controller.signal.aborted) setRows({ term, rows: r }); });
    }, 'tickers' in command ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [command, term]);
  const [home, setHome] = useState<HomeState | null>(null);
  useEffect(() => { let on = true; void readCopy(true).then((a) => { if (on) setHome(a[0] ?? null); }).catch(() => undefined); return () => { on = false; }; }, []);

  useEffect(() => {
    if (!indiaTerm) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]);
      void searchIndianStocks(indiaTerm, signal, indiaExchange).then(entries => {
        if (!controller.signal.aborted) setIndia({ term: indiaKey, entries });
      }).catch(() => {
        if (!controller.signal.aborted) setIndia({ term: indiaKey, entries: [], failed: true });
      });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [indiaTerm, indiaKey, indiaExchange]);

  useEffect(() => {
    if (!searchUs) return;
    let active = true;
    void loadUsStocks().then(entries => {
      if (active) setUs({ entries });
    }).catch(() => {
      if (active) setUs({ entries: [], failed: true });
    });
    return () => { active = false; };
  }, [searchUs]);

  const indiaMatches = india?.term === indiaKey ? india : null;
  const pages = matchPortalPages(term, extraItems).map((page, i): Result => ({
    key: `page:${page.url ?? i}`, label: page.label, detail: page.hint ?? 'Page', href: page.url, action: page.onSelect,
  }));
  const stocks = matchPortalStocks(term, term
    ? [...scored.all, ...COMMON_STOCKS, ...(indiaMatches?.entries ?? []), ...(us?.entries ?? [])]
    : scored.top.length ? scored.top : COMMON_STOCKS.slice(0, 3).concat(COMMON_STOCKS.filter(stock => stock.market === 'us').slice(0, 3)));
  const stockResults = stocks.map((stock): Result => {
    const href = stockSheetHref(stock);
    return { key: `stock:${href}`, label: stock.ticker, detail: `${stock.name} · ${stock.exchange}`, href };
  });
  const exactTicker = !!term && stocks[0]?.ticker === wanted.t;
  const answers = searchAnswers(home, term).map((a): Result => ({ key: `answer:${a.key}`, label: a.label, detail: a.detail, href: a.href }));   // “riskiest”, “next results”, “needs me”
  const found = answers.length ? [...answers, ...pages, ...stockResults] : exactTicker ? [...stockResults, ...pages] : [...pages, ...stockResults];
  const ready = command && rows?.term === term ? rows.rows : null;
  const commands = (ready ?? []).map((row): Result => ({ key: `cmd:${row.key}`, label: row.label, detail: row.detail, href: row.href, row }));
  const useful = commands.some((c) => c.row!.run || c.href || c.row!.fill) || command?.kind === 'hint' || command?.kind === 'undo';
  // “chart patterns” and “company lab” are pages, also when LAB is a company
  const isPage = pages.some((p) => p.label.toLowerCase().replace(/^[^a-z0-9]+/, '').startsWith(term.toLowerCase()));
  const past = term ? [] : [   // zzz1485: the companies looked at last come first
    ...looked.map((c): Result => ({ key: `looked:${c.m}:${c.t}`, label: c.t, detail: `Looked at before${c.m ? ` · ${c.m === 'US' ? 'USA' : 'India'}` : ''}`, href: `/stock-sheet?ticker=${encodeURIComponent(c.t)}${c.m ? `&market=${c.m}` : ''}` })),
    ...recent.map((r): Result => ({ key: `recent:${r.label}`, label: r.label, detail: `Used before · ${r.detail}`, href: r.href, recent: r })),
  ];
  const results = !command ? [...past, ...found] : useful && !isPage && !answers.length ? [...commands, ...found] : [...found, ...commands];
  const selectedIndex = Math.max(0, results.findIndex(item => item.key === selectedKey));
  const loading = Boolean((indiaTerm && !indiaMatches) || (searchUs && !us));
  const unavailable = Boolean(indiaMatches?.failed || (searchUs && us?.failed));

  async function carryOut(row: QuickRow) {
    if (busy) return;
    setBusy(true);
    const typed = term, answer = await row.run!().catch((): RunResult => ({ ok: false, text: 'This did not work just now.' }));
    setBusy(false); setSaid(answer);
    if (!answer.ok) return;
    if (command?.kind !== 'undo') { remember({ label: typed, detail: 'command', fill: typed }); setRecent(readRecent()); }
    if (row.href) { onDismiss(); router.push(row.href); return; }
    setQuery(''); setSelectedKey(undefined);
  }

  function choose(result: Result) {
    const fill = result.row?.fill ?? result.recent?.fill;
    if (fill) { setQuery(fill); setSelectedKey(undefined); setSaid(null); return; }
    if (result.row?.run) { void carryOut(result.row); return; }
    if (result.row && !result.href) return;
    if (result.key.startsWith('stock:')) remember({ label: result.label, detail: result.detail ?? '', href: result.href });
    onDismiss();
    if (result.action) result.action();
    else if (result.href) router.push(result.href);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || (!results.length && !command)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (command && !ready && !isPage && !answers.length && !selectedKey) { enterWaits.current = true; return; }
      choose(results[selectedIndex]);
    } else if (results.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const next = (selectedIndex + direction + results.length) % results.length;
      setSelectedKey(results[next].key);
      document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' });
    }
  }

  useEffect(() => {
    if (!enterWaits.current || !ready) return;
    enterWaits.current = false;
    const can = commands.filter((c) => c.row!.run || c.href);
    if (useful && can.length === 1) choose(can[0]);   // two companies with one name: he picks
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return (
    <ModalDialog className={styles.palette} aria-label="Search Market Cockpit" onDismiss={onDismiss}>
      <div className={styles.bar}>
        <Search size={20} aria-hidden />
        <input
          data-dialog-focus
          type="text"
          role="combobox"
          aria-label="Search pages and stocks"
          aria-expanded={results.length > 0}
          aria-controls={`${id}-results`}
          aria-activedescendant={results.length ? `${id}-option-${selectedIndex}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          value={query}
          placeholder="Search, or type: alert HAL 4500"
          onChange={event => {
            setQuery(event.target.value);
            setSelectedKey(undefined); setSaid(null);
          }}
          onKeyDown={onKeyDown}
        />
        <button type="button" className={styles.close} aria-label="Close search" onClick={onDismiss}><X size={20} aria-hidden /></button>
      </div>
      {said ? <div className={styles.said} data-ok={said.ok} role="status">{said.ok ? '✓' : '⚠'} {said.text}
        {said.ok && undoText() ? <button type="button" onClick={() => void undoLast().then(setSaid)}>Undo</button> : null}</div> : null}
      <ul className={styles.results} id={`${id}-results`} role="listbox" aria-label="Search results" hidden={!results.length}>
        {results.map((result, index) => (
          <li
            key={result.key}
            id={`${id}-option-${index}`}
            role="option"
            aria-selected={index === selectedIndex}
            onMouseDown={event => event.preventDefault()}
            onClick={() => choose(result)}
          >
            <span className={styles.label}>{result.label}</span>
            <span className={styles.detail}>{result.detail}</span>
            <ArrowUpRight size={16} aria-hidden />
          </li>
        ))}
      </ul>
      <div className={styles.status} role="status" hidden={!!term && !busy && !(command && !ready) && !loading && !unavailable && results.length > 0}>
        {busy ? 'Working…' : command && !ready ? 'Looking it up…'
          : !term ? <>It also does jobs: alert, watch, note, size, price, my, why. <button type="button" onClick={() => setQuery('help')}>Show all commands</button></>
          : loading ? 'Searching stock directories…'
          : unavailable ? 'Some stock directories are unavailable. Try again shortly.'
          : `No pages or stocks match “${term}”.`}
      </div>
    </ModalDialog>
  );
}

export default function GlobalSearch({ extraItems }: CommandPaletteProps = {}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = () => setOpen(true);
    function onKey(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !event.isComposing) {
        event.preventDefault();
        show();
      }
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_PORTAL_SEARCH, show);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_PORTAL_SEARCH, show);
    };
  }, []);

  return open ? <SearchDialog extraItems={extraItems} onDismiss={() => setOpen(false)} /> : null;
}
