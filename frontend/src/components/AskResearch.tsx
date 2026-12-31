'use client';
import { selectionAnswer, screenAnswer } from '@/lib/ask-selection';
import { baskets } from '@/lib/ask-themes';
import { loadCustomThemes } from '@/lib/critical-themes';

import { useEffect, useRef, useState } from 'react';
import { questions, category, validTicker } from '@/lib/portal-ask';
import { readBook } from './charts/useBookWatchlistSync';
import { AddToWatchlist, useWatchlistStore } from './charts/WatchlistPanel';
import type { Context } from './useAskScope';
import styles from './AskPortal.module.css';

import { SCREENS_KEY } from '@/lib/screener/filters';
import ResearchAnswer from './ResearchAnswer';
import { sourceName } from '@/lib/ask-report';
function savedScreens() {
  try {
    return JSON.parse(localStorage.getItem(SCREENS_KEY) || '[]');
  } catch {
    return [];
  }
}
type Result = {
  themeName?: string;
  themeId?: string;
  discovery?: boolean;
  themeHits?: number;
  coverage?: { name: string; count: number }[];
  universe?: number;
  screenNames?: string[][];
  q: string;
  market: Context['market'];
  scope: string;
  answer: string;
  at: string;
  time: string;
  total: number;
  offset: number;
  matched: number;
  requested: number;
  cached?: boolean;
  index: boolean;
  urls: string[];
  previous: string;
  facts: Array<{ t: string; n: string; [key: string]: unknown }>;
  sources: Array<{
    id: string;
    ticker: string;
    date: string;
    title: string;
    url: string;
    excerpt: string;
    page?: number;
  }>;
};
const link = (url: string) =>
  /^https?:\/\//i.test(url || '') ? url : undefined;
