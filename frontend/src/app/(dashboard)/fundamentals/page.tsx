'use client';

// ============================================================================
// FUNDAMENTALS ANALYZER (PATCH 1120)
// In-app, upload-driven analytics for Screener.in bulk exports.
// Drop any CSV (20 / 30 / 80 stocks — any size). Analytics key off the column
// fields, not the row count. No external chart deps (inline SVG + CSS bars).
// ============================================================================

import { useMaStreaks } from '@/lib/use-ma-streak';   // zzz1231
import { daysBelowText, low3Text } from '@/lib/ma-streak';   // zzz1231
import {pollWhenVisible} from '@/lib/client-fetch';
import {sharedFetchJson} from '@/lib/tab-shared-fetch';
import { useState, useMemo, useCallback, useEffect,useRef } from 'react';
// PATCH 1101qqq — auto-sync loader feeds CSVs (committed by daily GitHub
// Action) into the existing handleText() pipeline, so the user's Portfolio
// and Watchlist analyzers stay populated without manual upload.
import {
  SYNC_ROUTING, fetchCsvText, getSyncStatus, getDisplayName,
  fetchTradingviewCsvText, getTradingviewSyncStatus,
  shouldAutoLoad, markAutoLoaded, resetAutoLoadFlag, type SyncStatus,
} from '@/lib/screener-data-loader';
import { getConvictionTickers } from '@/lib/conviction-beats';
import PortfolioQualityHeader from '@/components/PortfolioQualityHeader'; // zzz514
// zzz799 — the Portfolio Fundamentals list = this country's Portfolio Book + Conviction Beats (server lists).
import { buildUniverseRows, ORIGIN_CHIP, type FundUniverse, type FundSourceFilter } from '@/lib/fundamentals/universe';
import { loadFundUniverse, loadFundPool } from '@/lib/fundamentals/load-universe';
// zzz904 — basis tags: every figure says which period it comes from (REPORTED / TTM / FY<yy> / EST / GUIDED / DERIVED / PRICE).
import { inferBasis, basisForCandidates, combineBases, describeBasisMix, makeBasis, type MetricBasis } from '@/lib/metric-basis';

// PATCH 1101rrr — IndexedDB fallback for when localStorage hits its 5MB
// quota. Same key namespace so loads/saves transparently move between the
// two layers. We mark the localStorage with a `:idb` sentinel so the loader
// effect knows to look in IDB next time.
const FUND_IDB_NAME = 'mc-fund';
const FUND_IDB_STORE = 'kv';
function openFundDB(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(FUND_IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(FUND_IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function fundIdbPut(key: string, value: string): Promise<void> {
  const db = await openFundDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(FUND_IDB_STORE, 'readwrite');
    tx.objectStore(FUND_IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function fundIdbGet(key: string): Promise<string | null> {
  const db = await openFundDB();
  return new Promise<string | null>((resolve, reject) => {
    const tx = db.transaction(FUND_IDB_STORE, 'readonly');
    const req = tx.objectStore(FUND_IDB_STORE).get(key);
    req.onsuccess = () => resolve((req.result as string) ?? null);
    req.onerror = () => reject(req.error);
  });
}

// Identity for de-dup: NSE code, else BSE code, else Name (uppercased).
// PATCH 1101tt — rowKey now also recognises TradingView USA columns (Symbol / Ticker / Description)
// so USA CSV uploads don't all collapse to the same empty-string key.
const rowKey = (d: Record<string, string>) => ((d['NSE Code'] || d['BSE Code'] || d['Symbol'] || d['Ticker'] || d['Name'] || d['Description'] || d['Company name'] || d['Company'] || '').trim().toUpperCase());

type Row = Record<string, string>;

// ---- CSV parse (quote-aware) ----
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let i = 0, field = '', row: string[] = [], inQ = false;
  while (i < text.length) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } inQ = false; i++; continue; }
      field += c; i++; continue;
    } else {
      if (c === '"') { inQ = true; i++; continue; }
      if (c === ',') { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += c; i++; continue;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}
function toObjects(rows: string[][]): Row[] {
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  const out: Row[] = [];
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].length === 1 && rows[r][0].trim() === '') continue;
    const o: Row = {};
    head.forEach((h, idx) => (o[h] = rows[r][idx]));
    out.push(o);
  }
  return out;
}
function num(v: any): number {
  if (v === undefined || v === null) return NaN;
  const s = ('' + v).trim();
  if (s === '' || s === '-') return NaN;
  const n = parseFloat(s.replace(/,/g, ''));
  return isNaN(n) ? NaN : n;
}
type Stat = { mean: number; median: number; trimmed: number; n: number };
function stats(arr: number[]): Stat {
  const v = arr.filter((x) => !isNaN(x));
  if (!v.length) return { mean: NaN, median: NaN, trimmed: NaN, n: 0 };
  const s = [...v].sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  let trimmed = mean;
  if (s.length >= 12) {
    const lo = s[Math.floor(s.length * 0.05)], hi = s[Math.ceil(s.length * 0.95) - 1];
    const t = s.filter((x) => x >= lo && x <= hi);
    if (t.length) trimmed = t.reduce((a, b) => a + b, 0) / t.length;
  }
  return { mean, median, trimmed, n: v.length };
}
function fmt(n: number, d = 1): string {
  if (isNaN(n)) return '—';
  const p = Math.pow(10, d);
  return (Math.round(n * p) / p).toLocaleString('en-IN');
}

const COL = {
  bg: '#0a0e14', panel: '#111722', panel2: '#0e141d', line: '#1e2733', line2: '#283545',
  txt: '#e6edf3', muted: '#8896a8', dim: '#5b6677',
  green: '#3fb950', red: '#f85149', amber: '#d29922', blue: '#58a6ff', violet: '#a78bfa', cyan: '#39d0d8',
};

// zzz904 — small basis tag shown next to a figure or column header. Hover explains the basis in plain words.
const BASIS_COLOR: Record<MetricBasis['kind'], string> = {
  REPORTED: '#39d0d8', TTM: '#58a6ff', FY: '#a78bfa', ESTIMATE: '#d29922', GUIDED: '#d29922', DERIVED: '#8896a8', PRICE: '#5b6677', UNKNOWN: '#5b6677',
};
function BasisTag({ b }: { b?: MetricBasis | null }) {
  if (!b) return null;
  const c = BASIS_COLOR[b.kind];
  return (
    <span title={b.title} style={{ marginLeft: 4, fontSize: 8.5, fontWeight: 700, letterSpacing: 0.3, padding: '0 4px', borderRadius: 3, border: `1px solid ${c}66`, color: c, verticalAlign: 'middle', whiteSpace: 'nowrap', textTransform: 'none', fontVariantNumeric: 'normal' }}>{b.label}</span>
  );
}
// India (Screener.in export): basis of a column, with the latest completed FY named from today's date.
// Computed field '_OpLev' = Profit growth ÷ Sales growth (both FY).
function indiaBasis(col: string): MetricBasis {
  const asOf = new Date();
  if (col === '_OpLev') return combineBases([inferBasis('Profit growth', { market: 'INDIA', asOf }), inferBasis('Sales growth', { market: 'INDIA', asOf })], { market: 'INDIA', asOf });
  return inferBasis(col, { market: 'INDIA', asOf });
}
// India strength / warning chips → the column(s) each one reads.
const INDIA_FLAG_COLS: Record<string, string[]> = {
  'Profit shrinking': ['Profit growth'], 'Sales shrinking': ['Sales growth'], 'Qtr profit down YoY': ['YOY Quarterly profit growth'],
  'Profit decelerating vs 3Y': ['Profit growth', 'Profit growth 3Years'], 'Margin squeeze': ['OPM latest quarter', 'OPM last year'],
  'High debt D/E>1': ['Debt to equity'], 'Weak cash conversion': ['CFO to PAT'], 'Low ROCE<10': ['Return on capital employed'],
  'Expensive PEG>2': ['PEG Ratio'], 'Rich P/E>80': ['Price to Earning'], 'Promoter reducing': ['Change in promoter holding 3Years'],
  'High pledge': ['Pledged percentage'], 'Below 200-DMA': ['DMA 200'], 'Below 50-DMA': ['DMA 50'],
  'Profit compounding>20': ['Profit growth'], 'Sales growth>15': ['Sales growth'], 'Qtr profit growth>20': ['YOY Quarterly profit growth'],
  '3Y profit compounder': ['Profit growth 3Years'], 'Margin expanding': ['OPM latest quarter', 'OPM last year'], 'Low debt D/E<0.3': ['Debt to equity'],
  'Strong cash conversion': ['CFO to PAT'], 'High ROCE>20': ['Return on capital employed'], 'Attractive PEG<1': ['PEG Ratio'],
  'Promoter increasing': ['Change in promoter holding 3Years'], 'Zero pledge': ['Pledged percentage'], '1Y return>30%': ['Return over 1year'],
  'Above 200-DMA': ['DMA 200'], 'Above 50-DMA': ['DMA 50'],
};
const indiaFlagBasis = (flag: string): MetricBasis | null => {
  const cols = INDIA_FLAG_COLS[flag];
  return cols ? combineBases(cols.map(indiaBasis), { market: 'INDIA', asOf: new Date() }) : null;
};

// zzz904 — USA (TradingView export) column candidates, shared by the value reader and its basis tag.
const USA_COLS = {
  revAnn: ['Revenue growth %, Annual YoY', 'Revenue growth, Annual YoY'],
  revQtr: ['Revenue growth %, Quarterly YoY', 'Revenue growth, Quarterly YoY'],
  fcfMargin: ['Free cash flow margin %, Annual', 'FCF margin, Annual'],
  gpm: ['Gross margin %, Trailing 12 months', 'Gross margin %, TTM'],
  opm: ['Operating margin %, Trailing 12 months', 'Operating margin %, TTM'],
  perf1y: ['Performance %, 1 year', 'Performance, 1 Year %'],
  fwdPe: ['Forward non-GAAP price to earnings, Annual', 'Forward P/E', 'Fwd P/E'],
  pe: ['Price to earnings ratio', 'P/E'],
  roic: ['Return on invested capital %, Annual', 'ROIC'],
  roce: ['Return on capital employed %, Annual', 'ROCE'],
  roe: ['Return on equity %, Trailing 12 months', 'ROE TTM'],
  netMargin: ['Net margin %, Trailing 12 months', 'Net margin TTM'],
  perf3m: ['Performance %, 3 months'],
  perf6m: ['Performance %, 6 months'],
  beta: ['Beta, 5 years', 'Beta 5y', 'Beta'],
  ebitdaMargin: ['EBITDA margin %, Trailing 12 months', 'EBITDA margin %, TTM'],
  epsGrowth: ['Earnings per share diluted growth %, TTM YoY', 'EPS growth %, TTM YoY'],
  peg: ['Price to earning to growth, Trailing 12 months', 'PEG'],
  piotroski: ['Piotroski F-score, Trailing 12 months', 'Piotroski F-score, Annual'],
  targetPrice: ['Target price, 1 year', 'Target price 1 year'],
  mcap: ['Market capitalization', 'Market Cap'],
} as const;

const SAMPLE_HINT = 'Name, NSE Code, Sales growth, Profit growth, Return on capital employed, OPM, Price to Earning, PEG Ratio, Debt to equity …';

