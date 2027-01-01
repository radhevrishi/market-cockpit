'use client';
import { useEffect, useMemo, useState } from 'react';
import { sharedFetchJson } from '@/lib/tab-shared-fetch';
import { pollWhenVisible } from '@/lib/client-fetch';
import { loadEvents, isTestEvent } from '@/lib/alerts/client';
import type { AlertEvent } from '@/lib/alerts/types';
import type { snapshotBreadth } from '@/lib/command-center/market-context';
import type { ReviewMap } from '@/lib/command-center/review';
import type { ScreenRow } from '@/lib/screener/types';
import { dashboardMarket, dated, dueReviews, holdingTrends } from '@/lib/command-center/dashboard';
import { marketDate, lastCompletedSession } from '@/lib/exchange-calendar';

type Props = {
  market: 'IN' | 'US';
  breadth: ReturnType<typeof snapshotBreadth>;
  builtAt: string | null;
  held?: string;
  bookAt?: string;
  bookError?: string;
  reviews?: ReviewMap;
  rows?: ReadonlyMap<string, ScreenRow>;
};
const display = (v: number | null) => (v == null ? '—' : v.toFixed(1) + '%');
const delta = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? (v > 0 ? '+' : '') + display(v) : '—';

function Alerts({ market, stamp }: { market: Props['market']; stamp: (s?: string | null) => string }) {
  const [read, setRead] = useState<{ events: AlertEvent[] | null; at: string }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let stopped = false;
    const off = pollWhenVisible(
      () =>
        void loadEvents({ market, limit: 20 }).then((r) => {
          if (stopped) return;
          const events =
            r.ok && Array.isArray(r.events)
              ? r.events
                  .filter(
                    (e) =>
                      e?.market === market &&
                      typeof e.ticker === 'string' &&
                      dated(e.firedAt) &&
                      !isTestEvent(e),
                  )
                  .slice(0, 3)
              : null;
          setRead({ events, at: new Date().toISOString() });
        }),
      120000,
      { runImmediately: true },
    );
    return () => {
      stopped = true;
      off();
    };
  }, [market, attempt]);
  return (
    <section>
      <a href="/price-alerts">Price alerts ↗</a>
      {!read ? (
        'Reading alerts…'
      ) : !read.events ? (
        <div>
          Alerts unavailable{' '}
          <button className="mc-cc-btn" onClick={() => retry((x) => x + 1)}>
            Retry
          </button>
        </div>
      ) : read.events.length ? (
        read.events.map((e) => (
          <div key={e.id}>
            <b>{e.ticker}</b> {e.condition} · {stamp(e.firedAt)}
          </div>
        ))
      ) : (
        'No live triggers among the latest 20 events.'
      )}
      {read && <small>Latest triggers · checked {stamp(read.at)}</small>}
    </section>
  );
}