const labels: Record<string, string> = {
  ema50Side: 'vs EMA 50',
  ema200Side: 'vs EMA 200',
  ema50: '50-day EMA',
  ema200: '200-day EMA',
  business: 'Business',
  buy: 'Buy score',
  volume: 'Volume score',
  perf1W: '1W %',
  perf1M: '1M %',
  perf3M: '3M %',
  avgValue: 'Avg traded value',
  industryRank: 'Industry rank',
  chg: 'Today %',
  roceTTM: 'TTM ROCE %',
  pxAt: 'Price date',
  volumeAt: 'Volume date',
  screenCount: 'Screen matches',
  sec: 'Sector',
  ind: 'Industry',
  mc: 'Market cap',
  px: 'Price',
  pe: 'P/E',
  revQYoY: 'Quarter sales YoY %',
  epsQYoY: 'Quarter EPS YoY %',
  epsTTMYoY: 'TTM EPS YoY %',
  revTTMYoY: 'TTM sales YoY %',
  opmTTM: 'TTM operating margin %',
  opmFY: 'FY operating margin %',
  roceFY: 'FY ROCE %',
  roceP: 'Prior ROCE %',
  de: 'Debt / equity',
  prom: 'Promoter %',
  plg: 'Pledged %',
  cpY: 'CFO / PAT',
  cp3: '3Y CFO / PAT',
  cpAt: 'Cash data',
  fsc: 'Forensic health / 100',
  fscAt: 'Forensic data',
  netDebt: 'Net debt',
  fcfmT: 'TTM free cash margin %',
  sma50: '50-day SMA',
  sma200: '200-day SMA',
  hi52: '52-week high',
  VCPscore: 'VCP / 100',
  pivotDistancePct: 'Pivot distance %',
  contractionVolumeRatio: 'Contraction volume ratio',
  patAt: 'Pattern date',
};
const pinKey = 'mc:ask-pins:v1';
function pins(): string[] {
  try {
    const a = JSON.parse(localStorage.getItem(pinKey) || '[]');
    return Array.isArray(a)
      ? a.filter((q) => typeof q === 'string').slice(0, 30)
      : [];
  } catch {
    return [];
  }
}
function sameReport(a: Result, b: Result) {
  return (
    a.time === b.time &&
    a.market === b.market &&
    a.q === b.q &&
    a.facts.map((x) => x.t).join(',') === b.facts.map((x) => x.t).join(',')
  );
}
const savedKey = 'mc:ask-research:local-v1';
function saved(): Result[] {
  try {
    const data = JSON.parse(localStorage.getItem(savedKey) || '[]');
    return Array.isArray(data)
      ? data
          .filter(
            (v) =>
              v &&
              Array.isArray(v.facts) &&
              typeof v.time === 'string' &&
              typeof v.answer === 'string',
          )
          .slice(0, 25)
      : [];
  } catch {
    return [];
  }
}
export default function AskResearch({
  context,
  path,
  close,
}: {
  context: Context;
  path: string;
  close: () => void;
}) {
  const [wl, update, wlError] = useWatchlistStore();
  const [market, setMarket] = useState(context.market);
  const [theme, setTheme] = useState(context.theme || 'auto');
  const customThemes = loadCustomThemes(market)
    .filter((t) => Array.isArray(t.leaders))
    .map((t) => ({
      id: 'custom:' + t.id,
      name: t.name,
      members: t.leaders.map((l) => l.ticker),
    }));
  const options = baskets(market, customThemes);
  const [scope, setScope] = useState(
    context.theme
      ? 'Market'
      : context.symbols
          ? 'Screen'
          : context.selected
            ? 'Company'
            : /portfolio|holding/.test(path)
              ? 'Portfolio'
              : /watchlist/.test(path)
                ? 'Watchlist'
                : 'All screens',
  );
  const [group, setGroup] = useState(category(path)),
    [query, setQuery] = useState(''),
    [custom, setCustom] = useState('');
  const [result, setResult] = useState<Result>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [pinned, setPinned] = useState(pins);
  const [search, setSearch] = useState('');
  const [compare, setCompare] = useState<string[]>([]);
  const [trail, setTrail] = useState<
    { result: Result; last: string[] | null }[]
  >([]);
  function pin(q: string) {
    const next = pinned.includes(q)
      ? pinned.filter((x) => x !== q)
      : [q, ...pinned].slice(0, 30);
    try {
      localStorage.setItem(pinKey, JSON.stringify(next));
      setPinned(next);
    } catch {
      setError('Unable to pin on this device.');
    }
  }
  const [history, setHistory] = useState(saved);
  const controller = useRef<AbortController | null>(null);
  const [library, setLibrary] = useState(true);
  const [book, setBook] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    setBook([]);
    if (scope === 'Portfolio')
      void readBook(market)
        .then((x) => {
          if (alive && x.ok) setBook(x.items.map((i) => i.t));
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [scope, market]);
  useEffect(() => () => controller.current?.abort(), []);
  const watch =
    wl?.lists
      .filter((l) => scope === 'Watchlist' || l.id === scope)
      .flatMap((l) =>
        l.sections
          .filter((s) => !s.book)
          .flatMap((s) =>
            s.items.filter((x) => x.m === market).map((x) => x.t),
          ),
      ) || [];
  const input =
    scope === 'Screen'
      ? context.symbols || []
      : scope === 'Company'
        ? [context.selected || '']
        : scope === 'Portfolio'
          ? book
          : scope === 'Paste'
            ? custom
                .toUpperCase()
                .split(/[\s,;]+/)
                .map((x) => x.split(':').pop() || '')
            : watch;
  const symbols =
    scope === 'Market' || scope === 'All screens'
      ? null
      : [...new Set(input.filter(Boolean))];
  const [last, setLast] = useState<string[] | null>(null);
  const [instant,setInstant]=useState('');
  function reset() {
    setInstant('');
    setArchived(undefined);
    setTrail([]);
    setCompare([]);
    setResult(undefined);
    setError('');
    setLibrary(true);
    setQuery('');
  }
  async function ask(
    question: string,
    previous = '',
    offset = 0,
    list = symbols,
  ) {
    const q = question.trim();
    if (!q || controller.current) return;
    if (market === 'US' && q === questions.Themes[4]) {
      setError(
        'Select India to research Indian suppliers to the US power market.',
      );
      return;
    }
    if (list && !list.every(validTicker)) {
      setError('Select a populated list or check your ticker symbols.');
      return;
    }
    const current=scope==='Screen' && market===context.market && theme==='auto' && !offset;
    let quick='';
    if(current && list && context.facts){
      let held:string[]|null=null;
      if(/do i own|are held/i.test(q)){
        const read=new AbortController();
        controller.current=read;
        setBusy(true);
        const res=await readBook(market).catch(()=>null);
        controller.current=null;
        setBusy(false);
        if(read.signal.aborted)return;
        if(res?.ok)held=res.items.map(i=>i.t);
      }
      quick=screenAnswer(q,list,context.facts,previous?undefined:context.reasons,held);
    }
    if(!quick&&list&&!offset&&theme==='auto')quick=selectionAnswer(q,list,current&&!previous?context.reasons:undefined);
    setInstant(quick);
    if(quick){setError('');return}
    if(list&&!list.length){setError('The selection is empty. Check the current filters.');return}
    const ctl = new AbortController();
    controller.current = ctl;
    document.getElementById('mc-research-drawer')?.scrollTo(0, 0);
    setBusy(true);
    setError('');
    setLibrary(false);
    setQuery('');
    try {
      const res = await fetch('/api/v1/portal-ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          market,
          q,
          previous,
          offset,
          symbols: list,
          theme: previous && result?.themeId ? result.themeId : theme,
          customThemes,
          allScreens: scope === 'All screens' && list === null,
          saved:
            scope === 'All screens' && list === null
              ? savedScreens()
              : undefined,
        }),
        signal: ctl.signal,
      });
      const data = await res.json();
      if (ctl.signal.aborted)return;
      if (!res.ok) throw Error(data.error || 'Research unavailable.');
      if (result) setTrail((t) => [...t.slice(-9), { result, last }]);
      setCompare([]);
      setResult({
        ...data,
        q,
        market,
        scope: scope === 'Screen' && context.label ? context.label : scope,
        previous,
      });
      setLast(list);
      setQuery('');
    } catch (e) {
      if (!ctl.signal.aborted) {
        if (result) setTrail((t) => [...t.slice(-9), { result, last }]);
        setResult(undefined);
        setQuery(q);
      }
      if (!ctl.signal.aborted)
        setError(
          e instanceof SyntaxError
            ? 'The portal did not return research. Check your session and try again.'
            : e instanceof Error
              ? e.message
              : 'Could not connect.',
        );
    } finally {
      controller.current = null;
      setBusy(false);
    }
  }
  function persist(next: Result[]) {
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
      setHistory(next);
    } catch {
      setError('Unable to save on this device.');
    }
  }
  const selected = result?.facts.map((r) => r.t) || [];
  const [archived, setArchived] = useState<Result>();
  const r = archived || result;
  const follow = (q: string) =>
    ask(q, (result?.q || '') + '\n' + (result?.answer || ''), 0, selected);
  function promptRow(q: string) {
    return (
      <div className={styles.prompt} key={q}>
        <button
          className={styles.question}
          onClick={() => {
            setArchived(undefined);
            void ask(q);
          }}
        >
          {q}
        </button>
        <button
          aria-label={(pinned.includes(q) ? 'Unpin ' : 'Pin ') + q}
          aria-pressed={pinned.includes(q)}
          onClick={() => pin(q)}
        >
          {pinned.includes(q) ? '★' : '☆'}
        </button>
      </div>
    );
  }
  return (
    <div className={styles.body}>
      <fieldset disabled={busy}>
        <div className={styles.row}>
          <select
            aria-label="Market"
            value={market}
            onChange={(e) => {
              setMarket(e.target.value as Context['market']);
              setTheme('auto');
              setScope('All screens');
              reset();
            }}
          >
            <option value="IN">India</option>
            <option value="US">US</option>
          </select>
          <select
            aria-label="Research scope"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              reset();
            }}
          >
            {market === context.market && context.symbols && (
              <option value="Screen">
                {context.label || 'Current screener'}
              </option>
            )}
            {market === context.market && context.selected && (
              <option value="Company">{context.selected}</option>
            )}
            <option value="All screens">All Command Center screeners</option>
            <option value="Market">Market snapshot</option>
            <option value="Portfolio">My portfolio</option>
            <option value="Watchlist">All watchlists</option>
            {wl?.lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            <option value="Paste">Paste symbols</option>
          </select>
          <button
            onClick={() => {
              setArchived(undefined);
              setLibrary(!library);
            }}
          >
            Questions
          </button>
        </div>
        <select
          aria-label="Theme membership"
          value={theme}
          onChange={(e) => {
            setTheme(e.target.value);
            reset();
          }}
        >
          <option value="auto">Auto · Rotation &amp; Leadership</option>
          <option value="discover">Discover outside themes</option>
          {['Rotation & Leadership', 'Theme library & custom'].map(
            (source, i) => (
              <optgroup key={source} label={source}>
                {options
                  .filter((t) => t.id.startsWith('rotation:') === (i === 0))
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.members.length}
                    </option>
                  ))}
              </optgroup>
            ),
          )}
        </select>
        {scope === 'Paste' && (
          <input
            aria-label="Ticker symbols"
            value={custom}
            placeholder="NSE:ISGEC, UNIMECH"
            onChange={(e) => {
              setCustom(e.target.value);
              reset();
            }}
          />
        )}
        <small>
          {symbols
            ? symbols.length +
              ' symbols · ' +
              symbols.slice(0, 5).join(', ') +
              (symbols.length > 5 ? '…' : '')
            : scope === 'All screens'
              ? 'All basic screens, RS, support and saved filters · unique symbols'
              : 'All snapshot rows screened · ranked shortlist'}{' '}
          · Up to 32 per AI request
        </small>
        <small>{market} · {path} · {scope==='Screen'?context.label:scope} {scope==='Screen'&&context.asOf?' · '+context.asOf:''}</small>
        {instant&&<p role="status">{instant} · Selection only · No AI call</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setArchived(undefined);
            if (result && !archived) void follow(query);
            else void ask(query);
          }}
        >
          <textarea
            aria-label="Research question"
            maxLength={800}
            rows={2}
            placeholder={
              result && !archived
                ? 'Follow up on the reviewed companies…'
                : 'Ask anything about this selection…'
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className={styles.row}>
            <button className={styles.primary} disabled={!query.trim()}>
              {result && !archived ? 'Follow up' : 'Ask AI'} ↗
            </button>
            {query.trim() && (
              <button type="button" onClick={() => pin(query.trim())}>
                {pinned.includes(query.trim()) ? 'Unpin' : 'Pin question'}
              </button>
            )}
            {r && (
              <button
                type="button"
                onClick={() => {
                  setArchived(undefined);
                  reset();
                }}
              >
                New research
              </button>
            )}
          </div>
        </form>
        <small>
          Each question runs immediately using the metered portal AI and web
          search. Tickers and snapshot facts go to the provider. No position
          sizes.
        </small>
        {trail.length > 0 && !archived && (
          <button
            onClick={() => {
              const h = trail[trail.length - 1];
              setLast(h.last);
              setResult(h.result);
              setCompare([]);
              setTrail(trail.slice(0, -1));
              setLibrary(false);
              setError('');
            }}
          >
            ← Previous answer
          </button>
        )}
        {library && (
          <>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search questions"
              placeholder="Search questions or pin your own…"
            />
            {pinned.length > 0 && !search && (
              <>
                <h4>Pinned on this device</h4>
                {pinned.map(promptRow)}
              </>
            )}
            <div className={styles.row}>
              {Object.keys(questions).map((g) => (
                <button
                  key={g}
                  aria-pressed={g === group}
                  onClick={() => {
                    setGroup(g);
                    setSearch('');
                  }}
                >
                  {g}
                </button>
              ))}
            </div>
            {(search
              ? Object.values(questions)
                  .flat()
                  .filter((q) => q.toLowerCase().includes(search.toLowerCase()))
              : questions[group]
            ).map(promptRow)}
            {!!history.length && (
              <details>
                <summary>Saved on this device ({history.length})</summary>
                {history.map((h, i) => (
                  <div key={i}>
                    <button
                      onClick={() => {
                        setArchived(h);
                        setLibrary(false);
                        document
                          .getElementById('mc-research-drawer')
                          ?.scrollTo(0, 0);
                      }}
                    >
                      {h.market} · {h.q}
                    </button>{' '}
                    <button
                      onClick={() => persist(history.filter((x) => x !== h))}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </details>
            )}
          </>
        )}
      </fieldset>
      {busy && (
        <p role="status">
          Reviewing snapshots and sources…{' '}
          <button onClick={() => controller.current?.abort()}>Stop</button>
        </p>
      )}
      {(error || wlError) && <p role="alert">{error || wlError}</p>}
      {r && !busy && (
        <article>
          <small>
            {archived ? 'Saved · ' : r.cached ? 'Cached · ' : ''}
            {r.market} · {r.scope} · {r.time.slice(0, 16)} UTC
          </small>
          <h3>{r.q}</h3>
          {!r.themeName && !r.discovery && (
            <small>General research · no theme membership filter</small>
          )}
          {r.themeName && (
            <p>
              {r.themeId?.startsWith('rotation:')
                ? 'Rotation & Leadership'
                : 'Theme library'}{' '}
              · {r.themeName} · {r.themeHits} in scope
            </p>
          )}
          {r.discovery && <p>Exploratory research · may include non-members</p>}
          <small>
            Snapshot {r.at.slice(0, 10)} · {r.matched}/{r.requested} symbols
            found · AI reviewed {r.offset + 1}–{r.offset + r.facts.length} of{' '}
            {r.total} candidates. {r.index ? '' : 'Filing index unavailable.'}
          </small>
          <div className={styles.coverage}>
            {r.coverage ? (
              <details>
                <summary>
                  {r.coverage.length} screens · {r.matched} unique stocks from{' '}
                  {r.universe} stocks
                </summary>
                <p>
                  Snapshot rules before optional display filters. Separate
                  research feeds, portfolios and watchlists are excluded.
                </p>
                {r.coverage.map((v, i) => (
                  <div key={i}>
                    {v.name} · {v.count}
                  </div>
                ))}
              </details>
            ) : null}
            <small>
              {r.sources.length} filing excerpts · {r.urls.length} web
              references · Snapshot prices
            </small>
          </div>
          <ResearchAnswer report={r} close={close} />
          <div className={styles.row}>
            {!archived && r.offset + r.facts.length < r.total && (
              <button
                onClick={() =>
                  ask(r.q, r.previous, r.offset + r.facts.length, last)
                }
              >
                Next candidates →
              </button>
            )}
            {!archived && (
              <button
                onClick={() =>
                  persist(
                    [r, ...history.filter((h) => !sameReport(h, r))].slice(
                      0,
                      25,
                    ),
                  )
                }
              >
                {history.some((h) => sameReport(h, r))
                  ? 'Saved ✓'
                  : 'Save locally'}
              </button>
            )}
            <button
              onClick={() => {
                const text =
                  r.q +
                  '\n' +
                  r.market +
                  ': ' +
                  r.facts.map((f) => f.t).join(', ');
                if (navigator.clipboard)
                  void navigator.clipboard
                    .writeText(text)
                    .catch(() => window.prompt('Copy for chat', text));
                else window.prompt('Copy for chat', text);
              }}
            >
              Copy for ChatGPT
            </button>
            <button
              onClick={() => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(
                  new Blob([JSON.stringify(r, null, 2)], {
                    type: 'application/json',
                  }),
                );
                a.download = 'research-' + r.market + '.json';
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              }}
            >
              Export
            </button>
          </div>
          {!archived && (
            <div className={styles.row}>
              {[
                'Challenge the top thesis with contrary evidence.',
                'Compare the top three on valuation and cash conversion.',
                'What should I check next quarter?',
              ].map((q) => (
                <button key={q} onClick={() => follow(q)}>
                  {q}
                </button>
              ))}
            </div>
          )}
          {!archived && (
            <>
              <h4>Compare companies</h4>
              <small>Pick 2–5 tickers for a focused comparison.</small>
              <div className={styles.row}>
                {r.facts.map((f) => (
                  <button
                    key={f.t}
                    aria-pressed={compare.includes(f.t)}
                    disabled={compare.length >= 5 && !compare.includes(f.t)}
                    onClick={() =>
                      setCompare(
                        compare.includes(f.t)
                          ? compare.filter((t) => t !== f.t)
                          : [...compare, f.t],
                      )
                    }
                  >
                    {f.t}
                  </button>
                ))}
              </div>
              {compare.length > 1 && (
                <>
                  <div className={styles.grid}>
                    <table>
                      <thead>
                        <tr>
                          <th>Metric</th>
                          {compare.map((t) => (
                            <th key={t}>{t}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          'ema50Side',
                          'ema200Side',
                          'pe',
                          'revQYoY',
                          'epsQYoY',
                          'roceFY',
                          'cp3',
                          'de',
                          'RS',
                          'VCPscore',
                        ].map((k) => (
                          <tr key={k}>
                            <td>{labels[k] || k}</td>
                            {compare.map((t) => (
                              <td key={t}>
                                {String(
                                  r.facts.find((f) => f.t === t)?.[k] ?? '—',
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    className={styles.primary}
                    onClick={() =>
                      ask(
                        'Compare and rank these companies on the original theme, independent catalysts, management delivery, financial quality, valuation and downside. Cite evidence.',
                        r.q,
                        0,
                        compare,
                      )
                    }
                  >
                    Compare with AI ↗
                  </button>
                </>
              )}
            </>
          )}
          <h4>
            Sources · {r.sources.length} excerpts · {r.urls.length} web links
          </h4>
          {!r.sources.length && !r.urls.length && (
            <p>
              No independent links returned. Verify claims before relying on
              them.
            </p>
          )}
          {r.urls.filter(link).map((url) => (
            <a
              className={styles.source}
              key={url}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {sourceName(url)} ↗
            </a>
          ))}
          {r.sources.map((d) => (
            <details key={d.id}>
              <summary>
                {d.id} · {d.ticker} · {d.date?.slice(0, 10)} {d.title}
              </summary>
              {d.excerpt}{' '}
              <a href={link(d.url)} target="_blank" rel="noopener noreferrer">
                Source {d.page ? 'p.' + d.page : ''}
              </a>
            </details>
          ))}
          <h4>
            Reviewed companies · {r.market === 'IN' ? '₹ crore' : '$ million'}{' '}
            market cap
          </h4>
          {r.facts.map((f) => (
            <details key={f.t}>
              <summary>
                {f.t} · {f.n}
              </summary>
              <div className={styles.row}>
                <a
                  onClick={close}
                  href={
                    '/command-center?market=' +
                    r.market +
                    '&symbol=' +
                    encodeURIComponent(f.t)
                  }
                >
                  Open chart ↗
                </a>
                <AddToWatchlist
                  store={wl}
                  update={update}
                  market={r.market}
                  ticker={f.t}
                />
                {!archived && (
                  <button
                    onClick={() =>
                      ask(
                        'Deep dive on ' +
                          f.t +
                          ': describe business, direct and indirect exposure, contracts, management execution, all 15 transformations, financials, risks, valuation and technical setup. Cite dated sources.',
                        r.q,
                        0,
                        [f.t],
                      )
                    }
                  >
                    Deep dive
                  </button>
                )}
              </div>
              <dl className={styles.metrics}>
                {Object.entries(f)
                  .filter(([k, v]) => v != null && !['t', 'n'].includes(k))
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>{labels[k] || k}</dt>
                      <dd>{String(v)}</dd>
                    </div>
                  ))}
              </dl>
            </details>
          ))}
        </article>
      )}
    </div>
  );
}