export default function FundamentalsAnalyzerPage({ scope: scopeProp = '' }: { scope?: string }) {
  // Per-tab storage: portfolio & watchlist keep separate saved lists so one never overwrites the other.
  // Scope may also arrive via the ?scope= query param so the home nav can deep-link directly into the
  // Watchlist (?scope=watchlist) or Portfolio (?scope=portfolio) fundamentals list.
  let scope = scopeProp;
  if (!scope && typeof window !== 'undefined') {
    try {
      const qp = new URLSearchParams(window.location.search).get('scope');
      if (qp === 'watchlist' || qp === 'portfolio') scope = qp;
    } catch {}
  }
  // PATCH 1101ss — Market dimension (India / USA). India uses existing Screener.in
  // parser; USA accepts TradingView CSV. Each market gets its own storage so the
  // two lists don't collide and the user can flip between them.
  const MARKET_KEY = scope ? 'mc:fundamentals:' + scope + ':market:v1' : 'mc:fundamentals:market:v1';
  const [market, setMarketState] = useState<'INDIA' | 'USA'>(() => {
    if (typeof window === 'undefined') return 'INDIA';
    try { return (localStorage.getItem(MARKET_KEY) as 'INDIA' | 'USA') || 'INDIA'; } catch { return 'INDIA'; }
  });
  const setMarket = (m: 'INDIA' | 'USA') => {
    setMarketState(m);
    try { localStorage.setItem(MARKET_KEY, m); } catch {}
  };
  const marketSuffix = market === 'USA' ? ':usa' : ''; // INDIA keeps legacy key for backwards compat
  const STORAGE_KEY = scope ? 'mc:fundamentals:' + scope + marketSuffix + ':data:v1' : 'mc:fundamentals' + marketSuffix + ':data:v1';
  const STORAGE_NAME = scope ? 'mc:fundamentals:' + scope + marketSuffix + ':name:v1' : 'mc:fundamentals' + marketSuffix + ':name:v1';
  const [data, setData] = useState<Row[]>([]);
  const [fname, setFname] = useState<string>('');
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string>('');
  // PATCH 1101rrr \u2014 graceful storage fallback: localStorage first (fast,
  // synchronous reads), IDB on quota overflow. Either path counts as a
  // successful persistence; the user gets no "too large" error unless even
  // IDB fails (extremely rare).
  const mcPersist = (k: string, v: string): boolean => {
    try {
      localStorage.setItem(k, v);
      // If we previously used IDB for this key, the localStorage value now
      // supersedes \u2014 clear the sentinel so loads pick the small payload.
      try { localStorage.removeItem(k + ':idb'); } catch {}
      setError('');
      return true;
    } catch {
      // localStorage full or value too big. Move to IDB.
      fundIdbPut(k, v).then(() => {
        try { localStorage.setItem(k + ':idb', '1'); } catch {}
        setError('');
      }).catch(() => {
        setError("Storage is full and IndexedDB save also failed. Clear browser site data and try again.");
      });
      return true; // optimistic: IDB write completes asynchronously
    }
  };

  // Load saved data on mount (persists across tab switches until Clear).
  // PATCH 1086 — watchlist scope render. The header reads STORAGE_NAME and
  // showed "Loaded: tar-earnings-watchlist.csv", but the body still rendered
  // the empty drop-zone because data was historically uploaded under the
  // unscoped key `mc:fundamentals:data:v1` (or a sibling scope), so the
  // scoped lookup `mc:fundamentals:watchlist:data:v1` returned nothing.
  // We now fall back through the scoped name + scoped key, then the unscoped
  // key, and finally the sibling-scope keys, so any saved list flows into
  // the analyzer and the dropzone gives way to the dashboard.
  // PATCH 1101oo — Strict-scope load + name consistency. BUG: user uploaded
  // latest-portfolio.csv with 52 stocks; after refresh saw same filename but
  // 49 DIFFERENT stocks. Two compounding causes:
  //   1. mcPersist swallowed quota-exceeded errors. Data write failed (too big)
  //      but name write succeeded (small). Storage left holding PREV data +
  //      NEW name → refresh = mismatch.
  //   2. Previous PATCH 1086 added fall-through to other scopes for migration;
  //      a portfolio mount could pick up watchlist data.
  // Fix: load STRICTLY from the scoped pair. If saved data is empty but a
  // name is present, clear the orphaned name so UI stops claiming a file is
  // loaded that isn't actually present.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let rawData = localStorage.getItem(STORAGE_KEY);
        const rawName = localStorage.getItem(STORAGE_NAME);
        // PATCH 1101rrr — if a quota-overflow happened previously, the data
        // lives in IDB. The sentinel tells us to look there.
        if (!rawData) {
          try {
            const idbSentinel = localStorage.getItem(STORAGE_KEY + ':idb');
            if (idbSentinel) {
              const fromIdb = await fundIdbGet(STORAGE_KEY);
              if (fromIdb) rawData = fromIdb;
            }
          } catch {}
        }
        if (cancelled) return;
        let parsedData: Row[] | null = null;
        if (rawData) {
          try {
            const parsed = JSON.parse(rawData);
            if (Array.isArray(parsed) && parsed.length) parsedData = parsed;
          } catch {}
        }
        if (parsedData) {
          setData(parsedData);
          if (rawName) setFname(rawName);
        } else if (rawName) {
          try { localStorage.removeItem(STORAGE_NAME); } catch {}
          setFname('');
        } else {
          setData([]);
          setFname('');
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [STORAGE_KEY, STORAGE_NAME]);

  // Merge new rows into existing — accumulate across uploads, de-dup by ticker, NEW data wins.
  // PATCH 1101oo — atomic data+name persistence. Previously the data write
  // could fail (quota exceeded on a large merged CSV) while the name write
  // succeeded (small payload), leaving storage with NEW name + OLD data.
  // Refresh then loaded the OLD data and showed the NEW filename — confusing
  // mismatch the user reported. Now: only write the name when data succeeded.
  const handleText = useCallback((text: string, name: string) => {
    try {
      const incoming = toObjects(parseCSV(text));
      if (!incoming.length) { setError('No data rows found in that file.'); return; }
      // PATCH 1101tt — Format detection. Reject cross-market uploads.
      const headers = Object.keys(incoming[0] || {});
      const isTradingViewUSA = headers.some(h =>
        h.includes('Forward non-GAAP') ||
        h.includes('Piotroski F-score') ||
        h.includes('Free cash flow margin %, Annual') ||
        h.includes('Performance %, 1 year')
      );
      const isScreenerIndia = headers.some(h =>
        h === 'NSE Code' || h === 'BSE Code' || h === 'Promoter holding' ||
        h.includes('Pledge') || h === 'ROCE 3yr avg' || h === 'Debtor days'
      );
      if (market === 'USA' && !isTradingViewUSA && isScreenerIndia) {
        setError(`❌ "${name}" looks like an India Screener.in CSV (has columns like NSE Code / Promoter holding). You're on the 🇺🇸 USA tab. Switch to 🇮🇳 INDIA before uploading this file, or upload a TradingView USA export here.`);
        return;
      }
      if (market === 'INDIA' && !isScreenerIndia && isTradingViewUSA) {
        setError(`❌ "${name}" looks like a TradingView USA CSV (has columns like Forward non-GAAP P/E / Piotroski F-score). You're on the 🇮🇳 INDIA tab. Switch to 🇺🇸 USA before uploading this file.`);
        return;
      }
      // Drop rows that don't have a usable symbol — prevents the dedup collision
      // that previously collapsed every USA row into the same empty-key bucket.
      const validIncoming = incoming.filter((r) => rowKey(r) !== '');
      if (!validIncoming.length) {
        setError(`No rows with a recognised Symbol / Ticker / NSE Code / BSE Code column found in "${name}".`);
        return;
      }
      setData((prev) => {
        // PATCH 1101vv — Per-file membership delta. Each row keeps `_files` array
        // tracking which CSV file names it has appeared in. On re-upload of the
        // SAME file: incoming tickers that were not in current dataset are
        // ADDED; tickers that were in this same file before but not in the new
        // incoming are REMOVED from this file (still in dataset for now — user
        // can apply removals from the banner).
        const incomingKeys = new Set(validIncoming.map(rowKey));
        const prevKeys = new Set(prev.map(rowKey));
        const added = validIncoming.filter(r => !prevKeys.has(rowKey(r))).map(rowKey);
        const removedFromFile = prev
          .filter(r => {
            const files = ((r as any)._files as string[] | undefined) ?? [];
            return files.includes(name) && !incomingKeys.has(rowKey(r));
          })
          .map(rowKey);
        const map = new Map<string, Row>();
        prev.forEach((r) => {
          // zzz184: auto-drop tickers that were in this file previously but no longer are.
          // If the ticker isn't in ANY other file either, remove it entirely so analytics
          // instantly reflect the current CSV. Banner still surfaces the delta as info.
          const files = ((r as any)._files as string[] | undefined) ?? [];
          if (files.includes(name) && !incomingKeys.has(rowKey(r))) {
            const filtered = files.filter(f => f !== name);
            if (filtered.length > 0) {
              // Still referenced by other files — keep but strip this file
              map.set(rowKey(r), { ...r, _files: filtered } as any);
            }
            // else: drop entirely (no map.set) — analytics update automatically
          } else {
            map.set(rowKey(r), r);
          }
        });
        validIncoming.forEach((r) => {
          const existingRow = map.get(rowKey(r));
          const prevFiles: string[] = ((existingRow as any)?._files as string[] | undefined) ?? [];
          const mergedFiles = Array.from(new Set([...prevFiles, name]));
          map.set(rowKey(r), { ...r, _files: mergedFiles } as any);
        });
        // zzz185: robust auto-drop - remove any ticker that appears in removedFromFile.
        // This matches EXACTLY what the delta banner shows, so if the banner says
        // "REMOVED FROM SCREENER (3)" then those 3 tickers are guaranteed gone from
        // analytics tables, medians, growth quadrants, MA screens, etc.
        const removedSet_zzz185 = new Set(removedFromFile);
        const merged = Array.from(map.values()).filter(r => !removedSet_zzz185.has(rowKey(r)));
        const dataOk = mcPersist(STORAGE_KEY, JSON.stringify(merged));
        if (dataOk) {
          mcPersist(STORAGE_NAME, name);
          setFname(name);
          setError('');
          // Surface the delta to the user.
          if (added.length > 0 || removedFromFile.length > 0) {
            setLastDelta({ file: name, added, removedFromFile, when: Date.now() });
          }
        } else {
          try { localStorage.removeItem(STORAGE_NAME); } catch {}
          return prev;
        }
        return merged;
      });
    } catch (e: any) { setError('Could not parse that CSV: ' + (e?.message || e)); }
  }, [market, STORAGE_KEY, STORAGE_NAME]);

  // PATCH 1101vv — Delta state surfaced as banner above the dashboard.
  const [lastDelta, setLastDelta] = useState<{ file: string; added: string[]; removedFromFile: string[]; when: number } | null>(null);
  const applyRemovals = useCallback(() => {
    if (!lastDelta) return;
    const toRemove = new Set(lastDelta.removedFromFile);
    setData((prev) => {
      const next = prev.filter(r => !toRemove.has(rowKey(r)));
      try { mcPersist(STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
    setLastDelta(null);
  }, [lastDelta, STORAGE_KEY]);
  const dismissDelta = useCallback(() => setLastDelta(null), []);

  const clearAll = useCallback(() => {
    setData([]); setFname(''); setError('');
    try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(STORAGE_NAME); } catch {}
  }, []);

  // Remove a single company from the loaded list (persists).
  const removeRow = useCallback((key: string) => {
    setData((prev) => {
      const next = prev.filter((r) => rowKey(r) !== key);
      try { mcPersist(STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  // Manually add one or many tickers (comma/space separated). Creates placeholder rows
  // (Name + NSE Code only) that fill with metrics when a matching CSV is later uploaded.
  const addTickers = useCallback((raw: string) => {
    const syms = (raw || '').split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (!syms.length) return;
    setData((prev) => {
      const map = new Map<string, Row>();
      prev.forEach((r) => map.set(rowKey(r), r));
      syms.forEach((s) => { if (!map.has(s)) map.set(s, { 'Name': s, 'NSE Code': s } as Row); });
      const merged = Array.from(map.values());
      try { mcPersist(STORAGE_KEY, JSON.stringify(merged)); } catch {}
      return merged;
    });
  }, []);

  // ── PATCH 1101qqq — AUTO-SYNC FROM screener.in via GitHub Action ──────────
  // Loads the screen / watchlist CSVs built from our own Stock Screener (/api/v1/screener-data, zzz1333)
  // into the existing handleText() pipeline. Portfolio scope loads
  // watchlist-10432429.csv (their LATEST portfolio); Watchlist scope loads two
  // additional watchlists alongside any manual uploads.
  // INDIA-only: USA market preserves manual upload flow.
  const isUsaPortfolio = scope === 'portfolio' && market === 'USA';
  const autoLoadScope = (scope === 'portfolio' || scope === 'watchlist') && market === 'INDIA'
    ? 'fundamentals-' + scope + '-india'
    : isUsaPortfolio
      ? 'fundamentals-portfolio-usa'
      : '';
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncLoading, setSyncLoading] = useState(false);
  const currentScope=useRef(STORAGE_KEY);
  useEffect(()=>{currentScope.current=STORAGE_KEY;return()=>{currentScope.current=''}},[STORAGE_KEY]);
  useEffect(() => {
    setSyncStatus(null);
    if (!autoLoadScope) return;
    let active=true;
    const check=()=>{
      const p=isUsaPortfolio?getTradingviewSyncStatus():getSyncStatus();
      p.then(value=>{if(active)setSyncStatus(value)}).catch(()=>{if(active)setSyncNote('Source check unavailable. Retrying while open.');});
    };
    check();
    const stop=pollWhenVisible(check,15*60_000);
    return ()=>{active=false;stop();};
  }, [autoLoadScope, isUsaPortfolio]);
  // zzz689 — what the user presses when the list looks wrong.
  const [syncNote, setSyncNote] = useState<string>('');
  const runAutoSync = useCallback(async (force = false) => {
    if (syncLoading || !autoLoadScope) return;
    setSyncLoading(true);
    // A manual press means "the file is out of date" — so ask for a new one as
    // well as re-reading the current one. The scheduled path (force=false)
    // never dispatches, so opening the page cannot spend workflow minutes.
    // zzz1277 — no GitHub dispatch any more: the files are made from our own stock screener on every read, so a re-read IS fresh.
    if (force) setSyncNote('Re-read from our stock screener (rebuilt every hour from the latest company pages).');
    try {
      let filenames: readonly string[] = [];
      if (scope === 'portfolio' && market === 'INDIA') filenames = [SYNC_ROUTING.portfolioIndia];
      else if (scope === 'watchlist' && market === 'INDIA') filenames = SYNC_ROUTING.watchlistIndia;
      else if (isUsaPortfolio) filenames = [SYNC_ROUTING.portfolioUsa];
      else return;
      let loaded = 0;
      // zzz195: AUTHORITATIVE SYNC. Collect fresh CSV rows in-memory FIRST,
      // then replace state atomically. This guarantees Refresh reflects
      // exactly the current CSV content (plus user's manual placeholder
      // tickers), not a stale merge with old data.
      const freshRows: Row[] = [];
      const freshRowKeys = new Set<string>();
      const displayNames: string[] = [];
      for (const fn of filenames) {
        const text = isUsaPortfolio ? await fetchTradingviewCsvText(fn) : await fetchCsvText(fn);
        if (!text) continue;
        let displayName: string;
        try { displayName = isUsaPortfolio ? fn : await getDisplayName(fn); } catch { displayName = fn; }
        displayNames.push(displayName);
        try {
          const incoming = toObjects(parseCSV(text));
          if (!incoming.length) continue;
          const valid = incoming.filter((r) => rowKey(r) !== '');
          for (const r of valid) {
            const k = rowKey(r);
            const existingIdx = freshRows.findIndex(x => rowKey(x) === k);
            if (existingIdx >= 0) {
              // Same ticker in multiple sync CSVs — merge _files
              const existing: any = freshRows[existingIdx];
              const prevFiles: string[] = (existing._files as string[] | undefined) ?? [];
              freshRows[existingIdx] = { ...existing, ...r, _files: Array.from(new Set([...prevFiles, displayName])) } as Row;
            } else {
              freshRows.push({ ...r, _files: [displayName] } as any);
              freshRowKeys.add(k);
            }
          }
        } catch (e: any) {
          setError('Could not parse CSV "' + displayName + '": ' + (e?.message || e));
        }
        loaded++;
        await new Promise<void>((r) => setTimeout(r, 40));
      }
      if(currentScope.current!==STORAGE_KEY)return;
      if (loaded !== filenames.length || freshRows.length === 0) {
        setError('Auto-sync failed: no matching screen built from our Stock Screener data (or it was empty).');
      } else {
        markAutoLoaded(autoLoadScope);
        // zzz221 — stamp the absorption time so the freshness effect below
        // knows this browser has the current server snapshot.
        try { localStorage.setItem(STORAGE_KEY + ':lastSyncSeen:v1', String(Date.now())); } catch {}
        // Replace state: fresh CSV rows + user's manual placeholder tickers only.
        // A placeholder is a row created by addTickers() — it has Name + NSE Code
        // both equal to the same ticker symbol and no other metric fields.
        setData((prev) => {
          const placeholders = prev.filter((r: any) => {
            const files = (r._files as string[] | undefined) ?? [];
            if (files.length > 0) return false; // came from a CSV, not a placeholder
            const keys = Object.keys(r).filter(k => !k.startsWith('_'));
            if (keys.length > 3) return false; // has metric columns — not a placeholder
            const name = String(r.Name || r.name || '').trim().toUpperCase();
            const nse = String(r['NSE Code'] || '').trim().toUpperCase();
            return !!name && (name === nse || !nse);
          });
          // Placeholders whose ticker IS in fresh CSV are redundant — CSV wins.
          // A timer must never evict a manual upload, even for an overlapping
          // ticker. The owner's explicit refresh retains the original replace action.
          const manual=force?[]:prev.filter((r:any)=>Array.isArray(r._files)&&r._files.some((f:string)=>!displayNames.includes(f)));
          const manualKeys=new Set(manual.map(rowKey));
          const kept: Row[] = [...freshRows.filter(r=>!manualKeys.has(rowKey(r))),...manual];
          for (const p of placeholders) {
            if (!freshRowKeys.has(rowKey(p))) kept.push(p);
          }
          try {
            const ok = mcPersist(STORAGE_KEY, JSON.stringify(kept));
            if (ok) {
              mcPersist(STORAGE_NAME, displayNames[0] || '');
              setFname(displayNames[0] || '');
            }
          } catch {}
          return kept;
        });
      }
      if (force) {
        const s = await getSyncStatus();
        setSyncStatus(s);
      }
    } finally {
      setSyncLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncLoading, autoLoadScope, scope, STORAGE_KEY, STORAGE_NAME, market, isUsaPortfolio]);
  // First-mount auto-load when storage is empty for this scope+market.
  useEffect(() => {
    if (!autoLoadScope) return;
    if (data.length > 0) return;
    if (!shouldAutoLoad(autoLoadScope)) return;
    const t = setTimeout(() => {
      if (data.length === 0 && shouldAutoLoad(autoLoadScope)) {
        runAutoSync(false);
      }
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLoadScope, data.length]);

  // zzz221 — FRESHNESS RE-SYNC. The effect above only pulls when storage is
  // EMPTY, so a browser that absorbed an older snapshot kept deleted tickers
  // forever (ghost rows like a removed watchlist member, with stale DMA
  // values polluting the MA buckets) while the header showed the SERVER's
  // sync age. Now: whenever the server manifest is newer than what this
  // browser absorbed, re-run the authoritative sync — fresh rows replace
  // state, manual placeholders survive, removed members disappear.
  useEffect(() => {
    if (!autoLoadScope || syncLoading) return;
    if (!syncStatus || !syncStatus.hasManifest || !syncStatus.lastSync) return;
    if (data.length === 0) return; // empty case handled above
    const server = new Date(syncStatus.lastSync as any).getTime();
    if (!Number.isFinite(server)) return;
    let seen = 0;
    try { seen = Number(localStorage.getItem(STORAGE_KEY + ':lastSyncSeen:v1') || 0); } catch {}
    if (server <= seen) return;
    const t = setTimeout(() => runAutoSync(false), 1600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLoadScope, syncStatus]);

  // ── zzz799 — WHICH STOCKS: Portfolio Book + Conviction Beats, per country ──
  // Portfolio scope only (the Watchlist analyzer keeps its own lists). The
  // lists come from the server, so a fresh phone shows the same names as the
  // laptop. Figures still come from the synced exports; "📄 Synced file" is
  // the old view, exactly as it was.
  const universeOn = scope === 'portfolio';
  const SRC_KEY = 'mc:fundamentals:portfolio' + marketSuffix + ':source:v1';
  const [srcFilter, setSrcFilterState] = useState<FundSourceFilter>('both');
  useEffect(() => {
    try { const v = localStorage.getItem(SRC_KEY) as FundSourceFilter | null; setSrcFilterState(v && ['both', 'book', 'cb', 'file'].includes(v) ? v : 'both'); } catch { setSrcFilterState('both'); }
  }, [SRC_KEY]);
  const setSrcFilter = (f: FundSourceFilter) => { setSrcFilterState(f); try { localStorage.setItem(SRC_KEY, f); } catch {} };
  const [universe, setUniverse] = useState<FundUniverse | null>(null);
  const [uniLoading, setUniLoading] = useState(false);
  const [uniError, setUniError] = useState<string>('');
  const [pool, setPool] = useState<{ market: string; pool: Array<{ file: string; rows: Row[] }>; files: number; failed: number } | null>(null);
  const [poolLoading, setPoolLoading] = useState(false);
  const [uniTick, setUniTick] = useState(0);
  useEffect(() => {
    if (!universeOn) return;
    let cancelled = false;
    setUniverse(null); setUniError(''); setUniLoading(true); setPool(null);
    loadFundUniverse(market)
      .then((u) => { if (!cancelled) setUniverse(u); })
      .catch((e: any) => { if (!cancelled) setUniError(String(e?.message || e)); })
      .finally(() => { if (!cancelled) setUniLoading(false); });
    return () => { cancelled = true; };
  }, [universeOn, market, uniTick]);
  // Names the synced portfolio file does not carry → look in the other synced exports (once per visit).
  const missingFromFile = useMemo(() => {
    if (!universe || universe.market !== market) return 0;
    return buildUniverseRows(market, universe.names, data, [], 'both').blank.length;
  }, [universe, market, data]);
  useEffect(() => {
    if (!universeOn || srcFilter === 'file' || !missingFromFile || poolLoading) return;
    if (pool && pool.market === market) return;
    // Not cancelled on re-render: the result is tagged with its market and only
    // used for that market, and the loading flag always clears.
    setPoolLoading(true);
    loadFundPool(market, (t) => toObjects(parseCSV(t)).filter((r) => rowKey(r) !== ''))
      .then((p) => setPool({ market, ...p }))
      .catch(() => setPool({ market, pool: [], files: 0, failed: 1 }))
      .finally(() => setPoolLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [universeOn, srcFilter, missingFromFile, market, pool, poolLoading]);
  const uniView = useMemo(() => {
    if (!universeOn || !universe || universe.market !== market || srcFilter === 'file' || !universe.names.length) return null;
    return buildUniverseRows(market, universe.names, data, pool && pool.market === market ? pool.pool : [], srcFilter);
  }, [universeOn, universe, market, srcFilter, data, pool]);
  const shownData: Row[] = uniView ? (uniView.rows as Row[]) : data;

  // Accept one or many files (multi-select or multi-drop); each merges in.
  const onFile = useCallback((files?: FileList | File[] | null) => {
    if (!files) return;
    const arr = Array.from(files as any) as File[];
    arr.forEach((f) => {
      if (!f) return;
      const r = new FileReader();
      r.onload = (ev) => handleText(String(ev.target?.result || ''), f.name);
      r.readAsText(f);
    });
  }, [handleText]);

  return (
    <div style={{ background: COL.bg, minHeight: '100vh', color: COL.txt, fontSize: 13, padding: '20px 22px 80px' }}>
      <div style={{ maxWidth: 1480, margin: '0 auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, borderBottom: `1px solid ${COL.line}`, paddingBottom: 14, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ fontSize: 20, margin: 0, fontWeight: 700 }}>
              Fundamentals <span style={{ color: COL.cyan }}>Analyzer</span>
            </h1>
            <div style={{ color: COL.muted, fontSize: 12, marginTop: 4, maxWidth: 760 }}>
              Upload any Screener.in export — averages &amp; medians, top/bottom-10 leaders, growth quadrant, quality screens. Works at any size (20 / 30 / 80 stocks); analytics key off the column fields. Headline “avg” is trimmed (top/bottom 5% removed) so one outlier can’t distort it.
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {/* PATCH 1101ss — INDIA/USA market toggle. Each market has its own
                saved list and accepts its own CSV format. */}
            <div style={{ display: 'flex', gap: 0, border: `1px solid ${COL.line2}`, borderRadius: 6, overflow: 'hidden' }}>
              {(['INDIA', 'USA'] as const).map((m) => {
                const active = market === m;
                const color = m === 'INDIA' ? '#10B981' : '#22D3EE';
                return (
                  <button
                    key={m}
                    onClick={() => setMarket(m)}
                    style={{
                      padding: '6px 12px', fontSize: 12, fontWeight: 800, letterSpacing: '0.3px',
                      background: active ? `${color}22` : 'transparent',
                      color: active ? color : COL.muted,
                      border: 'none', cursor: 'pointer',
                    }}
                  >{m === 'INDIA' ? '🇮🇳 INDIA' : '🇺🇸 USA'}</button>
                );
              })}
            </div>
            {fname ? <span style={chip}>Loaded: <b style={{ color: COL.txt }}>{fname}</b></span> : null}
            {data.length ? <span style={chip}><b style={{ color: COL.txt }}>{data.length}</b> stocks</span> : null}
            {/* PATCH 1101qqq — Auto-sync status + manual refresh.
                zzz409 — the chip used to read a contradictory "0h ago · STALE"
                and turn red because getSyncStatus().isStale is TRUE whenever the
                background screener.in sync ran but fetched 0 files (ok=0/fail>0,
                an expired SCREENER_SESSION cookie), OR the built-in screens are
                >36h old. Neither concerns a CSV the user uploaded by hand — that
                is always fresh. Split the two states so the label is accurate:
                broken → amber "sync failed" (actionable, with a tooltip), old →
                red "STALE", otherwise a plain age. */}
            {autoLoadScope && syncStatus && syncStatus.hasManifest ? (() => {
              const broken = syncStatus.syncBroken;
              const staleByAge = !broken && (syncStatus.hoursOld ?? 0) > 36;
              // zzz687 — the schedule knows what "late" means; a raw age does not.
              const overdue = !broken && !staleByAge && !!syncStatus.overdue;
              const missed = syncStatus.missedRuns ?? 0;
              const accent = broken ? COL.amber : staleByAge ? COL.red : COL.violet;
              const tip = broken
                ? `screener.in auto-sync ran ${syncStatus.hoursOld != null ? Math.round(syncStatus.hoursOld) + 'h ago' : ''} but fetched 0 of ${syncStatus.failCount} screens — the screener.in session cookie has likely expired. Any CSV you uploaded by hand is unaffected and fully current; only the built-in auto-synced screens are affected. Fix: refresh the SCREENER_SESSION GitHub secret, then re-run the sync workflow.`
                : staleByAge
                ? 'The built-in auto-synced screener.in screens are more than 36h old. A CSV you uploaded by hand is unaffected.'
                : overdue
                ? `The sync is scheduled four times a day (04:00, 05:30, 08:00 and 12:00 UTC, all inside Indian market hours). ${missed} of those run${missed > 1 ? 's have' : ' has'} not landed, counting only runs already more than 4 hours late — so this is not GitHub simply being slow. Last successful sync ${syncStatus.hoursOld != null ? Math.round(syncStatus.hoursOld) + 'h' : '?'} ago, ${syncStatus.okCount} screens fetched. A CSV you uploaded by hand is unaffected. Press Refresh to pull now.`
                : 'Your screens are built from our own India Stock Screener data (no screener.in login). Refresh re-reads them now.';
              return (
              <span title={tip} style={{ ...chip, borderColor: accent, display: 'flex', alignItems: 'center', gap: 8, cursor: 'help' }}>
                <span style={{ color: (broken || staleByAge) ? accent : COL.muted }}>
                  {broken
                    ? `⚠ auto-sync failed · 0/${syncStatus.failCount} screens (session expired)`
                    : overdue
                      ? `⚠ auto-sync overdue · ${missed} scheduled run${missed > 1 ? 's' : ''} missed`
                      : `🔄 screens (our data) · ${syncStatus.hoursOld != null ? Math.round(syncStatus.hoursOld) + 'h ago' : '?'}${staleByAge ? ' · STALE' : ''}`}
                </span>
                <button
                  onClick={() => { resetAutoLoadFlag(autoLoadScope); runAutoSync(true); }}
                  disabled={syncLoading}
                  style={{ padding: '2px 8px', background: accent, color: '#fff', border: 'none', borderRadius: 4, fontSize: 11, fontWeight: 700, cursor: syncLoading ? 'wait' : 'pointer' }}
                >
                  {syncLoading ? '...' : 'Refresh'}
                </button>
                {syncNote && (
                  <div style={{
                    marginTop: 6, padding: '6px 9px', borderRadius: 6, maxWidth: 560,
                    background: 'color-mix(in srgb, var(--mc-cyan) 10%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--mc-cyan) 30%, transparent)',
                    fontSize: 10.5, lineHeight: 1.5, color: 'var(--mc-text-2)',
                  }}>{syncNote}</div>
                )}
              </span>
              );
            })() : null}
            {data.length ? (
              <button
                onClick={clearAll}
                style={{ ...drop, borderColor: COL.line2, background: 'transparent', cursor: 'pointer' }}
              >✕ Clear list</button>
            ) : null}
            <label style={{ ...drop, borderColor: COL.line2 }}>
              ⤓ {data.length ? 'Add / upload CSV(s)' : 'Upload CSV(s)'}
              <input
                type="file"
                accept=".csv"
                multiple
                style={{ display: 'none' }}
                onClick={(e) => { (e.target as HTMLInputElement).value = ''; }}
                onChange={(e) => onFile(e.target.files)}
              />
            </label>
          </div>
        </div>

        {error ? <div style={{ color: COL.red, marginTop: 14, fontSize: 12 }}>{error}</div> : null}

        {/* zzz799 — which stocks: my book / Conviction Beats / both / the synced file as before */}
        {universeOn ? (
          <div data-testid="fund-universe" style={{ marginTop: 14, padding: '10px 12px', border: `1px solid ${COL.line2}`, borderRadius: 10, background: COL.panel2 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: COL.muted, marginRight: 4 }}>SHOW {market === 'USA' ? '🇺🇸 USA' : '🇮🇳 INDIA'}:</span>
              {([
                ['both', `📗🏆 Book + Conviction Beats${universe ? ` (${universe.counts.total})` : ''}`],
                ['book', `📗 My book${universe ? ` (${universe.counts.book})` : ''}`],
                ['cb', `🏆 Conviction Beats${universe ? ` (${universe.counts.cb})` : ''}`],
                ['file', `📄 Synced file only (${data.length})`],
              ] as Array<[FundSourceFilter, string]>).map(([k, l]) => (
                <button key={k} onClick={() => setSrcFilter(k)} style={{ fontSize: 12, fontWeight: 800, padding: '4px 10px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${srcFilter === k ? COL.cyan : COL.line2}`, background: srcFilter === k ? `${COL.cyan}1f` : 'transparent', color: srcFilter === k ? COL.cyan : COL.muted }}>{l}</button>
              ))}
              <button onClick={() => setUniTick((n) => n + 1)} disabled={uniLoading} style={{ fontSize: 11, padding: '3px 8px', borderRadius: 6, border: `1px solid ${COL.line2}`, background: 'transparent', color: COL.muted, cursor: uniLoading ? 'wait' : 'pointer' }}>{uniLoading ? 'Reading lists…' : '↻ Re-read lists'}</button>
            </div>
            <div style={{ fontSize: 11.5, color: COL.muted, marginTop: 6, lineHeight: 1.5 }}>
              {uniLoading && !universe ? 'Reading your book and Conviction Beats from the server…' : null}
              {universe ? (
                <>
                  {universe.sources.join(' · ')}.{' '}
                  {universe.counts.both ? `${universe.counts.both} name${universe.counts.both === 1 ? ' is' : 's are'} in both, counted once. ` : ''}
                  {uniView ? `Showing ${uniView.rows.length}: ${uniView.withFigures} with figures${uniView.fromOtherFiles ? ` (${uniView.fromOtherFiles} taken from another synced export, named on the row)` : ''}${uniView.blank.length ? `, ${uniView.blank.length} with no row in any synced ${market === 'USA' ? 'TradingView' : 'screener.in'} export yet (listed with blank figures)` : ''}. ` : ''}
                  {poolLoading ? 'Looking for the missing names in the other synced exports… ' : ''}
                  {srcFilter === 'file' ? `Showing the synced / uploaded file as it is (${data.length} rows), the old view. ` : ''}
                  {universe.leftOut.map((l) => l.reason).join(' · ')}
                  {!universe.names.length && !universe.errors.length ? ' Both lists are empty on the server, so the synced file is shown instead.' : ''}
                </>
              ) : null}
              {universe?.errors.length ? <div style={{ color: COL.amber, marginTop: 4 }}>⚠ {universe.errors.join(' · ')}. {universe.names.length ? 'The list below is what could be read.' : 'The synced file is shown instead.'}</div> : null}
              {uniError ? <div style={{ color: COL.amber, marginTop: 4 }}>⚠ The lists could not be read ({uniError}). The synced file is shown instead.</div> : null}
            </div>
          </div>
        ) : null}

        {/* Empty state / dropzone */}
        {!shownData.length ? (
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); onFile(e.dataTransfer.files); }}
            style={{
              marginTop: 40, border: `2px dashed ${dragging ? COL.cyan : COL.line2}`, borderRadius: 14,
              padding: '60px 24px', textAlign: 'center', background: COL.panel2, transition: '.15s',
            }}
          >
            <div style={{ fontSize: 34, marginBottom: 10 }}>📊</div>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
              {market === 'USA'
                ? 'Drop a TradingView USA CSV here, or click "Upload CSV"'
                : 'Drop a Screener.in CSV here, or click "Upload CSV"'}
            </div>
            <div style={{ color: COL.muted, fontSize: 12 }}>Any number of stocks. Expected columns include:</div>
            <div style={{ color: COL.dim, fontSize: 11.5, marginTop: 8, maxWidth: 720, marginLeft: 'auto', marginRight: 'auto' }}>
              {market === 'USA'
                ? 'Symbol · Description · Sector · Market capitalization · Revenue growth %, Annual YoY · Gross margin %, TTM · Free cash flow margin %, Annual · Forward P/E · EV/EBITDA · ROIC · ROCE · Net margin %, TTM · Performance %, 1 year (and 3M / 6M) · Beta 5y · EBITDA margin %, TTM · Target price · Analyst rating · Piotroski F-score · Altman Z-score'
                : SAMPLE_HINT}
            </div>
          </div>
        ) : (
          <>
            {/* PATCH 1101vv — Re-upload delta banner. Shows added + removed
                tickers from the most recent upload of a previously-seen file. */}
            {lastDelta && (lastDelta.added.length > 0 || lastDelta.removedFromFile.length > 0) && (
              <div style={{
                marginTop: 16, padding: 14, borderRadius: 10,
                background: 'linear-gradient(180deg, color-mix(in srgb, var(--mc-cyan) 8%, transparent), transparent)',
                border: `1px solid color-mix(in srgb, var(--mc-cyan) 35%, transparent)`,
              }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: COL.cyan, letterSpacing: '0.3px' }}>
                    📊 Upload delta · <span style={{ color: COL.txt }}>{lastDelta.file}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {lastDelta.removedFromFile.length > 0 && (
                      <button
                        onClick={applyRemovals}
                        style={{ background: '#EF444418', color: '#EF4444', border: '1px solid #EF444460', padding: '4px 12px', borderRadius: 6, fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
                      >🗑 Apply {lastDelta.removedFromFile.length} removal{lastDelta.removedFromFile.length === 1 ? '' : 's'}</button>
                    )}
                    <button
                      onClick={dismissDelta}
                      style={{ background: 'transparent', color: COL.muted, border: `1px solid ${COL.line2}`, padding: '4px 12px', borderRadius: 6, fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
                    >✕ Dismiss</button>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 11, color: '#10B981', fontWeight: 800, marginBottom: 4 }}>+ ADDED ({lastDelta.added.length})</div>
                    <div style={{ fontSize: 11, color: COL.muted, lineHeight: 1.6 }}>
                      {lastDelta.added.length === 0 ? <em>no new tickers in this upload</em>
                        : lastDelta.added.slice(0, 30).map(t => (
                            <span key={t} style={{ display: 'inline-block', margin: '2px 4px 2px 0', padding: '2px 6px', background: '#10B98115', border: '1px solid #10B98140', borderRadius: 4, color: '#10B981', fontWeight: 700 }}>{t}</span>
                          ))}
                      {lastDelta.added.length > 30 && <span style={{ color: COL.dim }}> +{lastDelta.added.length - 30} more</span>}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: '#EF4444', fontWeight: 800, marginBottom: 4 }}>− REMOVED FROM SCREENER ({lastDelta.removedFromFile.length})</div>
                    <div style={{ fontSize: 11, color: COL.muted, lineHeight: 1.6 }}>
                      {lastDelta.removedFromFile.length === 0 ? <em>nothing dropped from this screener</em>
                        : lastDelta.removedFromFile.slice(0, 30).map(t => (
                            <span key={t} style={{ display: 'inline-block', margin: '2px 4px 2px 0', padding: '2px 6px', background: '#EF444415', border: '1px solid #EF444440', borderRadius: 4, color: '#EF4444', fontWeight: 700 }}>{t}</span>
                          ))}
                      {lastDelta.removedFromFile.length > 30 && <span style={{ color: COL.dim }}> +{lastDelta.removedFromFile.length - 30} more</span>}
                    </div>
                    {lastDelta.removedFromFile.length > 0 && (
                      <div style={{ fontSize: 10, color: COL.dim, marginTop: 6, lineHeight: 1.4 }}>
                        These tickers were in <strong>{lastDelta.file}</strong> previously but not in this upload. Click <strong>"Apply N removals"</strong> to drop them from the dataset, or dismiss to keep them.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            {/* zzz529 — Book Quality is computed from the INDIA book + India
                Conviction bench, so it only belongs on the India tab; on the
                USA tab it was showing Indian names (GOODLUCK) out of context. */}
            {scope === 'portfolio' && market !== 'USA' && <div style={{ marginBottom: 16 }}><PortfolioQualityHeader /></div>}{/* zzz514 */}
            {market === 'USA' ? (
              <UsaFundamentalsDashboard data={shownData} onRemove={removeRow} onClear={clearAll} />
            ) : (
              <Dashboard data={shownData} onRemove={removeRow} onAdd={addTickers} onClear={clearAll} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

const chip: any = { background: '#1b2330', border: `1px solid ${COL.line}`, borderRadius: 6, padding: '3px 9px', color: COL.muted, fontSize: 11 };
const drop: any = { border: `1px dashed ${COL.line2}`, borderRadius: 8, padding: '8px 14px', color: COL.muted, fontSize: 12, cursor: 'pointer', background: COL.panel2 };

// ============================================================================
// PATCH 1101ss — USA Fundamentals dashboard. Reads TradingView CSV columns
// and renders a US-centric table + key analytics. India columns (ROCE, debtor
// days, promoter holding, etc.) are absent in USA exports so we don't pretend
// they exist; instead we surface what TV actually provides.
function UsaFundamentalsDashboard({ data, onRemove, onClear }: { data: Row[]; onRemove: (key: string) => void; onClear: () => void }) {
  const [sortKey, setSortKey] = useState<string>('mcapB');  // zzz381 — was 'Market capitalization' which matches no USARow field → unsorted on load
  const [sortDesc, setSortDesc] = useState(true);

  const get = (r: Row, ...keys: string[]) => {
    for (const k of keys) {
      const v = r[k];
      if (v !== undefined && v !== '' && v !== null) return v;
    }
    return undefined;
  };
  const n = (v: any): number | undefined => {
    if (v === undefined || v === null || v === '') return undefined;
    const p = parseFloat(String(v).replace(/[,$%]/g, ''));
    return isNaN(p) ? undefined : p;
  };

  type UsaRow = {
    raw: Row; symbol: string; company: string; sector: string;
    mcapB?: number; price?: number; r40?: number; fwdPe?: number; pe?: number;
    revAnn?: number; revQtr?: number; fcfMargin?: number; gpm?: number; opm?: number;
    roic?: number; roce?: number; roe?: number; netMargin?: number;
    perf1y?: number; perf3m?: number; perf6m?: number;
    rsRating?: number; beta?: number; ebitdaMargin?: number;
    epsGrowth?: number; pegTtm?: number; targetUpside?: number;
    piotroski?: number; analystRating?: string;
    isOutlier?: boolean; // PATCH 1101uu — flagged when a value was clipped
    ema50?: number; ema200?: number; // PATCH 1101uu — moving averages
    pctVsEma50?: number; pctVsEma200?: number;
    opLev?: number; // zzz125 — Operating Leverage = EPS growth / Revenue growth (>1 = margins expanding)
  };
  const rows: UsaRow[] = useMemo(() => data.map((r) => {
    const symbol = String(get(r, 'Symbol', 'Ticker') ?? '').trim().toUpperCase();
    const company = String(get(r, 'Description', 'Company name', 'Company') ?? '').trim();
    const sector = String(get(r, 'Sector', 'Industry') ?? '').trim();
    const mcap = n(get(r, ...USA_COLS.mcap));
    const mcapB = mcap !== undefined ? Math.round(mcap / 1e9 * 100) / 100 : undefined;
    const price = n(get(r, 'Price', 'Last', 'Close'));
    const revAnn = n(get(r, ...USA_COLS.revAnn));
    const revQtr = n(get(r, ...USA_COLS.revQtr));
    const fcfMargin = n(get(r, ...USA_COLS.fcfMargin));
    const gpm = n(get(r, ...USA_COLS.gpm));
    const opm = n(get(r, ...USA_COLS.opm));
    // PATCH 1101uu — Sanity-clip R40 to [-200, 500] band so corporate-action
    // anomalies (TE +25574% revenue from spinoff, HGRAF -11438% FCF margin from
    // single-quarter freak) don't poison leader lists and medians.
    let r40: number | undefined;
    let isOutlier = false;
    if (revAnn !== undefined && fcfMargin !== undefined) {
      const raw = revAnn + fcfMargin;
      if (raw > 500 || raw < -200) {
        isOutlier = true;
        r40 = Math.round(Math.max(-200, Math.min(500, raw)));
      } else {
        r40 = Math.round(raw);
      }
    }
    // PATCH 1101uu — same clip for 1Y return (SNDK showed 4718% post-spinoff).
    const perf1yClipped = (() => {
      const v = n(get(r, ...USA_COLS.perf1y));
      if (v === undefined) return undefined;
      if (v > 1000 || v < -100) { isOutlier = true; return Math.max(-100, Math.min(1000, v)); }
      return v;
    })();
    const fwdPe = n(get(r, ...USA_COLS.fwdPe));
    const pe = n(get(r, ...USA_COLS.pe));
    const roic = n(get(r, ...USA_COLS.roic));
    const roce = n(get(r, ...USA_COLS.roce));
    const roe = n(get(r, ...USA_COLS.roe));
    const netMargin = n(get(r, ...USA_COLS.netMargin));
    const perf1y = perf1yClipped;
    const perf3m = n(get(r, ...USA_COLS.perf3m));
    const perf6m = n(get(r, ...USA_COLS.perf6m));
    const beta = n(get(r, ...USA_COLS.beta));
    const ebitdaMargin = n(get(r, ...USA_COLS.ebitdaMargin));
    const epsGrowth = n(get(r, ...USA_COLS.epsGrowth));
    const peg = n(get(r, ...USA_COLS.peg));
    const piotroski = n(get(r, ...USA_COLS.piotroski));
    const analystRating = String(get(r, 'Analyst Rating', 'Analyst rating') ?? '').trim() || undefined;
    const targetPrice = n(get(r, ...USA_COLS.targetPrice));
    const targetUpside = (targetPrice && price && price > 0) ? Math.round(((targetPrice - price) / price) * 100) : undefined;
    let rsRating: number | undefined;
    if (perf1y !== undefined || perf3m !== undefined || perf6m !== undefined) {
      const p3 = perf3m ?? perf1y ?? 0;
      const p6 = perf6m ?? perf1y ?? 0;
      const p12 = perf1y ?? 0;
      const composite = 0.30 * p3 + 0.40 * p6 + 0.30 * p12;
      rsRating = Math.max(1, Math.min(99, Math.round(50 + composite * 0.5)));
    }
    // PATCH 1101uu — Moving averages (50 / 200 day EMA) from TradingView export.
    const ema50 = n(get(r, 'Exponential moving average, 50, 1 day', 'EMA 50'));
    const ema200 = n(get(r, 'Exponential moving average, 200, 1 day', 'EMA 200'));
    const pctVsEma50 = (price && ema50 && ema50 > 0) ? Math.round(((price - ema50) / ema50) * 1000) / 10 : undefined;
    const pctVsEma200 = (price && ema200 && ema200 > 0) ? Math.round(((price - ema200) / ema200) * 1000) / 10 : undefined;
    // zzz125 — Operating Leverage: how much EPS grows per 1% of revenue growth.
    // Formula: epsGrowth / revAnn (both YoY %). >1.0 = margins expanding (positive op lev),
    // >2.0 = strong, <1.0 = no leverage. Skip if rev growth is tiny / negative (noisy).
    let opLev: number | undefined;
    if (typeof revAnn === 'number' && typeof epsGrowth === 'number' && revAnn >= 2) {
      const v = epsGrowth / revAnn;
      // Cap to keep table tidy; companies turning from loss to profit can show enormous ratios.
      opLev = Math.max(-9.9, Math.min(99.9, Math.round(v * 10) / 10));
    }
    return { raw: r, symbol, company, sector, mcapB, price, r40, fwdPe, pe, revAnn, revQtr, fcfMargin, gpm, opm, roic, roce, roe, netMargin, perf1y, perf3m, perf6m, rsRating, beta, ebitdaMargin, epsGrowth, pegTtm: peg, targetUpside, piotroski, analystRating, isOutlier, ema50, ema200, pctVsEma50, pctVsEma200, opLev };
  }).filter(r => r.symbol && r.symbol.length > 0 && r.symbol.length < 20 && !/^\d+$/.test(r.symbol)), [data]);
  // PATCH 1101vv — Filter out ghost India rows that have no Symbol (these are
  // remnants from pre-1101tt accidental India CSV uploads to USA tab. They
  // have NSE Code / BSE Code populated but no Symbol, so they render as
  // nameless rows showing only an "Industry" cell). Now: rows must have a
  // proper-looking Symbol (1-19 chars, not all digits) to be included.

  // zzz1231 — sessions below the 50 / 200 EMA + the 3-candle low, for names under either average
  const usStreaks = useMaStreaks(rows.filter((r) => (typeof r.pctVsEma50 === 'number' && r.pctVsEma50 < 0) || (typeof r.pctVsEma200 === 'number' && r.pctVsEma200 < 0)).map((r) => r.symbol), 'US');
  // zzz904 — basis of every USA figure, read from the column the export actually used (first candidate present).
  const B = useMemo(() => {
    const headers = new Set<string>();
    for (const r of data) for (const k of Object.keys(r)) headers.add(k);
    const o = { market: 'USA' as const };
    const b = (k: keyof typeof USA_COLS) => basisForCandidates(headers, [...USA_COLS[k]], o);
    const revAnn = b('revAnn'), fcfMargin = b('fcfMargin'), epsGrowth = b('epsGrowth'), targetPrice = b('targetPrice');
    const price = makeBasis('PRICE', o);
    const m: Record<string, MetricBasis> = {
      mcapB: b('mcap'), revAnn, revQtr: b('revQtr'), fcfMargin, gpm: b('gpm'), opm: b('opm'), fwdPe: b('fwdPe'), pe: b('pe'),
      roic: b('roic'), roce: b('roce'), roe: b('roe'), netMargin: b('netMargin'), perf1y: b('perf1y'), perf3m: b('perf3m'),
      beta: b('beta'), ebitdaMargin: b('ebitdaMargin'), epsGrowth, pegTtm: b('peg'), piotroski: b('piotroski'),
      r40: combineBases([revAnn, fcfMargin], o),
      opLev: combineBases([epsGrowth, revAnn], o),
      rsRating: price,
      targetUpside: combineBases([targetPrice, price], o),
    };
    return m;
  }, [data]);

  const sortedRows = useMemo(() => {
    const out = [...rows];
    const k = sortKey as keyof UsaRow;
    out.sort((a, b) => {
      const av = (a as any)[k]; const bv = (b as any)[k];
      if (av === undefined && bv === undefined) return 0;
      if (av === undefined) return 1;
      if (bv === undefined) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return sortDesc ? bv - av : av - bv;
      return sortDesc ? String(bv).localeCompare(String(av)) : String(av).localeCompare(String(bv));
    });
    return out;
  }, [rows, sortKey, sortDesc]);

  // Summary stats
  const med = (arr: number[]) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 === 0 ? Math.round((s[m - 1] + s[m]) / 2) : Math.round(s[m]);
  };
  const r40s = rows.map(r => r.r40).filter((x): x is number => typeof x === 'number');
  const rsRatings = rows.map(r => r.rsRating).filter((x): x is number => typeof x === 'number');
  const fwdPes = rows.map(r => r.fwdPe).filter((x): x is number => typeof x === 'number' && x > 0);
  const roics = rows.map(r => r.roic).filter((x): x is number => typeof x === 'number');
  const eliteR40 = r40s.filter(x => x >= 60).length;
  const passingR40 = r40s.filter(x => x >= 40).length;
  const topRs = rsRatings.filter(x => x >= 80).length;

  // Sector aggregation
  const sectorMap = new Map<string, { count: number; r40s: number[]; rs: number[] }>();
  for (const r of rows) {
    const s = r.sector || 'Unclassified';
    const cur = sectorMap.get(s) ?? { count: 0, r40s: [], rs: [] };
    cur.count++;
    if (typeof r.r40 === 'number') cur.r40s.push(r.r40);
    if (typeof r.rsRating === 'number') cur.rs.push(r.rsRating);
    sectorMap.set(s, cur);
  }
  const sectors = Array.from(sectorMap.entries())
    .map(([sec, v]) => ({ sec, count: v.count, medR40: med(v.r40s), medRs: med(v.rs) }))
    .sort((a, b) => b.medR40 - a.medR40);

  const headerCell: any = { padding: '8px 10px', fontSize: 10, fontWeight: 800, color: COL.muted, letterSpacing: '0.4px', cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'left' };
  const cell: any = { padding: '7px 10px', fontSize: 11, color: COL.txt, fontVariantNumeric: 'tabular-nums', borderTop: `1px solid ${COL.line}`, whiteSpace: 'nowrap' };
  const setSort = (k: string) => { if (sortKey === k) setSortDesc(!sortDesc); else { setSortKey(k); setSortDesc(true); } };
  const arrow = (k: string) => sortKey === k ? (sortDesc ? ' ↓' : ' ↑') : '';
  const colorR40 = (r: number) => r >= 80 ? '#10B981' : r >= 60 ? '#22D3EE' : r >= 40 ? '#3B82F6' : r >= 20 ? '#F59E0B' : r >= 0 ? '#FB923C' : '#EF4444';
  const colorRs = (r: number) => r >= 80 ? '#10B981' : r >= 60 ? '#22D3EE' : r >= 40 ? COL.muted : '#F59E0B';

  return (
    <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* PATCH 1101uu/vv — Below 50-EMA / Below 200-EMA cards.
          PATCH 1101vv — always render the section. When Price column is missing
          from TradingView export, show an instruction banner explaining how to
          add it (most TV exports don't include Price by default — user must add
          a "Close" or "Price" column manually). */}
      {(() => {
        const totalWithEma = rows.filter(r => typeof r.pctVsEma50 === 'number').length;
        const hasAnyEma = rows.some(r => typeof r.ema50 === 'number' || typeof r.ema200 === 'number');
        if (totalWithEma === 0) {
          if (!hasAnyEma) return null; // no EMA at all → silent
          return (
            <div style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#F59E0B', marginBottom: 4, letterSpacing: '0.4px' }}>📈 MOVING AVERAGES — needs Price column</div>
              <div style={{ fontSize: 11, color: COL.muted }}>
                Your TradingView export has EMA 50 and EMA 200 columns, but no <strong style={{ color: COL.txt }}>Price</strong> or <strong style={{ color: COL.txt }}>Close</strong> column. Add a <strong style={{ color: COL.txt }}>"Close"</strong> column (TradingView column picker → Price section) and re-export to enable the Below 50-EMA / Below 200-EMA tracking that India has.
              </div>
            </div>
          );
        }
        const below50 = rows.filter(r => typeof r.pctVsEma50 === 'number' && r.pctVsEma50 < 0)
          .sort((a, b) => (a.pctVsEma50 ?? 0) - (b.pctVsEma50 ?? 0));
        const below200 = rows.filter(r => typeof r.pctVsEma200 === 'number' && r.pctVsEma200 < 0)
          .sort((a, b) => (a.pctVsEma200 ?? 0) - (b.pctVsEma200 ?? 0));
        const above50 = rows.filter(r => typeof r.pctVsEma50 === 'number' && r.pctVsEma50 > 0)
          .sort((a, b) => (b.pctVsEma50 ?? 0) - (a.pctVsEma50 ?? 0));
        const above200 = rows.filter(r => typeof r.pctVsEma200 === 'number' && r.pctVsEma200 > 0)
          .sort((a, b) => (b.pctVsEma200 ?? 0) - (a.pctVsEma200 ?? 0));
        const renderTable = (title: string, sub: string, items: any[], maKey: 'ema50' | 'ema200', pctKey: 'pctVsEma50' | 'pctVsEma200', titleColor: string) => (
          <div style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: titleColor, marginBottom: 2, letterSpacing: '0.4px' }}>{title}</div>
            <div style={{ fontSize: 12, color: COL.muted, marginBottom: 10 }}>{sub}</div>
            {items.length === 0 ? (
              <div style={{ color: COL.muted, fontSize: 11 }}>None — all stocks trading above this MA. 🟢</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ color: COL.muted, fontSize: 12 }}>
                    <th style={{ textAlign: 'left', padding: '6px 10px', fontSize: 12, whiteSpace: 'nowrap' }}>TICKER</th>
                    <th style={{ textAlign: 'left', padding: '6px 10px', fontSize: 12, whiteSpace: 'nowrap' }}>COMPANY</th>
                    <th style={{ textAlign: 'right', padding: '6px 10px', fontSize: 12, whiteSpace: 'nowrap' }}>PRICE</th>
                    <th style={{ textAlign: 'right', padding: '6px 10px', fontSize: 12, whiteSpace: 'nowrap' }}>EMA</th>
                    <th style={{ textAlign: 'right', padding: '6px 10px', fontSize: 12, whiteSpace: 'nowrap' }}>% vs MA</th>
                    {pctKey && items.some((r) => (r[pctKey] as number) < 0) && <th style={{ textAlign: 'right', padding: '6px 10px', fontSize: 12, whiteSpace: 'nowrap' }} title="Consecutive daily closes under this EMA, counted back from the latest bar.">BELOW FOR</th>}
                    {pctKey && items.some((r) => (r[pctKey] as number) < 0) && <th style={{ textAlign: 'right', padding: '6px 10px', fontSize: 12, whiteSpace: 'nowrap' }} title="Lowest low of the 3 sessions before the latest. Broken = latest close under it; tested = latest low under it, close recovered.">3-CANDLE LOW</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map(r => (
                    <tr key={r.symbol} style={{ borderTop: `1px solid ${COL.line}` }}>
                      <td style={{ padding: '7px 10px', color: COL.cyan, fontWeight: 700, fontSize: 13 }}>{r.symbol}</td>
                      <td style={{ padding: '7px 10px', color: COL.muted, fontSize: 12, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.company}</td>
                      <td style={{ padding: '7px 10px', textAlign: 'right', color: COL.txt, fontSize: 13 }}>{r.price?.toFixed(2) ?? '—'}</td>
                      <td style={{ padding: '7px 10px', textAlign: 'right', color: COL.muted, fontSize: 13 }}>{(r[maKey] as number)?.toFixed(2) ?? '—'}</td>
                      <td style={{ padding: '7px 10px', textAlign: 'right', color: titleColor, fontWeight: 800, fontSize: 13 }}>{(r[pctKey] as number)?.toFixed(1)}%</td>
                      {items.some((x) => (x[pctKey] as number) < 0) && (() => {
                        const st = usStreaks[String(r.symbol || '').toUpperCase()];
                        const run = st ? (st as any)[maKey] : null;
                        return (<>
                          <td style={{ padding: '7px 10px', textAlign: 'right', color: run?.below ? '#EF4444' : COL.muted, fontSize: 12 }} title={st ? `Daily closes to ${st.at}${run?.since ? `; below since ${run.since}` : ''}` : 'Reading the daily chart…'}>{daysBelowText(run)}</td>
                          <td style={{ padding: '7px 10px', textAlign: 'right', color: st?.low3State === 'breached' ? '#EF4444' : st?.low3State === 'tested' ? '#F59E0B' : COL.muted, fontWeight: st?.low3State === 'breached' ? 700 : 400, fontSize: 12 }} title={st?.low3 != null ? `3-candle low ${st.low3}; latest close ${st.low3Pct}% from it` : 'Not known yet'}>{low3Text(st)}</td>
                        </>);
                      })()}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
        return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(520px, 1fr))', gap: 14 }}>
            {renderTable(`↓ Below 50-EMA — ${below50.length} of ${totalWithEma}`, 'price under the 50-day exponential moving average', below50, 'ema50', 'pctVsEma50', '#EF4444')}
            {renderTable(`↑ Above 50-EMA — ${above50.length} of ${totalWithEma}`, 'price above the 50-day exponential moving average', above50, 'ema50', 'pctVsEma50', '#10B981')}
            {renderTable(`↓ Below 200-EMA — ${below200.length} of ${totalWithEma}`, 'price under the 200-day exponential moving average', below200, 'ema200', 'pctVsEma200', '#EF4444')}
            {renderTable(`↑ Above 200-EMA — ${above200.length} of ${totalWithEma}`, 'price above the 200-day exponential moving average', above200, 'ema200', 'pctVsEma200', '#10B981')}
          </div>
        );
      })()}

      {/* Stats strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
        {[
          { label: 'Stocks', val: rows.length, color: '#22D3EE' },
          { label: `Median R40 · ${B.r40.label}`, val: med(r40s), color: '#22D3EE' },
          { label: 'R40 Elite (≥60)', val: eliteR40, color: '#10B981' },
          { label: 'R40 Pass (≥40)', val: passingR40, color: '#3B82F6' },
          { label: 'RS ≥80', val: topRs, color: '#10B981' },
          { label: `Median Fwd P/E · ${B.fwdPe.label}`, val: med(fwdPes), color: '#F59E0B' },
          { label: `Median ROIC % · ${B.roic.label}`, val: med(roics), color: '#10B981' },
        ].map((s, i) => (
          <div key={i} style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 6, padding: '8px 12px' }}>
            <div style={{ fontSize: 10, color: COL.muted, fontWeight: 700, letterSpacing: '0.4px' }}>{s.label}</div>
            <div style={{ fontSize: 18, fontWeight: 900, color: s.color, marginTop: 2 }}>{s.val}</div>
          </div>
        ))}
      </div>

      {/* Sector heatmap */}
      {sectors.length > 0 && (
        <div style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: COL.cyan, marginBottom: 8, letterSpacing: '0.4px' }}>🇺🇸 SECTOR R40 / RS — median by sector</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {sectors.map(s => (
              <div key={s.sec} style={{ display: 'grid', gridTemplateColumns: '180px 1fr 80px 80px 60px', gap: 8, alignItems: 'center', fontSize: 11 }}>
                <span style={{ color: COL.txt, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.sec}</span>
                <div style={{ position: 'relative', height: 10, background: COL.panel, borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.max(2, Math.min(100, (s.medR40 + 50) / 1.5))}%`, background: colorR40(s.medR40) }} />
                </div>
                <span style={{ color: colorR40(s.medR40), fontWeight: 800, textAlign: 'right' }}>R40 {s.medR40}</span>
                {/* PATCH 1101uu — show "—" when sector has no RS data instead of misleading "RS 0". */}
                <span style={{ color: s.medRs ? colorRs(s.medRs) : COL.muted, fontWeight: 800, textAlign: 'right' }}>{s.medRs ? `RS ${s.medRs}` : '—'}</span>
                <span style={{ color: COL.muted, textAlign: 'right' }}>{s.count} cos</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PATCH 1101tt — Must Hold / Exit Triggers — strengths and risks count per stock.
          Builds parity with India fundamentals "Keep / Exit" sections. */}
      {(() => {
        const score = (r: UsaRow) => {
          const strengths: string[] = [];
          const triggers: string[] = [];
          // zzz904 — every sign names its basis; `used` feeds the "combines bases" sentence.
          const used: Array<{ name: string; basis: MetricBasis }> = [];
          const tag = (k: string, name: string) => { used.push({ name, basis: B[k] }); return B[k].label; };
          if (typeof r.r40 === 'number') {
            if (r.r40 >= 60) strengths.push(`R40 elite ≥60 · ${tag('r40', 'Rule of 40')}`);
            else if (r.r40 < 0) triggers.push(`R40 negative — cash burning · ${tag('r40', 'Rule of 40')}`);
          }
          if (typeof r.rsRating === 'number') {
            if (r.rsRating >= 80) strengths.push(`RS Rating top 20% · ${tag('rsRating', 'RS rating')}`);
            else if (r.rsRating <= 20) triggers.push(`RS bottom 20% · ${tag('rsRating', 'RS rating')}`);
          }
          if (typeof r.roic === 'number' && r.roic >= 20) strengths.push(`ROIC ≥20% · ${tag('roic', 'ROIC')}`);
          else if (typeof r.roic === 'number' && r.roic < 5) triggers.push(`ROIC <5% · ${tag('roic', 'ROIC')}`);
          if (typeof r.fcfMargin === 'number' && r.fcfMargin >= 15) strengths.push(`FCF margin ≥15% · ${tag('fcfMargin', 'FCF margin')}`);
          else if (typeof r.fcfMargin === 'number' && r.fcfMargin < 0) triggers.push(`FCF negative · ${tag('fcfMargin', 'FCF margin')}`);
          if (typeof r.ebitdaMargin === 'number' && r.ebitdaMargin >= 30) strengths.push(`EBITDA margin ≥30% · ${tag('ebitdaMargin', 'EBITDA margin')}`);
          if (typeof r.opLev === 'number' && r.opLev >= 1.5) strengths.push(`Op-Lev ${r.opLev.toFixed(1)}× (margins expanding) · ${tag('opLev', 'operating leverage')}`);
          if (typeof r.gpm === 'number' && r.gpm >= 60) strengths.push(`Gross margin ≥60% · ${tag('gpm', 'gross margin')}`);
          if (typeof r.netMargin === 'number' && r.netMargin >= 20) strengths.push(`Net margin ≥20% · ${tag('netMargin', 'net margin')}`);
          if (typeof r.perf1y === 'number' && r.perf1y >= 30) strengths.push(`1Y return ≥30% · ${tag('perf1y', '1Y return')}`);
          else if (typeof r.perf1y === 'number' && r.perf1y < -20) triggers.push(`1Y return <-20% · ${tag('perf1y', '1Y return')}`);
          if (typeof r.pegTtm === 'number' && r.pegTtm > 0 && r.pegTtm < 1) strengths.push(`PEG <1 · ${tag('pegTtm', 'PEG')}`);
          else if (typeof r.pegTtm === 'number' && r.pegTtm > 3) triggers.push(`PEG >3 · ${tag('pegTtm', 'PEG')}`);
          if (typeof r.fwdPe === 'number' && r.fwdPe > 0 && r.fwdPe > 80) triggers.push(`Fwd P/E >80 · ${tag('fwdPe', 'P/E')}`);
          if (typeof r.beta === 'number' && r.beta >= 2) triggers.push(`Beta ≥2 · ${tag('beta', 'beta')}`);
          if (typeof r.piotroski === 'number' && r.piotroski >= 7) strengths.push(`Piotroski ≥7/9 · ${tag('piotroski', 'Piotroski score')}`);
          else if (typeof r.piotroski === 'number' && r.piotroski <= 3) triggers.push(`Piotroski ≤3/9 · ${tag('piotroski', 'Piotroski score')}`);
          if (typeof r.targetUpside === 'number' && r.targetUpside >= 20) strengths.push(`Analyst target ≥20% above price · ${tag('targetUpside', 'analyst target')}`);
          else if (typeof r.targetUpside === 'number' && r.targetUpside <= -10) triggers.push(`Analyst target below price · ${tag('targetUpside', 'analyst target')}`);
          return { strengths, triggers, mix: describeBasisMix(used) };
        };
        const scored = rows.map(r => ({ r, s: score(r) }));
        const mustHold = scored.filter(x => x.s.strengths.length >= 3).sort((a, b) => b.s.strengths.length - a.s.strengths.length).slice(0, 25);
        const exitTriggers = scored.filter(x => x.s.triggers.length >= 2).sort((a, b) => b.s.triggers.length - a.s.triggers.length).slice(0, 25);
        return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 12 }}>
            <div style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#10B981', marginBottom: 4, letterSpacing: '0.4px' }}>✅ STRONG ON MANY MEASURES ({mustHold.length})</div>
              <div style={{ fontSize: 10, color: COL.muted, marginBottom: 8 }}>3 or more strengths. Each names the period it comes from. The decision stays yours.</div>
              {mustHold.map(({ r, s }) => (
                <div key={r.symbol} style={{ display: 'grid', gridTemplateColumns: '60px 1fr auto', gap: 8, padding: '5px 0', borderTop: `1px solid ${COL.line}`, fontSize: 11 }}>
                  <span style={{ color: '#10B981', fontWeight: 800 }}>{r.symbol}</span>
                  <span style={{ color: COL.muted, fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.strengths.slice(0, 4).join(' · ')}{s.mix ? <span style={{ display: 'block', color: COL.amber, fontSize: 9.5 }} title="These signs come from different periods — weigh them accordingly.">Combines bases: {s.mix}</span> : null}</span>
                  <span style={{ color: '#10B981', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{s.strengths.length}</span>
                </div>
              ))}
              {mustHold.length === 0 && <div style={{ color: COL.muted, fontSize: 11 }}>No stocks meet ≥3 strengths.</div>}
            </div>
            <div style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#EF4444', marginBottom: 4, letterSpacing: '0.4px' }}>⚠️ WARNING SIGNS — REVIEW THE THESIS ({exitTriggers.length})</div>
              <div style={{ fontSize: 10, color: COL.muted, marginBottom: 8 }}>2 or more warning signs. Each sign names the period it comes from. The decision stays yours.</div>
              {exitTriggers.map(({ r, s }) => (
                <div key={r.symbol} style={{ display: 'grid', gridTemplateColumns: '60px 1fr auto', gap: 8, padding: '5px 0', borderTop: `1px solid ${COL.line}`, fontSize: 11 }}>
                  <span style={{ color: '#EF4444', fontWeight: 800 }}>{r.symbol}</span>
                  <span style={{ color: COL.muted, fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.triggers.slice(0, 4).join(' · ')}{s.mix ? <span style={{ display: 'block', color: COL.amber, fontSize: 9.5 }} title="These signs come from different periods — weigh them accordingly.">Combines bases: {s.mix}</span> : null}</span>
                  <span style={{ color: '#EF4444', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{s.triggers.length}</span>
                </div>
              ))}
              {exitTriggers.length === 0 && <div style={{ color: COL.muted, fontSize: 11 }}>No stocks flagged.</div>}
            </div>
          </div>
        );
      })()}

      {/* PATCH 1101tt — Leader grids (top 10 by various metrics, India parity).
          PATCH 1101uu — For "Top" lists, filter out negative values and outliers
          so "Top 10 ROIC" doesn't show SNDK at -15% etc. */}
      {(() => {
        const lead = (key: keyof UsaRow, desc = true, label: string, color: string, fmt: (v: number) => string, positiveOnly = false) => {
          let filtered = rows.filter(r => typeof r[key] === 'number') as UsaRow[];
          if (positiveOnly) filtered = filtered.filter(r => (r[key] as number) > 0);
          // Exclude clipped outliers from leader lists so corporate actions don't dominate
          if (desc) filtered = filtered.filter(r => !r.isOutlier);
          const sorted = filtered.sort((a, b) => desc ? ((b[key] as number) - (a[key] as number)) : ((a[key] as number) - (b[key] as number))).slice(0, 10);
          const bk = B[key as string];
          return { label: bk ? `${label} · ${bk.label}` : label, color, items: sorted.map(r => ({ symbol: r.symbol, company: r.company, val: fmt(r[key] as number) })) };
        };
        const leaders = [
          lead('rsRating', true, 'Top 10 — RS Rating', '#10B981', (v) => String(v), true),
          lead('r40', true, 'Top 10 — Rule of 40', '#22D3EE', (v) => String(v), true),
          lead('roic', true, 'Top 10 — ROIC %', '#3B82F6', (v) => `${v.toFixed(0)}%`, true),
          lead('roe', true, 'Top 10 — ROE %', '#22D3EE', (v) => `${v.toFixed(0)}%`, true),
          lead('ebitdaMargin', true, 'Top 10 — EBITDA margin %', '#10B981', (v) => `${v.toFixed(0)}%`, true),
          lead('fcfMargin', true, 'Top 10 — FCF margin %', '#22D3EE', (v) => `${v.toFixed(0)}%`, true),
          lead('gpm', true, 'Top 10 — Gross margin %', '#10B981', (v) => `${v.toFixed(0)}%`, true),
          lead('netMargin', true, 'Top 10 — Net margin %', '#10B981', (v) => `${v.toFixed(0)}%`, true),
          lead('revAnn', true, 'Top 10 — Revenue growth %', '#10B981', (v) => `${v.toFixed(0)}%`, true),
          lead('epsGrowth', true, 'Top 10 — EPS growth %', '#10B981', (v) => `${v.toFixed(0)}%`, true),
          lead('opLev', true, 'Top 10 — Operating Leverage', '#84CC16', (v) => `${v.toFixed(1)}×`, true),
          lead('perf1y', true, 'Top 10 — 1-year return %', '#F59E0B', (v) => `${v.toFixed(0)}%`, true),
          lead('perf3m', true, 'Top 10 — 3-month return %', '#F59E0B', (v) => `${v.toFixed(0)}%`, true),
          lead('targetUpside', true, 'Top 10 — Implied upside vs target', '#22D3EE', (v) => `${v >= 0 ? '↑' : '↓'} ${Math.abs(v)}%`),
          lead('pegTtm', false, 'Bottom 10 — PEG (cheapest)', '#10B981', (v) => v.toFixed(2), true),
          lead('fwdPe', true, 'Top 10 — Richest Fwd P/E', '#EF4444', (v) => `${v.toFixed(0)}×`, true),
          lead('mcapB', true, 'Top 10 — Largest Market Cap $B', '#22D3EE', (v) => `$${v.toLocaleString()}B`, true),
          lead('mcapB', false, 'Bottom 10 — Smallest Market Cap $B', '#22D3EE', (v) => `$${v.toLocaleString()}B`, true),
          lead('piotroski', true, 'Top 10 — Piotroski F-score', '#10B981', (v) => `${v}/9`, true),
        ];
        return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 8 }}>
            {leaders.map(l => l.items.length === 0 ? null : (
              <div key={l.label} style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: l.color, marginBottom: 6, letterSpacing: '0.3px' }}>{l.label}</div>
                {l.items.map((it, i) => (
                  <div key={it.symbol} style={{ display: 'grid', gridTemplateColumns: '20px 60px 1fr auto', gap: 6, padding: '3px 0', fontSize: 10.5, borderTop: i === 0 ? 'none' : `1px solid ${COL.line}` }}>
                    <span style={{ color: COL.muted }}>#{i + 1}</span>
                    <span style={{ color: l.color, fontWeight: 700 }}>{it.symbol}</span>
                    <span style={{ color: COL.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.company}</span>
                    <span style={{ color: l.color, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{it.val}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        );
      })()}

      {/* PATCH 1101tt — Sector mix + Beta distribution */}
      {(() => {
        const sectorCounts = new Map<string, number>();
        for (const r of rows) {
          const s = r.sector || 'Unclassified';
          sectorCounts.set(s, (sectorCounts.get(s) ?? 0) + 1);
        }
        const sectorList = Array.from(sectorCounts.entries()).sort((a, b) => b[1] - a[1]);
        const betas = rows.map(r => r.beta).filter((x): x is number => typeof x === 'number');
        const betaBuckets = [
          { label: '< 0.7 defensive', test: (b: number) => b < 0.7, color: '#10B981' },
          { label: '0.7–1.0', test: (b: number) => b >= 0.7 && b < 1.0, color: '#22D3EE' },
          { label: '1.0–1.3', test: (b: number) => b >= 1.0 && b < 1.3, color: '#3B82F6' },
          { label: '1.3–2.0', test: (b: number) => b >= 1.3 && b < 2.0, color: '#F59E0B' },
          { label: '≥ 2.0 high-vol', test: (b: number) => b >= 2.0, color: '#EF4444' },
        ].map(b => ({ ...b, count: betas.filter(b.test).length }));
        return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 12 }}>
            <div style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: COL.cyan, marginBottom: 8, letterSpacing: '0.4px' }}>🧭 SECTOR MIX ({sectorList.length} groups)</div>
              {sectorList.map(([sec, n]) => (
                <div key={sec} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, padding: '4px 0', fontSize: 11, borderTop: `1px solid ${COL.line}` }}>
                  <span style={{ color: COL.txt }}>{sec}</span>
                  <span style={{ color: COL.muted, fontVariantNumeric: 'tabular-nums' }}>{n} ({Math.round(n / rows.length * 100)}%)</span>
                </div>
              ))}
            </div>
            <div style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: COL.cyan, marginBottom: 8, letterSpacing: '0.4px' }}>📈 BETA DISTRIBUTION</div>
              {betaBuckets.map(b => (
                <div key={b.label} style={{ display: 'grid', gridTemplateColumns: '140px 1fr auto', gap: 8, padding: '4px 0', fontSize: 11, borderTop: `1px solid ${COL.line}`, alignItems: 'center' }}>
                  <span style={{ color: b.color, fontWeight: 700 }}>{b.label}</span>
                  <div style={{ position: 'relative', height: 8, background: COL.panel, borderRadius: 2, overflow: 'hidden' }}>
                    <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.max(2, (b.count / Math.max(1, betas.length)) * 100)}%`, background: b.color }} />
                  </div>
                  <span style={{ color: b.color, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{b.count}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Main table */}
      <div style={{ background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, overflowX: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: `1px solid ${COL.line}` }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: COL.cyan, letterSpacing: '0.4px' }}>🇺🇸 USA Holdings — sortable</div>
          <button onClick={onClear} style={{ ...drop, color: COL.red, borderColor: '#EF444460', background: '#EF444411' }}>✕ Clear all</button>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: COL.panel }}>
              <th style={headerCell}>TICKER</th>
              <th style={headerCell}>COMPANY</th>
              <th style={headerCell}>SECTOR</th>
              <th style={headerCell as any} onClick={() => setSort('mcapB')}>MCAP $B{arrow('mcapB')}<BasisTag b={B.mcapB} /></th>
              <th style={headerCell as any} onClick={() => setSort('r40')}>R40{arrow('r40')}<BasisTag b={B.r40} /></th>
              <th style={headerCell as any} onClick={() => setSort('rsRating')}>RS{arrow('rsRating')}<BasisTag b={B.rsRating} /></th>
              <th style={headerCell as any} onClick={() => setSort('revAnn')}>REV YOY{arrow('revAnn')}<BasisTag b={B.revAnn} /></th>
              <th style={headerCell as any} onClick={() => setSort('fcfMargin')}>FCF M{arrow('fcfMargin')}<BasisTag b={B.fcfMargin} /></th>
              <th style={headerCell as any} onClick={() => setSort('ebitdaMargin')}>EBITDA M{arrow('ebitdaMargin')}<BasisTag b={B.ebitdaMargin} /></th>
              <th style={headerCell as any} onClick={() => setSort('opLev')} title="Operating Leverage = EPS growth ÷ Revenue growth (YoY). >1 = margins expanding (positive op-lev). >2 = strong.">OP LEV{arrow('opLev')}<BasisTag b={B.opLev} /></th>
              <th style={headerCell as any} onClick={() => setSort('roic')}>ROIC{arrow('roic')}<BasisTag b={B.roic} /></th>
              <th style={headerCell as any} onClick={() => setSort('fwdPe')}>FWD P/E{arrow('fwdPe')}<BasisTag b={B.fwdPe} /></th>
              <th style={headerCell as any} onClick={() => setSort('pegTtm')}>PEG{arrow('pegTtm')}<BasisTag b={B.pegTtm} /></th>
              <th style={headerCell as any} onClick={() => setSort('targetUpside')}>UPSIDE{arrow('targetUpside')}<BasisTag b={B.targetUpside} /></th>
              <th style={headerCell as any} onClick={() => setSort('beta')}>BETA{arrow('beta')}<BasisTag b={B.beta} /></th>
              <th style={headerCell as any} onClick={() => setSort('piotroski')}>PIO{arrow('piotroski')}<BasisTag b={B.piotroski} /></th>
              <th style={headerCell}>✕</th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((r) => (
              <tr key={r.symbol}>
                <td style={{ ...cell, fontWeight: 800, color: COL.cyan }}>{r.symbol}{(r.raw as any)._origin && ORIGIN_CHIP[(r.raw as any)._origin as keyof typeof ORIGIN_CHIP] ? <span title={`${ORIGIN_CHIP[(r.raw as any)._origin as keyof typeof ORIGIN_CHIP].label}${(r.raw as any)._blank ? ` — ${(r.raw as any)._blank}` : ''}`} style={{ marginLeft: 4, fontSize: 10.5 }}>{ORIGIN_CHIP[(r.raw as any)._origin as keyof typeof ORIGIN_CHIP].icon}</span> : null}</td>
                <td style={{ ...cell, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.company}</td>
                <td style={{ ...cell, color: COL.muted, fontSize: 10 }}>{r.sector}</td>
                <td style={cell}>{r.mcapB?.toLocaleString() ?? '—'}</td>
                <td style={{ ...cell, color: typeof r.r40 === 'number' ? colorR40(r.r40) : COL.muted, fontWeight: 800 }}>{r.r40 ?? '—'}</td>
                <td style={{ ...cell, color: typeof r.rsRating === 'number' ? colorRs(r.rsRating) : COL.muted, fontWeight: 800 }}>{r.rsRating ?? '—'}</td>
                <td style={cell}>{r.revAnn !== undefined ? `${r.revAnn.toFixed(0)}%` : '—'}</td>
                <td style={cell}>{r.fcfMargin !== undefined ? `${r.fcfMargin.toFixed(0)}%` : '—'}</td>
                <td style={cell}>{r.ebitdaMargin !== undefined ? `${r.ebitdaMargin.toFixed(0)}%` : '—'}</td>
                <td style={{ ...cell, color: typeof r.opLev === 'number' ? (r.opLev >= 2 ? '#10B981' : r.opLev >= 1.5 ? '#22C55E' : r.opLev >= 1 ? '#84CC16' : r.opLev > 0 ? '#F59E0B' : '#EF4444') : COL.muted, fontWeight: 800 }} title={r.opLev !== undefined ? `EPS YoY ${r.epsGrowth?.toFixed(0) ?? '—'}% ÷ Rev YoY ${r.revAnn?.toFixed(0) ?? '—'}%` : 'needs rev YoY ≥2% + EPS YoY'}>{r.opLev !== undefined ? `${r.opLev.toFixed(1)}×` : '—'}</td>
                <td style={cell}>{r.roic !== undefined ? `${r.roic.toFixed(0)}%` : '—'}</td>
                <td style={cell}>{r.fwdPe !== undefined ? `${r.fwdPe.toFixed(0)}×` : '—'}</td>
                <td style={cell}>{r.pegTtm !== undefined ? r.pegTtm.toFixed(2) : '—'}</td>
                <td style={{ ...cell, color: typeof r.targetUpside === 'number' ? (r.targetUpside >= 20 ? '#10B981' : r.targetUpside >= 0 ? '#22D3EE' : '#EF4444') : COL.muted, fontWeight: 700 }}>
                  {r.targetUpside !== undefined ? `${r.targetUpside >= 0 ? '↑' : '↓'} ${Math.abs(r.targetUpside)}%` : '—'}
                </td>
                <td style={{ ...cell, color: typeof r.beta === 'number' ? (r.beta >= 2 ? '#EF4444' : r.beta >= 1.3 ? '#F59E0B' : '#10B981') : COL.muted }}>
                  {r.beta !== undefined ? r.beta.toFixed(1) : '—'}
                </td>
                <td style={{ ...cell, color: typeof r.piotroski === 'number' ? (r.piotroski >= 7 ? '#10B981' : r.piotroski >= 5 ? '#22D3EE' : '#F59E0B') : COL.muted, fontWeight: 700 }}>
                  {r.piotroski ?? '—'}
                </td>
                <td style={cell}>
                  <button onClick={() => onRemove(rowKey(r.raw))} style={{ background: 'transparent', border: 'none', color: COL.muted, cursor: 'pointer', fontSize: 14 }}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 10, color: COL.dim, textAlign: 'center', marginTop: 6 }}>
        TradingView USA fundamentals · all metrics computed in-browser. R40 = revenue growth + FCF margin · RS = O&apos;Neil-style 1-99 from 3M/6M/1Y composite · Upside = vs analyst 1-year target · PEG = trailing. Basis tags: REPORTED = latest quarter · TTM = last 12 months · FY = last full year · EST = analyst forward · DERIVED = mixes bases · PRICE = market data. &quot;Combines bases&quot; under a name means its signs come from different periods.
      </div>
    </div>
  );
}

// ============================================================================
function Dashboard({ data, onRemove, onAdd, onClear }: { data: Row[]; onRemove: (key: string) => void; onAdd: (raw: string) => void; onClear: () => void }) {
  const [addVal, setAddVal] = useState('');
  const col = useCallback((k: string) => data.map((d) => num(d[k])), [data]);
  const name = (d: Row) => d['Name'] || '';
  const nse = (d: Row) => d['NSE Code'] || d['BSE Code'] || '';

  // Conviction bench overlay — rows whose ticker is on the bench get a 🏆 chip.
  const [benchSet, setBenchSet] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const refresh = () => {
      try { setBenchSet(getConvictionTickers()); }
      catch { setBenchSet(new Set()); }
    };
    refresh();
    window.addEventListener('conviction-beats:updated', refresh);
    return () => window.removeEventListener('conviction-beats:updated', refresh);
  }, []);
  const onBenchRow = useCallback((d: Row) => {
    const t = (d['NSE Code'] || d['BSE Code'] || d['Symbol'] || d['Ticker'] || '').trim().toUpperCase();
    return !!t && benchSet.has(t);
  }, [benchSet]);
  const BenchChip = ({ d }: { d: Row }) => {
    // zzz799 — the row's own origin (Portfolio Book / Conviction Beats) when the analyzer built the list.
    const o = (d as any)._origin as keyof typeof ORIGIN_CHIP | undefined;
    if (o && ORIGIN_CHIP[o]) {
      return <span title={`${ORIGIN_CHIP[o].label}${(d as any)._blank ? ` — ${(d as any)._blank}` : ''}`} style={{ marginLeft: 5, fontSize: 10.5 }}>{ORIGIN_CHIP[o].icon}{(d as any)._blank ? <span style={{ color: COL.amber, fontSize: 10 }}> · no figures yet</span> : null}</span>;
    }
    return onBenchRow(d)
      ? <span title="On your conviction bench" style={{ marginLeft: 5, fontSize: 10.5 }}>🏆</span>
      : null;
  };

  // zzz107 — Live CMP overlay. Screener CSV "Current Price" is a daily
  // snapshot (whatever screener.in had when the GH Action ran). The DMA
  // tables below were therefore off by 0.5–3% vs the actual live print,
  // and intraday could be off much more. Fix: fetch live NSE quotes once
  // when data loads, build a Map<NSE_CODE, price>, prefer live over CSV.
  // Falls back to CSV value when the symbol isn't in /api/market/quotes
  // (e.g. BSE-only tickers like 523850).
  const [liveCmp, setLiveCmp] = useState<Map<string, number>>(new Map());
  const [liveCmpAt, setLiveCmpAt] = useState<string>('');
  useEffect(() => {
    if (!data.length) return;
    const ctrl=new AbortController();
    const refresh=async()=>{
      try{
        const j:any=await sharedFetchJson('/api/market/quotes?market=india&fields=ticker,price,staleEOD',50_000,AbortSignal.any([ctrl.signal,AbortSignal.timeout(25000)]));
        if(ctrl.signal.aborted)return;
        if(!Array.isArray(j?.stocks))throw Error();
        const m=new Map<string,number>();
        for(const row of j.stocks)if(typeof row?.ticker==='string'&&Number.isFinite(row.price)&&row.price>0&&!row.staleEOD)
          m.set(row.ticker.trim().toUpperCase(),row.price);
        setLiveCmp(m);
        setLiveCmpAt(m.size?(typeof j.updatedAt==='string'?j.updatedAt:new Date().toISOString()):'');
      }catch{if(!ctrl.signal.aborted){setLiveCmp(new Map());setLiveCmpAt('');}}
    };
    const stop=pollWhenVisible(()=>void refresh(),120000,{runImmediately:true,jitterMs:0});
    return ()=>{ctrl.abort();stop();};
  }, [data.length]);
  const cmp = useCallback((d: Row): number => {
    const k = (d['NSE Code'] || d['BSE Code'] || '').trim().toUpperCase();
    if (k) {
      const v = liveCmp.get(k);
      if (typeof v === 'number' && !isNaN(v)) return v;
    }
    return num(d['Current Price']);
  }, [liveCmp]);
  const isLive = useCallback((d: Row): boolean => {
    const k = (d['NSE Code'] || d['BSE Code'] || '').trim().toUpperCase();
    return !!k && liveCmp.has(k);
  }, [liveCmp]);

  const kpiDefs: [string, string, string][] = [
    ['Sales growth', 'Sales growth', '%'],   // zzz883/zzz904: Screener's "Sales growth" compares the last two full years (FY tag), not TTM
    ['Profit growth', 'Profit growth', '%'],
    ['YOY Quarterly sales growth', 'Sales gr (YoY Qtr)', '%'],
    ['YOY Quarterly profit growth', 'Profit gr (YoY Qtr)', '%'],
    ['Sales growth 3Years', 'Sales CAGR 3Y', '%'],
    ['Profit growth 3Years', 'Profit CAGR 3Y', '%'],
    ['Return on capital employed', 'ROCE', '%'],
    ['Return on invested capital', 'ROIC', '%'],
    ['OPM', 'Operating margin', '%'],
    ['Return over 1year', '1-Year return', '%'],
    ['Price to Earning', 'P/E', 'x'],
    ['PEG Ratio', 'PEG', 'x'],
    ['Debt to equity', 'Debt / Equity', 'x'],
    ['Promoter holding', 'Promoter holding', '%'],
  ];

  // zzz125 — Operating Leverage for India = Profit growth ÷ Sales growth (both last-full-year YoY on Screener; zzz904 relabelled from 'TTM').
  // >1.0 = margins expanding; >2.0 = strong operating leverage; <1.0 = no leverage.
  // Skip rows where sales growth is < 2% (noisy / mean-reverts).
  const opLevRows = useMemo(() => {
    return data.map((d) => {
      const sg = num(d['Sales growth']);
      const pg = num(d['Profit growth']);
      if (isNaN(sg) || isNaN(pg) || sg < 2) return { ...d, '_OpLev': NaN } as any;
      const v = Math.max(-9.9, Math.min(99.9, Math.round((pg / sg) * 10) / 10));
      return { ...d, '_OpLev': v } as any;
    });
  }, [data]);
  const opLevVals = useMemo(() => opLevRows.map((d: any) => num(d['_OpLev'])).filter((v: number) => !isNaN(v)), [opLevRows]);
  const opLevStat = useMemo(() => stats(opLevVals), [opLevVals]);
  const opLevLeaders = useMemo(() => {
    const v = opLevRows.filter((d: any) => !isNaN(num(d['_OpLev'])));
    v.sort((a: any, b: any) => num(b['_OpLev']) - num(a['_OpLev']));
    return v.slice(0, 10);
  }, [opLevRows]);

  const leaders = (key: string, dir: 'desc' | 'asc', n = 10) => {
    const v = data.filter((d) => !isNaN(num(d[key])));
    v.sort((a, b) => (dir === 'desc' ? num(b[key]) - num(a[key]) : num(a[key]) - num(b[key])));
    return v.slice(0, n);
  };

  // quality compounder score
  const quality = useMemo(() => {
    const z = (key: string) => {
      const s = stats(col(key));
      const arr = col(key).filter((x) => !isNaN(x));
      const sd = Math.sqrt(arr.reduce((a, b) => a + Math.pow(b - s.mean, 2), 0) / Math.max(1, arr.length));
      return (d: Row) => { const v = num(d[key]); return isNaN(v) || sd === 0 ? 0 : (v - s.mean) / sd; };
    };
    const zRoce = z('Return on capital employed'), zP3 = z('Profit growth 3Years'), zS3 = z('Sales growth 3Years'), zOpm = z('OPM'), zDE = z('Debt to equity');
    return data.map((d) => ({ d, q: zRoce(d) * 1.2 + zP3(d) * 1.0 + zS3(d) * 0.8 + zOpm(d) * 0.6 - zDE(d) * 0.8 }))
      .sort((a, b) => b.q - a.q).slice(0, 12);
  }, [data, col]);

  // sector mix
  const sectors = useMemo(() => {
    const m: Record<string, number> = {};
    data.forEach((d) => { const g = d['Industry Group'] || 'Other'; m[g] = (m[g] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [data]);

  // moving-average position — only renders if the file has DMA columns (CMP vs 50/200-DMA)
  const [maMode, setMaMode] = useState<'below' | 'above'>('below');
  const hasMA = useMemo(() => data.some((d) => !isNaN(num(d['DMA 50'])) || !isNaN(num(d['DMA 200']))), [data]);
  const maList = (dmaKey: string, mode: 'below' | 'above') => {
    // zzz107 — use live cmp() for filter + sort so DMA buckets reflect real
    // intraday position vs MA, not the screener-snapshot price.
    const v = data.filter((d) => {
      const c = cmp(d); const dma = num(d[dmaKey]);
      if (isNaN(c) || isNaN(dma)) return false;
      return mode === 'below' ? c < dma : c >= dma;
    });
    v.sort((a, b) => {
      const dma_a = num(a[dmaKey]); const dma_b = num(b[dmaKey]);
      const da = (cmp(a) - dma_a) / dma_a;
      const db = (cmp(b) - dma_b) / dma_b;
      return mode === 'below' ? da - db : db - da; // below: most-below first · above: most-above first
    });
    return v;
  };
  const ma50 = hasMA ? maList('DMA 50', maMode) : [];
  const ma200 = hasMA ? maList('DMA 200', maMode) : [];
  const withMA50 = data.filter((d) => !isNaN(num(d['DMA 50'])) && !isNaN(cmp(d))).length;
  const withMA200 = data.filter((d) => !isNaN(num(d['DMA 200'])) && !isNaN(cmp(d))).length;
  const maOn = maMode === 'below' ? COL.red : COL.green;

  // Fundamental + technical EXIT / REVIEW triggers — institutional deterioration checklist.
  const exitFlags = (d: Row): string[] => {
    const f: string[] = [];
    const pg = num(d['Profit growth']); if (!isNaN(pg) && pg < 0) f.push('Profit shrinking');
    const sg = num(d['Sales growth']); if (!isNaN(sg) && sg < 0) f.push('Sales shrinking');
    const qpg = num(d['YOY Quarterly profit growth']); if (!isNaN(qpg) && qpg < 0) f.push('Qtr profit down YoY');
    const pg3 = num(d['Profit growth 3Years']); if (!isNaN(pg) && !isNaN(pg3) && pg3 > 10 && pg < pg3 * 0.5) f.push('Profit decelerating vs 3Y');
    const opmL = num(d['OPM latest quarter']); const opmY = num(d['OPM last year']); if (!isNaN(opmL) && !isNaN(opmY) && opmL < opmY - 2) f.push('Margin squeeze');
    const de = num(d['Debt to equity']); if (!isNaN(de) && de > 1) f.push('High debt D/E>1');
    const cfo = num(d['CFO to PAT']); if (!isNaN(cfo) && cfo >= 0 && cfo < 0.5) f.push('Weak cash conversion');
    const roce = num(d['Return on capital employed']); if (!isNaN(roce) && roce < 10) f.push('Low ROCE<10');
    const peg = num(d['PEG Ratio']); if (!isNaN(peg) && peg > 2) f.push('Expensive PEG>2');
    const pe = num(d['Price to Earning']); if (!isNaN(pe) && pe > 80) f.push('Rich P/E>80');
    const chp = num(d['Change in promoter holding 3Years']); if (!isNaN(chp) && chp < -2) f.push('Promoter reducing');
    const pl = num(d['Pledged percentage']); if (!isNaN(pl) && pl > 15) f.push('High pledge');
    const c = cmp(d); const dma200 = num(d['DMA 200']); if (!isNaN(c) && !isNaN(dma200) && c < dma200) f.push('Below 200-DMA');
    const dma50 = num(d['DMA 50']); if (!isNaN(c) && !isNaN(dma50) && c < dma50) f.push('Below 50-DMA');
    return f;
  };
  const flagged = data.map((d) => ({ d, flags: exitFlags(d) })).filter((o) => o.flags.length > 0).sort((a, b) => b.flags.length - a.flags.length);

  // Fundamental + technical HOLD / KEEP signals — institutional quality checklist (the inverse of exit triggers).
  const holdFlags = (d: Row): string[] => {
    const f: string[] = [];
    const pg = num(d['Profit growth']); if (!isNaN(pg) && pg > 20) f.push('Profit compounding>20');
    const sg = num(d['Sales growth']); if (!isNaN(sg) && sg > 15) f.push('Sales growth>15');
    const qpg = num(d['YOY Quarterly profit growth']); if (!isNaN(qpg) && qpg > 20) f.push('Qtr profit growth>20');
    const pg3 = num(d['Profit growth 3Years']); if (!isNaN(pg3) && pg3 > 20) f.push('3Y profit compounder');
    const opmL = num(d['OPM latest quarter']); const opmY = num(d['OPM last year']); if (!isNaN(opmL) && !isNaN(opmY) && opmL > opmY + 2) f.push('Margin expanding');
    const de = num(d['Debt to equity']); if (de>=0 && de < 0.3) f.push('Low debt D/E<0.3');
    const cfo = num(d['CFO to PAT']); if (!isNaN(cfo) && cfo >= 0.8) f.push('Strong cash conversion');
    const roce = num(d['Return on capital employed']); if (!isNaN(roce) && roce > 20) f.push('High ROCE>20');
    const peg = num(d['PEG Ratio']); if (!isNaN(peg) && peg > 0 && peg < 1) f.push('Attractive PEG<1');
    const chp = num(d['Change in promoter holding 3Years']); if (!isNaN(chp) && chp > 2) f.push('Promoter increasing');
    const pl = num(d['Pledged percentage']); if (!isNaN(pl) && pl === 0) f.push('Zero pledge');
    const r1 = num(d['Return over 1year']); if (!isNaN(r1) && r1 > 30) f.push('1Y return>30%');
    const c = cmp(d); const dma200 = num(d['DMA 200']); if (!isNaN(c) && !isNaN(dma200) && c > dma200) f.push('Above 200-DMA');
    const dma50 = num(d['DMA 50']); if (!isNaN(c) && !isNaN(dma50) && c > dma50) f.push('Above 50-DMA');
    return f;
  };
  const holders = data.map((d) => ({ d, flags: holdFlags(d) })).filter((o) => o.flags.length >= 2).sort((a, b) => b.flags.length - a.flags.length);

  // Must-hold ∩ flagged — the review queue. Names that clear the strength bar
  // AND trip exit triggers: reuse the two arrays already computed above.
  const holderByKey = new Map(holders.map((o) => [rowKey(o.d), o] as const));
  const conflicts = flagged
    .map((o) => ({ d: o.d, triggers: o.flags, strengths: holderByKey.get(rowKey(o.d))?.flags || [] }))
    .filter((o) => o.strengths.length > 0)
    .sort((a, b) => (b.strengths.length + b.triggers.length) - (a.strengths.length + a.triggers.length));

  // Margin movers — OPM latest quarter vs OPM last year (QoQ-style margin trend).
  const marginMovers = data.map((d) => ({ d, delta: num(d['OPM latest quarter']) - num(d['OPM last year']) })).filter((o) => !isNaN(o.delta));
  const marginUp = marginMovers.filter(m => m.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 15);
  const marginDn = marginMovers.filter(m => m.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 15);
  // PEG re-rating candidates — cheap relative to growth (PEG between 0 and 1, profit growing).
  const cheapGrowth = data.filter((d) => { const p = num(d['PEG Ratio']); const g = num(d['Profit growth']); return !isNaN(p) && p > 0 && p <= 1 && !isNaN(g) && g > 0; })
    .sort((a, b) => num(a['PEG Ratio']) - num(b['PEG Ratio'])).slice(0, 10);
  // Promoter stake change — only true buying (>0) / true reducing (<0); flat 0% excluded.
  const promUp = data.filter((d) => num(d['Change in promoter holding 3Years']) > 0).sort((a, b) => num(b['Change in promoter holding 3Years']) - num(a['Change in promoter holding 3Years'])).slice(0, 10);
  const promDn = data.filter((d) => num(d['Change in promoter holding 3Years']) < 0).sort((a, b) => num(a['Change in promoter holding 3Years']) - num(b['Change in promoter holding 3Years'])).slice(0, 10);

  const MoverTable = ({ rows }: { rows: { d: Row; delta: number }[] }) => (
    <table style={tbl}>
      <thead><tr><th style={thR}></th><th style={thL}>Company</th><th style={thR}>OPM now<BasisTag b={indiaBasis('OPM latest quarter')} /></th><th style={thR}>OPM 1Y<BasisTag b={indiaBasis('OPM last year')} /></th><th style={thR}>Δ pp<BasisTag b={indiaFlagBasis('Margin expanding')} /></th></tr></thead>
      <tbody>
        {rows.map((o, i) => (
          <tr key={i}>
            <td style={tdDim}>{i + 1}</td>
            <td style={tdL}><b>{name(o.d)}</b><span style={nseS}>{nse(o.d)}</span></td>
            <td style={tdR}>{isNaN(num(o.d['OPM latest quarter'])) ? '—' : fmt(num(o.d['OPM latest quarter']), 1) + '%'}</td>
            <td style={tdR}>{isNaN(num(o.d['OPM last year'])) ? '—' : fmt(num(o.d['OPM last year']), 1) + '%'}</td>
            <td style={{ ...tdR, fontWeight: 700, color: pcCol(o.delta) }}>{(o.delta >= 0 ? '+' : '') + fmt(o.delta, 1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  const riskNames=new Set(flagged.map(x=>rowKey(x.d)));
  const clear=holders.filter(x=>!riskNames.has(rowKey(x.d)));
  const measurable=data.filter(d=>Number.isFinite(num(d['Sales growth']))&&Number.isFinite(num(d['Profit growth']))).length;
  const checks=[
    ['Check first',flagged.slice(0,2)],
    ['Strengths and risks',conflicts.filter(x=>!flagged.slice(0,2).some(r=>r.d===x.d)).slice(0,1).map(x=>({d:x.d,flags:[x.triggers[0],x.strengths[0]]}))],
    ['Review strengths',clear.slice(0,2)]
  ] as const;
  const explainFlag=(d:Row,flag:string)=>{
    const col=INDIA_FLAG_COLS[flag]?.[0];
    const v=col?num(d[col]):NaN;
    if(!Number.isFinite(v))return flag;
    const unit=['Debt to equity','Price to Earning','CFO to PAT','PEG Ratio'].includes(col)?'×':col.startsWith('DMA')?'':'%';
    return flag+' · '+fmt(v,1)+unit;
  };
  return (
    <div>
      <section aria-label="Fundamental priorities" style={{border:'1px solid '+COL.line,borderRadius:10,padding:12,marginBottom:12,lineHeight:1.75}}>
        <b>Fundamental review · {flagged.length} with warnings · {conflicts.length} also show strengths</b>
        <div style={{fontSize:12,color:COL.muted}}>Sales and profit growth available for {measurable}/{data.length}. Ranked by checklist count. Missing fields are unassessed.</div>
        {checks.map(([heading,items])=>items.length>0&&<div key={heading} style={{display:'flex',flexWrap:'wrap',columnGap:12}}>
          <strong>{heading}</strong>
          {items.map(({d,flags})=><span key={rowKey(d)}>
            {nse(d)?<a href={'/stock-sheet?market=IN&ticker='+encodeURIComponent(nse(d))} style={{color:COL.cyan}}>{nse(d)} ↗</a>:name(d)} · {flags.slice(0,2).map(f=>explainFlag(d,f)).join(' · ')}
          </span>)}
        </div>)}
      </section>
      {/* Moving averages — below/above 50-DMA & 200-DMA (renders only if file has DMA columns) */}
      {hasMA && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '22px 0 4px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: COL.dim, fontWeight: 700 }}>Moving averages — price vs DMA</div>
            <div style={{ display: 'flex', gap: 4, background: COL.panel2, border: `1px solid ${COL.line}`, borderRadius: 8, padding: 3 }}>
              {(['below', 'above'] as const).map((m) => (
                <button key={m} onClick={() => setMaMode(m)} style={{ padding: '5px 14px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, background: maMode === m ? (m === 'below' ? COL.red : COL.green) : 'transparent', color: maMode === m ? '#fff' : COL.muted }}>{m === 'below' ? '↓ Below MA' : '↑ Above MA'}</button>
              ))}
            </div>
          </div>
          <div style={grid2}>
            <Card title={`${maMode === 'below' ? 'Below' : 'Above'} 50-DMA — ${ma50.length} of ${withMA50}`} dot={maOn} hint={`price ${maMode === 'below' ? 'under' : 'over'} the 50-day moving average`}>
              <MATable rows={ma50} dmaKey="DMA 50" name={name} nse={nse} cmp={cmp} isLive={isLive} liveAt={liveCmpAt} />
            </Card>
            <Card title={`${maMode === 'below' ? 'Below' : 'Above'} 200-DMA — ${ma200.length} of ${withMA200}`} dot={maOn} hint={`price ${maMode === 'below' ? 'under' : 'over'} the 200-day moving average`}>
              <MATable rows={ma200} dmaKey="DMA 200" name={name} nse={nse} cmp={cmp} isLive={isLive} liveAt={liveCmpAt} />
            </Card>
          </div>
        </div>
      )}

      {/* Must hold / keep — fundamental + technical strength */}
      {holders.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '0 0 4px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: COL.dim, fontWeight: 700 }}>Strong on many measures</div>
            <div style={{ fontSize: 11, color: COL.dim }}>{holders.length} of {data.length} names show fundamental or technical strength · ranked by strength count</div>
          </div>
          <Card title={`Strong on many measures — ${holders.length}`} dot={COL.green} hint="more strengths = stronger evidence; the decision stays yours">
            <table style={tbl}>
              <thead><tr>
                <th style={thR}></th><th style={thL}>Company</th><th style={thR}>#</th>
                <th style={thL}>Strengths</th><th style={thR}>Profit gr.<BasisTag b={indiaBasis('Profit growth')} /></th><th style={thR}>Sales gr.<BasisTag b={indiaBasis('Sales growth')} /></th><th style={thR}>ROCE<BasisTag b={indiaBasis('Return on capital employed')} /></th><th style={thR}>D/E<BasisTag b={indiaBasis('Debt to equity')} /></th>
              </tr></thead>
              <tbody>
                {holders.slice(0, 25).map((o, i) => {
                  const tech = (s: string) => s.indexOf('DMA') >= 0;
                  return (
                    <tr key={i}>
                      <td style={tdDim}>{i + 1}</td>
                      <td style={tdL}><b>{name(o.d)}</b><BenchChip d={o.d} /><span style={nseS}>{nse(o.d)}</span></td>
                      <td style={{ ...tdR, fontWeight: 700, color: o.flags.length >= 5 ? COL.green : o.flags.length >= 3 ? COL.cyan : COL.muted }}>{o.flags.length}</td>
                      <td style={{ ...tdL, paddingTop: 7, paddingBottom: 7 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {o.flags.map((fl, k) => (
                            <span key={k} style={{ fontSize: 10.5, fontWeight: 600, padding: '2px 7px', borderRadius: 5, whiteSpace: 'nowrap', color: tech(fl) ? COL.cyan : COL.green, background: tech(fl) ? 'rgba(57,208,216,.12)' : 'rgba(63,185,80,.12)', border: `1px solid ${tech(fl) ? 'rgba(57,208,216,.3)' : 'rgba(63,185,80,.3)'}` }}>{fl}<BasisTag b={indiaFlagBasis(fl)} /></span>
                          ))}
                        </div>
                      </td>
                      <td style={{ ...tdR, color: pcCol(num(o.d['Profit growth'])) }}>{pctStr(num(o.d['Profit growth']))}</td>
                      <td style={{ ...tdR, color: pcCol(num(o.d['Sales growth'])) }}>{pctStr(num(o.d['Sales growth']))}</td>
                      <td style={tdR}>{isNaN(num(o.d['Return on capital employed'])) ? '—' : fmt(num(o.d['Return on capital employed']), 1) + '%'}</td>
                      <td style={tdR}>{isNaN(num(o.d['Debt to equity'])) ? '—' : fmt(num(o.d['Debt to equity']), 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ fontSize: 10.5, color: COL.dim, marginTop: 8, lineHeight: 1.5 }}>
              <span style={{ color: COL.green }}>■</span> fundamental strengths (profit/sales compounding, margin expanding, low debt, strong cash conversion, high ROCE, attractive PEG, promoter adding, zero pledge, strong 1Y return) · <span style={{ color: COL.cyan }}>■</span> technical strengths (above 50/200-DMA). Strengths flag names to <b>hold / accumulate</b> — not automatic buys.
            </div>
          </Card>
        </div>
      )}

      {/* Exit / review triggers — fundamental + technical deterioration */}
      {flagged.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '0 0 4px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: COL.dim, fontWeight: 700 }}>Warning signs — review the thesis</div>
            <div style={{ fontSize: 11, color: COL.dim }}>{flagged.length} of {data.length} names show fundamental or technical deterioration · ranked by trigger count</div>
          </div>
          <Card title={`Names with warning signs — ${flagged.length}`} dot={COL.red} hint="more signs = review sooner; the decision stays yours">
            <table style={tbl}>
              <thead><tr>
                <th style={thR}></th><th style={thL}>Company</th><th style={thR}>#</th>
                <th style={thL}>Triggers</th><th style={thR}>Profit gr.<BasisTag b={indiaBasis('Profit growth')} /></th><th style={thR}>Sales gr.<BasisTag b={indiaBasis('Sales growth')} /></th><th style={thR}>ROCE<BasisTag b={indiaBasis('Return on capital employed')} /></th><th style={thR}>D/E<BasisTag b={indiaBasis('Debt to equity')} /></th>
              </tr></thead>
              <tbody>
                {flagged.slice(0, 25).map((o, i) => {
                  const tech = (s: string) => s.indexOf('DMA') >= 0;
                  return (
                    <tr key={i}>
                      <td style={tdDim}>{i + 1}</td>
                      <td style={tdL}><b>{name(o.d)}</b><BenchChip d={o.d} /><span style={nseS}>{nse(o.d)}</span></td>
                      <td style={{ ...tdR, fontWeight: 700, color: o.flags.length >= 4 ? COL.red : o.flags.length >= 2 ? COL.amber : COL.muted }}>{o.flags.length}</td>
                      <td style={{ ...tdL, paddingTop: 7, paddingBottom: 7 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {o.flags.map((fl, k) => (
                            <span key={k} style={{ fontSize: 10.5, fontWeight: 600, padding: '2px 7px', borderRadius: 5, whiteSpace: 'nowrap', color: tech(fl) ? COL.amber : COL.red, background: tech(fl) ? 'rgba(210,153,34,.12)' : 'rgba(248,81,73,.12)', border: `1px solid ${tech(fl) ? 'rgba(210,153,34,.3)' : 'rgba(248,81,73,.3)'}` }}>{fl}<BasisTag b={indiaFlagBasis(fl)} /></span>
                          ))}
                        </div>
                      </td>
                      <td style={{ ...tdR, color: pcCol(num(o.d['Profit growth'])) }}>{pctStr(num(o.d['Profit growth']))}</td>
                      <td style={{ ...tdR, color: pcCol(num(o.d['Sales growth'])) }}>{pctStr(num(o.d['Sales growth']))}</td>
                      <td style={tdR}>{isNaN(num(o.d['Return on capital employed'])) ? '—' : fmt(num(o.d['Return on capital employed']), 1) + '%'}</td>
                      <td style={tdR}>{isNaN(num(o.d['Debt to equity'])) ? '—' : fmt(num(o.d['Debt to equity']), 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ fontSize: 10.5, color: COL.dim, marginTop: 8, lineHeight: 1.5 }}>
              <span style={{ color: COL.red }}>■</span> fundamental triggers (profit/sales shrinking, margin squeeze, high debt, weak cash conversion, low ROCE, rich valuation, promoter selling, pledge) · <span style={{ color: COL.amber }}>■</span> technical triggers (below 50/200-DMA). Triggers flag names to <b>review</b> — not automatic sells.
            </div>
          </Card>
        </div>
      )}

      {/* Must-hold ∩ flagged — conflict / review queue */}
      {holders.length > 0 && flagged.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '0 0 4px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: COL.dim, fontWeight: 700 }}>Must-hold ∩ flagged — review queue</div>
            <div style={{ fontSize: 11, color: COL.dim }}>{conflicts.length} name{conflicts.length === 1 ? '' : 's'} clear the strength bar yet also trip exit triggers · reconcile before acting</div>
          </div>
          <Card title={`Conflicts — ${conflicts.length} on both lists`} dot={COL.amber} hint="strong fundamentals + active exit triggers = decide, don't drift">
            {conflicts.length === 0 ? (
              <div style={{ color: COL.green, fontSize: 12, fontWeight: 600, padding: '4px 2px' }}>No conflicts — clean book.</div>
            ) : (
              <table style={tbl}>
                <thead><tr>
                  <th style={thR}></th><th style={thL}>Company</th><th style={thL}>Strengths</th><th style={thL}>Triggers</th>
                </tr></thead>
                <tbody>
                  {conflicts.slice(0, 25).map((o, i) => {
                    const tech = (s: string) => s.indexOf('DMA') >= 0;
                    return (
                      <tr key={i}>
                        <td style={tdDim}>{i + 1}</td>
                        <td style={tdL}><b>{name(o.d)}</b><BenchChip d={o.d} /><span style={nseS}>{nse(o.d)}</span></td>
                        <td style={{ ...tdL, paddingTop: 7, paddingBottom: 7 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {o.strengths.map((fl, k) => (
                              <span key={k} style={{ fontSize: 10.5, fontWeight: 600, padding: '2px 7px', borderRadius: 5, whiteSpace: 'nowrap', color: tech(fl) ? COL.cyan : COL.green, background: tech(fl) ? 'rgba(57,208,216,.12)' : 'rgba(63,185,80,.12)', border: `1px solid ${tech(fl) ? 'rgba(57,208,216,.3)' : 'rgba(63,185,80,.3)'}` }}>{fl}<BasisTag b={indiaFlagBasis(fl)} /></span>
                            ))}
                          </div>
                        </td>
                        <td style={{ ...tdL, paddingTop: 7, paddingBottom: 7 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {o.triggers.map((fl, k) => (
                              <span key={k} style={{ fontSize: 10.5, fontWeight: 600, padding: '2px 7px', borderRadius: 5, whiteSpace: 'nowrap', color: tech(fl) ? COL.amber : COL.red, background: tech(fl) ? 'rgba(210,153,34,.12)' : 'rgba(248,81,73,.12)', border: `1px solid ${tech(fl) ? 'rgba(210,153,34,.3)' : 'rgba(248,81,73,.3)'}` }}>{fl}<BasisTag b={indiaFlagBasis(fl)} /></span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}

      {/* Quality + ROCE */}
      <div style={grid2}>
        <Card title="Quality compounders" dot={COL.violet} hint="ROCE + 3Y growth + margins − leverage">
          <table style={tbl}>
            <thead><tr><th style={thR}></th><th style={thL}>Company</th><th style={thR}>Score<BasisTag b={combineBases(['Return on capital employed', 'Profit growth 3Years', 'Sales growth 3Years', 'OPM', 'Debt to equity'].map(indiaBasis))} /></th><th style={thR}>ROCE<BasisTag b={indiaBasis('Return on capital employed')} /></th><th style={thR}>Profit 3Y<BasisTag b={indiaBasis('Profit growth 3Years')} /></th><th style={thR}>D/E<BasisTag b={indiaBasis('Debt to equity')} /></th></tr></thead>
            <tbody>
              {quality.map((o, i) => (
                <tr key={i}>
                  <td style={tdDim}>{i + 1}</td>
                  <td style={tdL}><b>{name(o.d)}</b><span style={nseS}>{nse(o.d)}</span></td>
                  <td style={{ ...tdR, color: COL.blue, fontWeight: 700 }}>{fmt(o.q, 2)}</td>
                  <td style={tdR}>{fmt(num(o.d['Return on capital employed']), 1)}%</td>
                  <td style={{ ...tdR, color: pcCol(num(o.d['Profit growth 3Years'])) }}>{pctStr(num(o.d['Profit growth 3Years']))}</td>
                  <td style={tdR}>{fmt(num(o.d['Debt to equity']), 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Top 10 — Return on capital employed" dot={COL.amber} hint="capital efficiency">
          <LeaderTable rows={leaders('Return on capital employed', 'desc')} valKey="Return on capital employed" unit="%" name={name} nse={nse}
            extra={[['Profit growth', 'Profit gr.', '%'], ['Debt to equity', 'D/E', 'x']]} />
        </Card>
      </div>

      {/* Margin trend — OPM latest quarter vs last year */}
      <div style={grid2}>
        <Card title="Top 15 — Margin expansion" dot={COL.green} hint="OPM latest qtr − OPM last year (pp)">
          <MoverTable rows={marginUp} />
        </Card>
        <Card title="Top 15 — Margin compression" dot={COL.red} hint="OPM squeeze vs last year (pp)">
          <MoverTable rows={marginDn} />
        </Card>
      </div>

      {/* Promoter conviction — change in promoter holding over 3 years */}
      <div style={grid2}>
        <Card title={`Promoter buying — 3Y change (${promUp.length})`} dot={COL.green} hint="rising promoter stake (skin in the game)">
          <LeaderTable rows={promUp} valKey="Change in promoter holding 3Years" unit="%" name={name} nse={nse}
            extra={[['Promoter holding', 'Holding', '%'], ['Pledged percentage', 'Pledge', '%']]} />
        </Card>
        <Card title={`Promoter reducing — 3Y change (${promDn.length})`} dot={COL.red} hint="falling promoter stake — watch">
          <LeaderTable rows={promDn} valKey="Change in promoter holding 3Years" unit="%" name={name} nse={nse}
            extra={[['Promoter holding', 'Holding', '%'], ['Pledged percentage', 'Pledge', '%']]} />
        </Card>
      </div>

      {/* zzz388 — full sortable India holdings table with promoter-trend arrows */}
      <IndiaHoldingsTable rows={data} name={name} nse={nse} />

      {/* KPI strip */}
      <SecTitle>Watchlist averages &amp; medians</SecTitle>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(176px,1fr))', gap: 10 }}>
        {kpiDefs.map(([k, lab, u]) => {
          const s = stats(col(k));
          const unit = u === '%' ? '%' : u === 'x' ? 'x' : '';
          const head = s.trimmed;
          const cls = u === '%' ? (isNaN(head) ? COL.txt : head >= 0 ? COL.green : COL.red) : COL.blue;
          return (
            <div key={k} style={kpiCard}>
              <div style={{ fontSize: 10.5, letterSpacing: .4, textTransform: 'uppercase', color: COL.muted, marginBottom: 7, fontWeight: 600 }}>
                {lab}<BasisTag b={indiaBasis(k)} /><span style={{ color: COL.dim, fontWeight: 500 }}> · avg</span>
              </div>
              <div style={{ fontSize: 23, fontWeight: 700, color: cls }}>{isNaN(head) ? '—' : fmt(head, 1) + unit}</div>
              <div style={{ fontSize: 11, color: COL.dim, marginTop: 4 }}>median <b style={{ color: COL.muted }}>{isNaN(s.median) ? '—' : fmt(s.median, 1) + unit}</b> · n={s.n}</div>
            </div>
          );
        })}
        {/* zzz125 — Operating Leverage KPI card (computed: profit growth ÷ sales growth) */}
        <div style={{ ...kpiCard, border: '1px solid #84CC1640' }} title={`Operating Leverage = Profit growth ÷ Sales growth (both ${indiaBasis('Sales growth').label} YoY). >1 = margins expanding · >2 = strong`}>
          <div style={{ fontSize: 10.5, letterSpacing: .4, textTransform: 'uppercase', color: '#84CC16', marginBottom: 7, fontWeight: 700 }}>
            ⚡ Op Leverage<BasisTag b={indiaBasis('_OpLev')} /><span style={{ color: COL.dim, fontWeight: 500 }}> · avg</span>
          </div>
          <div style={{ fontSize: 23, fontWeight: 700, color: isNaN(opLevStat.trimmed) ? COL.txt : opLevStat.trimmed >= 1.5 ? '#10B981' : opLevStat.trimmed >= 1 ? '#84CC16' : opLevStat.trimmed > 0 ? '#F59E0B' : '#EF4444' }}>{isNaN(opLevStat.trimmed) ? '—' : `${fmt(opLevStat.trimmed, 1)}×`}</div>
          <div style={{ fontSize: 11, color: COL.dim, marginTop: 4 }}>median <b style={{ color: COL.muted }}>{isNaN(opLevStat.median) ? '—' : `${fmt(opLevStat.median, 1)}×`}</b> · n={opLevStat.n}</div>
        </div>
      </div>

      {/* Market Cap leaders (Top 15 / Bottom 15) */}
      <div style={grid2}>
        <Card title="Top 15 — Largest Market Cap">
          <LeaderTable rows={leaders('Market Capitalization', 'desc', 15)} valKey="Market Capitalization" unit=" Cr" name={name} nse={nse} />
        </Card>
        <Card title="Bottom 15 — Smallest Market Cap">
          <LeaderTable rows={leaders('Market Capitalization', 'asc', 15)} valKey="Market Capitalization" unit=" Cr" name={name} nse={nse} />
        </Card>
      </div>

      {/* Sales growth leaders */}
      <div style={grid2}>
        <Card title={`Top 10 — Sales growth (${indiaBasis('Sales growth').label})`} dot={COL.green} hint="highest revenue momentum">
          <LeaderTable rows={leaders('Sales growth', 'desc')} valKey="Sales growth" unit="%" name={name} nse={nse} />
        </Card>
        <Card title={`Bottom 10 — Sales growth (${indiaBasis('Sales growth').label})`} dot={COL.red} hint="weakest / shrinking">
          <LeaderTable rows={leaders('Sales growth', 'asc')} valKey="Sales growth" unit="%" name={name} nse={nse} />
        </Card>
      </div>

      {/* Profit growth leaders */}
      <div style={grid2}>
        <Card title={`Top 10 — Profit growth (${indiaBasis('Profit growth').label})`} dot={COL.green} hint="highest earnings momentum">
          <LeaderTable rows={leaders('Profit growth', 'desc')} valKey="Profit growth" unit="%" name={name} nse={nse} />
        </Card>
        <Card title={`Bottom 10 — Profit growth (${indiaBasis('Profit growth').label})`} dot={COL.red} hint="earnings under pressure">
          <LeaderTable rows={leaders('Profit growth', 'asc')} valKey="Profit growth" unit="%" name={name} nse={nse} />
        </Card>
      </div>

      {/* zzz125 — Operating Leverage leaders (profit growth ÷ sales growth) */}
      <div style={grid2}>
        <Card title="⚡ Top 10 — Operating Leverage" dot="#84CC16" hint="profit growth ÷ sales growth · >1× = margins expanding">
          <LeaderTable rows={opLevLeaders} valKey="_OpLev" unit="x" name={name} nse={nse} />
        </Card>
        <Card title="Operating Leverage — How it works" dot="#84CC16">
          <div style={{ padding: 12, fontSize: 13, color: COL.muted, lineHeight: 1.55 }}>
            <div style={{ marginBottom: 8 }}><b style={{ color: '#84CC16' }}>Formula:</b> Profit growth % ÷ Sales growth % (both {indiaBasis('Sales growth').label} YoY — Screener&apos;s growth columns compare the last two full years)</div>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li><b style={{ color: '#10B981' }}>≥ 2.0×</b> — strong operating leverage, margins expanding fast</li>
              <li><b style={{ color: '#84CC16' }}>1.0–2.0×</b> — positive leverage, fixed-cost absorption working</li>
              <li><b style={{ color: '#F59E0B' }}>0–1.0×</b> — no leverage, growth without margin pickup</li>
              <li><b style={{ color: '#EF4444' }}>negative</b> — profit falling even as revenue grows (margin erosion)</li>
            </ul>
            <div style={{ marginTop: 10, fontSize: 12, color: COL.dim }}>Rows with sales growth &lt; 2% are excluded (noisy / mean-reverts).</div>
          </div>
        </Card>
      </div>

      {/* Quarterly momentum — YoY quarterly growth (most recent quarter vs year-ago quarter) */}
      <div style={grid2}>
        <Card title="Top 10 — Sales growth (YoY Qtr)" dot={COL.green} hint="latest-quarter revenue acceleration">
          <LeaderTable rows={leaders('YOY Quarterly sales growth', 'desc')} valKey="YOY Quarterly sales growth" unit="%" name={name} nse={nse}
            extra={[['Sales growth', '1Y', '%']]} />
        </Card>
        <Card title="Top 10 — Profit growth (YoY Qtr)" dot={COL.green} hint="latest-quarter earnings acceleration">
          <LeaderTable rows={leaders('YOY Quarterly profit growth', 'desc')} valKey="YOY Quarterly profit growth" unit="%" name={name} nse={nse}
            extra={[['Profit growth', '1Y', '%']]} />
        </Card>
      </div>

      {/* Quarterly momentum — decelerating / contracting */}
      <div style={grid2}>
        <Card title="Bottom 10 — Sales growth (YoY Qtr)" dot={COL.red} hint="latest-quarter revenue weakest">
          <LeaderTable rows={leaders('YOY Quarterly sales growth', 'asc')} valKey="YOY Quarterly sales growth" unit="%" name={name} nse={nse}
            extra={[['Sales growth', '1Y', '%']]} />
        </Card>
        <Card title="Bottom 10 — Profit growth (YoY Qtr)" dot={COL.red} hint="latest-quarter earnings weakest">
          <LeaderTable rows={leaders('YOY Quarterly profit growth', 'asc')} valKey="YOY Quarterly profit growth" unit="%" name={name} nse={nse}
            extra={[['Profit growth', '1Y', '%']]} />
        </Card>
      </div>

      {/* Valuation — value vs expensive */}
      <div style={grid2}>
        <Card title={`Re-rating value — PEG ≤ 1 with growth (${cheapGrowth.length})`} dot={COL.violet} hint="cheap relative to earnings growth">
          <LeaderTable rows={cheapGrowth} valKey="PEG Ratio" unit="x" name={name} nse={nse}
            extra={[['Profit growth', 'Profit gr.', '%'], ['Price to Earning', 'P/E', 'x']]} />
        </Card>
        <Card title="Top 10 — Richest P/E" dot={COL.amber} hint="priciest on earnings — valuation risk">
          <LeaderTable rows={leaders('Price to Earning', 'desc')} valKey="Price to Earning" unit="x" name={name} nse={nse}
            extra={[['Profit growth', 'Profit gr.', '%'], ['PEG Ratio', 'PEG', 'x']]} />
        </Card>
      </div>

      {/* 1Y return + sector */}
      <div style={grid2}>
        <Card title="Top 10 — 1-Year return" dot={COL.blue} hint="price performance">
          <LeaderTable rows={leaders('Return over 1year', 'desc')} valKey="Return over 1year" unit="%" name={name} nse={nse}
            extra={[['Profit growth', 'Profit gr.', '%'], ['Price to Earning', 'PE', 'x']]} />
        </Card>
        <Card title="Sector mix" dot={COL.cyan} hint={`${sectors.length} industry groups`}>
          <Bars items={sectors.slice(0, 12).map(([k, v]) => [k, v])} total={data.length} color={COL.cyan} />
        </Card>
      </div>

      {/* Histograms */}
      <div style={grid2}>
        <Card title={`Distribution — Sales growth (${indiaBasis('Sales growth').label})`} dot={COL.green}>
          <Histogram values={col('Sales growth')} color={COL.green} unit="Sales gr %" />
        </Card>
        <Card title={`Distribution — Profit growth (${indiaBasis('Profit growth').label})`} dot={COL.violet}>
          <Histogram values={col('Profit growth')} color={COL.violet} unit="Profit gr %" />
        </Card>
      </div>

      {/* Manage list — remove individual companies */}
      <div style={{ marginTop: 16 }}>
        <Card title={`Manage list — ${data.length} stocks`} dot={COL.dim} hint="add tickers · clear all · click ✕ to remove one">
          <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            <input
              value={addVal}
              onChange={(e) => setAddVal(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { onAdd(addVal); setAddVal(''); } }}
              placeholder="Add tickers — e.g. INFY, TCS, RELIANCE (Enter to add)"
              style={{ flex: 1, minWidth: 260, background: COL.panel2, border: `1px solid ${COL.line2}`, borderRadius: 8, padding: '8px 12px', color: COL.txt, fontSize: 12.5, outline: 'none' }}
            />
            <button
              onClick={() => { onAdd(addVal); setAddVal(''); }}
              style={{ background: COL.green, border: 'none', borderRadius: 8, padding: '8px 18px', color: '#0a0e14', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
            >+ Add</button>
            <button
              onClick={() => { if (confirm('Clear all ' + data.length + ' stocks from this list? Upload again to repopulate.')) onClear(); }}
              style={{ background: 'transparent', border: '1px solid ' + COL.red, borderRadius: 8, padding: '8px 18px', color: COL.red, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
            >✕ Clear all</button>
          </div>
          <div style={{ fontSize: 10.5, color: COL.dim, marginBottom: 10 }}>New tickers are added as placeholders — upload a Screener.in CSV with the same code to fill in their metrics.</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 240, overflowY: 'auto' }}>
            {data.map((d, i) => {
              const noData = isNaN(num(d['Sales growth'])) && isNaN(num(d['Profit growth'])) && isNaN(num(d['Current Price'])) && isNaN(num(d['Return on capital employed']));
              return (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: COL.panel2, border: `1px solid ${noData ? COL.amber : COL.line}`, borderRadius: 6, padding: '3px 4px 3px 9px', fontSize: 11.5 }}>
                <span style={{ color: COL.txt }}>{d['NSE Code'] || d['BSE Code'] || d['Name'] || '?'}</span>
                {noData ? <span title="No data yet — upload a Screener.in CSV with this code to fill metrics" style={{ color: COL.amber, fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: .3 }}>no data</span> : null}
                <button onClick={() => onRemove(rowKey(d))} title="Remove" style={{ background: 'none', border: 'none', color: COL.red, cursor: 'pointer', fontSize: 13, lineHeight: 1, padding: '0 3px' }}>✕</button>
              </span>
              );
            })}
          </div>
        </Card>
      </div>

      <div style={{ marginTop: 28, color: COL.dim, fontSize: 11, borderTop: `1px solid ${COL.line}`, paddingTop: 14 }}>
        All metrics computed in-browser from the loaded file. Headline “avg” is a trimmed mean (extreme top/bottom 5% removed); raw median shown alongside. Quadrant clamps extreme outliers to the axis edge. Blanks excluded.
      </div>
    </div>
  );
}

// ---- small components ----
function SecTitle({ children }: { children: any }) {
  return <div style={{ fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: COL.dim, margin: '22px 0 10px', fontWeight: 700 }}>{children}</div>;
}
function Card({ title, dot, hint, children }: { title: string; dot?: string; hint?: string; children: any }) {
  return (
    <div style={{ background: COL.panel, border: `1px solid ${COL.line}`, borderRadius: 10, padding: 14, marginTop: 16 }}>
      <h3 style={{ margin: '0 0 10px', fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ width: 8, height: 8, borderRadius: 2, background: dot, display: 'inline-block' }} />
        {title}
        {hint ? <span style={{ marginLeft: 'auto', fontSize: 10.5, color: COL.dim, fontWeight: 500 }}>{hint}</span> : null}
      </h3>
      {children}
    </div>
  );
}
function pcCol(n: number) { return isNaN(n) ? COL.muted : n >= 0 ? COL.green : COL.red; }
function pctStr(n: number) { return isNaN(n) ? '—' : (n >= 0 ? '+' : '') + fmt(n, 1) + '%'; }

function LeaderTable({ rows, valKey, unit, name, nse, extra }: {
  rows: Row[]; valKey: string; unit: string; name: (d: Row) => string; nse: (d: Row) => string;
  extra?: [string, string, string][];
}) {
  const ex = extra || [['Return on capital employed', 'ROCE', '%'], ['Price to Earning', 'PE', 'x']];
  return (
    <table style={tbl}>
      <thead>
        <tr>
          <th style={thR}></th><th style={thL}>Company</th><th style={thR}>{unit === 'x' ? 'Value (x)' : unit === '%' ? 'Value %' : 'Value (' + unit.trim() + ')'}<BasisTag b={indiaBasis(valKey)} /></th>
          {ex.map((e, i) => <th key={i} style={thR}>{e[1]}<BasisTag b={indiaBasis(e[0])} /></th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((d, i) => {
          const val = num(d[valKey]);
          return (
            <tr key={i}>
              <td style={tdDim}>{i + 1}</td>
              <td style={tdL}><b>{name(d)}</b><span style={nseS}>{nse(d)}</span></td>
              <td style={{ ...tdR, fontWeight: 700, color: unit === '%' ? pcCol(val) : COL.txt }}>
                {unit === 'x' ? fmt(val, 2) + 'x' : unit === '%' ? pctStr(val) : Math.round(val).toLocaleString('en-IN') + unit}
              </td>
              {ex.map((e, j) => {
                const ev = num(d[e[0]]);
                return <td key={j} style={tdR}>{isNaN(ev) ? '—' : fmt(ev, e[2] === 'x' ? 2 : 1) + (e[2] === '%' ? '%' : e[2] === 'x' ? 'x' : '')}</td>;
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// zzz388 — India Holdings: full sortable table with promoter-stake 3-yr trend
// arrows. Additive — reads only already-parsed Screener columns (Promoter
// holding / Change in promoter holding 3Years / Pledged percentage, plus
// FII/DII when those columns are present in the upload). Complements the
// existing top-10 promoter-buying/reducing leaderboards with a full,
// analyst-sortable view. No scoring, no side effects.
function IndiaHoldingsTable({ rows, name, nse }: { rows: Row[]; name: (d: Row) => string; nse: (d: Row) => string }) {
  const firstOf = (d: Row, keys: string[]): number => {
    for (const k of keys) { const v = num(d[k]); if (!isNaN(v)) return v; }
    return NaN;
  };
  const PROM = ['Promoter holding', 'Promoter holding %', 'Promoter'];
  const CHG  = ['Change in promoter holding 3Years', 'Change in promoter holding 3 Years', 'Change in promoter holding'];
  const PLG  = ['Pledged percentage', 'Pledged Percentage', 'Promoter pledge'];
  const FII  = ['FII holding', 'FII holding %', 'FII'];
  const DII  = ['DII holding', 'DII holding %', 'DII'];

  const holders = rows.filter((d) => !isNaN(firstOf(d, PROM)) || !isNaN(firstOf(d, CHG)));
  const hasFII = holders.some((d) => !isNaN(firstOf(d, FII)));
  const hasDII = holders.some((d) => !isNaN(firstOf(d, DII)));

  type SK = 'chg' | 'prom' | 'plg' | 'fii' | 'dii' | 'name';
  const [sortKey, setSortKey] = useState<SK>('chg');
  const [asc, setAsc] = useState(false);
  if (!holders.length) return null;

  const valFor = (d: Row, k: SK): number =>
    k === 'prom' ? firstOf(d, PROM) : k === 'plg' ? firstOf(d, PLG) :
    k === 'fii' ? firstOf(d, FII) : k === 'dii' ? firstOf(d, DII) : firstOf(d, CHG);
  const sorted = [...holders].sort((a, b) => {
    if (sortKey === 'name') return asc ? name(a).localeCompare(name(b)) : name(b).localeCompare(name(a));
    const va = valFor(a, sortKey), vb = valFor(b, sortKey);
    const na = isNaN(va) ? (asc ? Infinity : -Infinity) : va;
    const nb = isNaN(vb) ? (asc ? Infinity : -Infinity) : vb;
    return asc ? na - nb : nb - na;
  });
  const setSort = (k: SK) => { if (k === sortKey) setAsc(!asc); else { setSortKey(k); setAsc(false); } };
  const arr = (k: SK) => (sortKey === k ? (asc ? ' ▲' : ' ▼') : '');
  const hzR: any = { ...thR, cursor: 'pointer' };
  const hzL: any = { ...thL, cursor: 'pointer' };

  const trend = (chg: number) => {
    if (isNaN(chg)) return { icon: '·', col: COL.dim, lab: 'n/a' };
    if (chg > 2) return { icon: '↑', col: COL.green, lab: 'accumulating' };
    if (chg < -2) return { icon: '↓', col: COL.red, lab: 'reducing' };
    return { icon: '→', col: COL.muted, lab: 'stable' };
  };

  return (
    <div>
      <SecTitle>🇮🇳 India Holdings — sortable · promoter stake + 3-yr trend + pledge{hasFII ? ' + FII' : ''}{hasDII ? ' + DII' : ''} ({holders.length})</SecTitle>
      <div style={{ background: COL.panel, border: `1px solid ${COL.line}`, borderRadius: 8, overflowX: 'auto' }}>
        <table style={tbl}>
          <thead>
            <tr>
              <th style={hzL} onClick={() => setSort('name')}>Company{arr('name')}</th>
              <th style={hzR} onClick={() => setSort('prom')}>Promoter %{arr('prom')}<BasisTag b={indiaBasis('Promoter holding')} /></th>
              <th style={hzR} onClick={() => setSort('chg')}>Δ 3Y{arr('chg')}<BasisTag b={indiaBasis('Change in promoter holding 3Years')} /></th>
              <th style={thR}>Trend</th>
              <th style={hzR} onClick={() => setSort('plg')}>Pledge %{arr('plg')}<BasisTag b={indiaBasis('Pledged percentage')} /></th>
              {hasFII && <th style={hzR} onClick={() => setSort('fii')}>FII %{arr('fii')}<BasisTag b={indiaBasis('FII holding')} /></th>}
              {hasDII && <th style={hzR} onClick={() => setSort('dii')}>DII %{arr('dii')}<BasisTag b={indiaBasis('DII holding')} /></th>}
            </tr>
          </thead>
          <tbody>
            {sorted.map((d, i) => {
              const prom = firstOf(d, PROM), chg = firstOf(d, CHG), plg = firstOf(d, PLG);
              const t = trend(chg);
              return (
                <tr key={i}>
                  <td style={tdL}><b>{name(d)}</b><span style={nseS}>{nse(d)}</span></td>
                  <td style={{ ...tdR, fontWeight: 700 }}>{isNaN(prom) ? '—' : fmt(prom, 1) + '%'}</td>
                  <td style={{ ...tdR, fontWeight: 700, color: pcCol(chg) }}>{pctStr(chg)}</td>
                  <td style={{ ...tdR, color: t.col, fontWeight: 700 }} title={t.lab}>{t.icon} <span style={{ fontSize: 10, color: COL.dim, fontWeight: 500 }}>{t.lab}</span></td>
                  <td style={{ ...tdR, color: isNaN(plg) ? COL.dim : plg > 15 ? COL.red : plg > 0 ? COL.amber : COL.green }}>{isNaN(plg) ? '—' : fmt(plg, 1) + '%'}</td>
                  {hasFII && <td style={tdR}>{(() => { const v = firstOf(d, FII); return isNaN(v) ? '—' : fmt(v, 1) + '%'; })()}</td>}
                  {hasDII && <td style={tdR}>{(() => { const v = firstOf(d, DII); return isNaN(v) ? '—' : fmt(v, 1) + '%'; })()}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 10, color: COL.dim, textAlign: 'center', marginTop: 6 }}>
        Trend arrow off 3-yr change in promoter holding: ↑ accumulating (&gt; +2pp) · → stable · ↓ reducing (&lt; -2pp). Pledge &gt; 15% flagged red. Click any header to sort.
      </div>
    </div>
  );
}

function Bars({ items, total, color }: { items: [string, number][]; total: number; color: string }) {
  const max = Math.max(1, ...items.map((i) => i[1]));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {items.map(([k, v], i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
          <div style={{ width: 150, color: COL.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={k}>{k}</div>
          <div style={{ flex: 1, background: '#0d1420', borderRadius: 4, height: 14, position: 'relative' }}>
            <div style={{ width: `${(v / max) * 100}%`, background: color, height: '100%', borderRadius: 4, opacity: .85 }} />
          </div>
          <div style={{ width: 56, textAlign: 'right', color: COL.txt }}>{v} <span style={{ color: COL.dim }}>({Math.round((v / total) * 100)}%)</span></div>
        </div>
      ))}
    </div>
  );
}

function Histogram({ values, color, unit }: { values: number[]; color: string; unit: string }) {
  const bins: [number, number, string][] = [
    [-1e9, -25, '<-25'], [-25, 0, '-25–0'], [0, 15, '0–15'], [15, 30, '15–30'],
    [30, 50, '30–50'], [50, 75, '50–75'], [75, 100, '75–100'], [100, 1e9, '100+'],
  ];
  const v = values.filter((x) => !isNaN(x));
  const counts = bins.map((b) => v.filter((x) => x >= b[0] && x < b[1]).length);
  const max = Math.max(1, ...counts);
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 200 }}>
        {counts.map((c, i) => (
          <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
            <div style={{ fontSize: 10, color: COL.muted, marginBottom: 3 }}>{c || ''}</div>
            <div style={{ width: '100%', height: `${(c / max) * 100}%`, background: color, opacity: .85, borderRadius: '3px 3px 0 0', minHeight: c ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 5 }}>
        {bins.map((b, i) => <div key={i} style={{ flex: 1, textAlign: 'center', fontSize: 9.5, color: COL.dim }}>{b[2]}</div>)}
      </div>
      <div style={{ textAlign: 'center', fontSize: 10.5, color: COL.dim, marginTop: 4 }}>{unit} bucket · # stocks</div>
    </div>
  );
}

// PATCH 1069 — Build a TradingView chart URL from a raw NSE/BSE symbol. We
// reuse the heuristic from TickerExportToolbar: 6-digit pure-numeric ⇒ BSE
// scrip code, alphabetic ⇒ NSE. Returns null when there's no usable symbol.
function tvUrlFor(raw: string): string | null {
  const t = (raw || '').toUpperCase().trim();
  const bare = t.replace(/^(NSE|BSE|NYSE|NASDAQ):/i, '');
  if (!bare) return null;
  const sym = /^\d{6}$/.test(bare) ? `BSE:${bare}` : `NSE:${bare}`;
  return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(sym)}`;
}

function ChartLink({ symbol }: { symbol: string }) {
  const url = tvUrlFor(symbol);
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={`Open ${symbol} on TradingView (check candles, MAs)`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        padding: '2px 8px', fontSize: 11, fontWeight: 800,
        border: '1px solid color-mix(in srgb, var(--mc-cyan) 38%, transparent)', borderRadius: 4,
        background: 'color-mix(in srgb, var(--mc-cyan) 7%, transparent)', color: 'var(--mc-cyan)',
        textDecoration: 'none', cursor: 'pointer', letterSpacing: 0.3,
        whiteSpace: 'nowrap',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      📈 Chart
    </a>
  );
}

function MATable({ rows, dmaKey, name, nse, cmp, isLive, liveAt }: {
  rows: Row[]; dmaKey: string;
  name: (d: Row) => string; nse: (d: Row) => string;
  cmp?: (d: Row) => number; isLive?: (d: Row) => boolean; liveAt?: string;
}) {
  if (!rows.length) return <div style={{ color: COL.dim, fontSize: 12, padding: '8px 2px' }}>None in this bucket.</div>;
  // zzz107 — fall back to CSV "Current Price" if cmp prop wasn't threaded
  // (defensive; legacy callers, if any).
  const getCmp = (d: Row): number => cmp ? cmp(d) : num(d['Current Price']);
  const live = (d: Row): boolean => (isLive ? isLive(d) : false);
  // zzz1231 — how many sessions below this average + the 3-candle low (daily bars)
  const streaks = useMaStreaks(rows.map((d) => nse(d)), 'IN');
  const runKey = dmaKey === 'DMA 200' ? 'sma200' : 'sma50';
  const emaKey = dmaKey === 'DMA 200' ? 'ema200' : 'ema50';
  return (
    <>
      {liveAt ? (
        <div style={{ fontSize: 10, color: COL.dim, padding: '0 2px 4px' }}>
          CMP overlay · live NSE quotes · updated {new Date(liveAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
        </div>
      ) : null}
      <table style={tbl}>
        <thead>
          <tr><th style={thR}></th><th style={thL}>Company</th><th style={thR}>CMP</th><th style={thR}>{dmaKey}</th><th style={thR}>% vs MA</th>
            <th style={thR} title="Consecutive daily closes under this average, counted back from the latest bar (daily chart).">Below for</th>
            <th style={thR} title="The lowest low of the 3 sessions before the latest one. Broken = the latest close is under it (a fresh lower low). Tested = the latest low went under it but the close recovered.">3-candle low</th>
            <th style={thR}>Chart</th></tr>
        </thead>
        <tbody>
          {rows.map((d, i) => {
            const c = getCmp(d); const dma = num(d[dmaKey]);
            const pct = dma ? ((c - dma) / dma) * 100 : NaN;
            const sym = nse(d);
            return (
              <tr key={i}>
                <td style={tdDim}>{i + 1}</td>
                <td style={tdL}><b>{name(d)}</b><span style={nseS}>{sym}</span></td>
                <td style={tdR}>
                  {fmt(c, 1)}
                  {live(d) ? <span title="Live NSE quote" style={{ color: '#10B981', marginLeft: 4, fontSize: 9, fontWeight: 700 }}>•LIVE</span>
                           : <span title="Screener CSV snapshot — symbol not in live NSE quotes" style={{ color: COL.amber, marginLeft: 4, fontSize: 9, fontWeight: 700 }}>•CSV</span>}
                </td>
                <td style={tdR}>{fmt(dma, 1)}</td>
                <td style={{ ...tdR, color: pcCol(pct), fontWeight: 700 }}>{pct >= 0 ? '+' : ''}{fmt(pct, 1)}%</td>
                {(() => {
                  const st = streaks[String(sym || '').toUpperCase()];
                  const run = st ? (st as any)[runKey] : null, er = st ? (st as any)[emaKey] : null;
                  const tip = st ? `Daily closes to ${st.at}. ${dmaKey}: ${daysBelowText(run)}${run?.since ? ` since ${run.since}` : ''}. ${emaKey.toUpperCase().replace('EMA', 'EMA ')}: ${daysBelowText(er)}${er?.since ? ` since ${er.since}` : ''}.` : 'Reading the daily chart…';
                  const lt = st?.low3 != null ? `3-candle low ${fmt(st.low3, 1)}; latest close ${st.low3Pct != null && st.low3Pct >= 0 ? '+' : ''}${fmt(st.low3Pct as number, 1)}% from it.` : 'Not known yet.';
                  return (<>
                    <td style={{ ...tdR, color: run?.below ? COL.red : COL.dim }} title={tip}>{daysBelowText(run)}</td>
                    <td style={{ ...tdR, color: st?.low3State === 'breached' ? COL.red : st?.low3State === 'tested' ? COL.amber : COL.dim, fontWeight: st?.low3State === 'breached' ? 700 : 400 }} title={lt}>{low3Text(st)}</td>
                  </>);
                })()}
                <td style={tdR}><ChartLink symbol={sym} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function Quadrant({ data, name }: { data: Row[]; name: (d: Row) => string }) {
  const W = 760, H = 340, P = 44;
  const CL = 300, CLN = -100;
  const sx = (x: number) => P + ((Math.max(CLN, Math.min(CL, x)) - CLN) / (CL - CLN)) * (W - 2 * P);
  const sy = (y: number) => (H - P) - ((Math.max(CLN, Math.min(CL, y)) - CLN) / (CL - CLN)) * (H - 2 * P);
  let off = 0;
  const pts = data.map((d) => {
    const x = num(d['Sales growth']), y = num(d['Profit growth']);
    if (isNaN(x) || isNaN(y)) return null;
    if (x > CL || x < CLN || y > CL || y < CLN) off++;
    const cap = num(d['Market Capitalization']) || 100;
    let color = COL.red;
    if (x >= 0 && y >= 0) color = y >= x ? COL.green : COL.blue;
    if (y >= 15 && x >= 15) color = COL.green;
    if (y > 0 && x < 0) color = COL.amber;
    const r = Math.max(3, Math.min(20, Math.sqrt(cap) / 11));
    return { cx: sx(x), cy: sy(y), r, color, nm: name(d), x, y };
  }).filter(Boolean) as any[];
  const x0 = sx(0), y0 = sy(0);
  return (
    <div>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 11, color: COL.muted, marginBottom: 6 }}>
        <Leg c={COL.green} t="Compounders (both high)" /><Leg c={COL.amber} t="Margin expansion (profit>sales)" />
        <Leg c={COL.blue} t="Investing / margin squeeze (sales>profit)" /><Leg c={COL.red} t="Contraction" />
      </div>
      <div style={{ overflowX: 'auto' }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ minWidth: 560, display: 'block' }}>
          <rect x={P} y={P} width={W - 2 * P} height={H - 2 * P} fill="#0d1420" stroke={COL.line} />
          <line x1={x0} y1={P} x2={x0} y2={H - P} stroke={COL.line2} strokeDasharray="3 3" />
          <line x1={P} y1={y0} x2={W - P} y2={y0} stroke={COL.line2} strokeDasharray="3 3" />
          {pts.map((p, i) => (
            <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={p.color + 'cc'} stroke={p.color} strokeWidth={1}>
              <title>{`${p.nm} · Sales ${p.x.toFixed(0)}%  Profit ${p.y.toFixed(0)}%`}</title>
            </circle>
          ))}
          <text x={W / 2} y={H - 10} fill={COL.muted} fontSize={11} textAnchor="middle">{`Sales growth % (${indiaBasis('Sales growth').label})`}</text>
          <text x={14} y={H / 2} fill={COL.muted} fontSize={11} textAnchor="middle" transform={`rotate(-90 14 ${H / 2})`}>{`Profit growth % (${indiaBasis('Profit growth').label})`}</text>
        </svg>
      </div>
      {off ? <div style={{ color: COL.dim, fontSize: 11, marginTop: 8 }}>{off} stock(s) had growth beyond ±{CL}% and were clamped to the chart edge to keep the quadrant readable.</div> : null}
    </div>
  );
}
function Leg({ c, t }: { c: string; t: string }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><i style={{ width: 9, height: 9, borderRadius: 2, background: c, display: 'inline-block' }} />{t}</span>;
}

// ---- style objects ----
const grid2: any = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 };
const kpiCard: any = { background: `linear-gradient(180deg,${COL.panel},${COL.panel2})`, border: `1px solid ${COL.line}`, borderRadius: 10, padding: '12px 13px' };
const tbl: any = { width: '100%', borderCollapse: 'collapse', fontSize: 12 };
const thR: any = { textAlign: 'right', padding: '6px 8px', color: COL.dim, fontWeight: 600, fontSize: 10.5, letterSpacing: .4, textTransform: 'uppercase', borderBottom: `1px solid ${COL.line2}` };
const thL: any = { ...thR, textAlign: 'left' };
const tdR: any = { textAlign: 'right', padding: '6px 8px', borderBottom: `1px solid ${COL.line}` };
const tdL: any = { ...tdR, textAlign: 'left', color: COL.txt };
const tdDim: any = { ...tdR, color: COL.dim, width: 22 };
const nseS: any = { color: COL.dim, fontSize: 10.5, marginLeft: 6 };