export default function MarketContext({
  market,
  breadth,
  builtAt,
  held = '',
  bookAt,
  bookError,
  rows,
  reviews,
}: Props) {
  const [risk, setRisk] = useState<ReturnType<typeof dashboardMarket>>();
  const [expanded, show] = useState(false);
  const [allDue, showAll] = useState(false);
  const [attempt, retry] = useState(0);
  const route = market === 'IN' ? 'india' : 'us';
  useEffect(() => {
    const ctl = new AbortController();
    const load = () =>
      void sharedFetchJson<Parameters<typeof dashboardMarket>[0]>(
        '/api/market/leadership-risk?market=' + route,
        60000,
        AbortSignal.any([ctl.signal, AbortSignal.timeout(20000)]),
      )
        .then((j) => {
          if (!ctl.signal.aborted) setRisk(dashboardMarket(j, market));
        })
        .catch(() => {
          if (!ctl.signal.aborted) setRisk(null);
        });
    const off = pollWhenVisible(load, 600000, { runImmediately: true });
    return () => {
      ctl.abort();
      off();
    };
  }, [market, route, attempt]);
  const fmt = useMemo(
    () =>
      new Intl.DateTimeFormat('en-GB', {
        timeZone: market === 'IN' ? 'Asia/Kolkata' : 'America/New_York',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [market],
  );
  const stamp = (s?: string | null) =>
    dated(s) ? fmt.format(Date.parse(s)) + (market === 'IN' ? ' IST' : ' ET') : 'date unavailable';
  const now = new Date(),
    today = marketDate(market, now);
  const date = dated(builtAt) ? marketDate(market, new Date(builtAt)) : null;
  const session = lastCompletedSession(market, now);
  const fresh = date && date >= session && date <= today;
  const trend = useMemo(
    () => holdingTrends(held, fresh && rows ? rows : new Map(), session),
    [held, rows, fresh, session],
  );
  const due = useMemo(() => dueReviews(market, reviews ?? {}, today), [market, reviews, today]);
  const a50 = risk?.breadth?.a50 ?? (fresh ? breadth.sma50.pct : null);
  const a200 = risk?.breadth?.a200 ?? (fresh ? breadth.sma200.pct : null);
  const source = risk?.breadth ? 'Liquid market breadth' : 'All-screener breadth (fallback)';
  const book = bookError
    ? 'Book unavailable'
    : !bookAt
      ? 'Reading holdings…'
      : !trend.names.length
        ? 'No holdings'
        : !trend.known
          ? 'Holding trends unavailable'
          : trend.weak.length + '/' + trend.known + ' at or below 200 EMA';
  const link = (ticker: string) =>
    ticker.startsWith('BSE:') ? (
      ticker
    ) : (
      <a href={'/command-center?market=' + market + '&symbol=' + encodeURIComponent(ticker)}>{ticker}</a>
    );
  return (
    <div className="mc-dashboard" data-testid="market-context">
      <style>{`
  .mc-dashboard{flex:1 0 100%;min-width:0;font-size:12px;line-height:1.55;white-space:normal;overflow-wrap:anywhere}
  .mc-dashboard>button{width:100%;display:flex;align-items:center;gap:4px 16px;flex-wrap:wrap;text-align:left;background:var(--mc-bg-1,transparent);border:1px solid var(--mc-border-1,#8886);color:inherit;border-radius:6px;padding:5px 9px;font:inherit;cursor:pointer}
  .mc-dashboard a{color:inherit;text-decoration:underline;text-underline-offset:2px}
  .mc-dashboard section>a:first-child{display:block;font-weight:700;margin-bottom:4px}
  .mc-dashboard small{display:block;font-size:11px;margin-top:3px;opacity:.85}
  .mc-dashboard-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:12px;max-height:30vh;overflow:auto;padding:8px 10px}
  @media(max-width:650px){.mc-dashboard .mc-wide{display:none}}
  `}</style>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="mc-dash-details"
        onClick={() => show((v) => !v)}
      >
        <b>
          {expanded ? '▾' : '▸'} Today ·{' '}
          {risk?.label ?? (risk === undefined ? 'Checking market…' : 'Regime unavailable')}
        </b>
        <span>{book}</span>
        <span>
          {due.length} {due.length === 1 ? 'review' : 'reviews'} due
        </span>
        <span className="mc-wide">
          {source} · &gt;50DMA <b>{display(a50)}</b> · &gt;200DMA <b>{display(a200)}</b> ·{' '}
          {stamp(risk?.breadth ? risk.at : builtAt)}
        </span>
        <strong style={{ marginLeft: 'auto' }}>{expanded ? 'Close' : 'Indices & alerts'}</strong>
      </button>
      <div id="mc-dash-details" hidden={!expanded}>
        {expanded && (
          <div
            className="mc-dashboard-grid"
            tabIndex={0}
            role="region"
            aria-label="Market and portfolio overview"
          >
            <section>
              <a href={'/market-leadership?market=' + route}>Market Leadership ↗</a>
              {risk?.benches.length ? (
                risk.benches.map((b) => (
                  <div key={b.name}>
                    {b.name}{' '}
                    <b>
                      {b.close.toLocaleString(market === 'IN' ? 'en-IN' : 'en-US', {
                        maximumFractionDigits: 2,
                      })}
                    </b>{' '}
                    {delta(b.ret?.d1)} · {b.last}
                  </div>
                ))
              ) : risk === undefined ? (
                'Reading indices…'
              ) : (
                <div>
                  Current indices unavailable{' '}
                  <button type="button" className="mc-cc-btn" onClick={() => retry((i) => i + 1)}>
                    Retry
                  </button>
                </div>
              )}
              <div>
                {source} · &gt;50DMA {display(a50)} · &gt;200DMA {display(a200)}
              </div>
              <small>
                {risk?.breadth
                  ? risk.breadth.n + ' liquid shares'
                  : fresh
                    ? 'Measured 50 / 200 · ' +
                      breadth.sma50.known +
                      ' / ' +
                      breadth.sma200.known +
                      ' of ' +
                      breadth.universe
                    : 'Current breadth unavailable'}{' '}
                · {stamp(risk?.breadth ? risk.at : builtAt)}
              </small>
              {risk && (
                <small>
                  Distribution days {risk.distribution ?? 'unavailable'} · computed {stamp(risk.computed)}
                </small>
              )}
            </section>
            <section>
              <a href={market === 'IN' ? '/portfolio' : '/us-portfolio-book'}>Portfolio Book ↗</a>
              {bookError || book}
              {bookError && (
                <button
                  type="button"
                  className="mc-cc-btn"
                  onClick={() => window.dispatchEvent(new Event('mc:portfolio:updated'))}
                >
                  Retry book
                </button>
              )}
              {!!trend.names.length && (
                <div>
                  {trend.names.length} held · {trend.names.length - trend.known} unmeasured
                </div>
              )}
              {trend.weak.slice(0, 6).map((t) => (
                <span key={t}>{link(t)} </span>
              ))}
              <small>
                Book read {stamp(bookAt)}
                <br />
                Screener close vs daily EMA · {session}
                <br />
                Snapshot · {stamp(builtAt)}
              </small>
            </section>
            <section>
              <b>Reviews due · {today}</b>
              {due.length ? (
                due.slice(0, allDue ? due.length : 5).map((x) => (
                  <div key={x.ticker}>
                    {link(x.ticker)} · {x.next} {x.risk}
                    <small>Checkpoint · {stamp(x.at)}</small>
                  </div>
                ))
              ) : (
                <div>No checkpoints due on this device.</div>
              )}
              {due.length > 5 && (
                <button type="button" className="mc-cc-btn" onClick={() => showAll((v) => !v)}>
                  {allDue ? 'Show first 5' : 'Show all ' + due.length + ' due'}
                </button>
              )}
              <small>Local review dates · earliest first</small>
            </section>
            <Alerts market={market} stamp={stamp} />
          </div>
        )}
      </div>
    </div>
  );
}
