'use client';
import { useEffect, useState } from 'react';
import { visibleUpdates } from '@/lib/visible-updates';
import type { DecisionPulse } from '@/lib/screener/decision-pulse';
import type { Idea } from './IdeasList';
import UpdateStatus from './UpdateStatus';
import styles from './InvestorOverview.module.css';
type Market = 'IN' | 'US';
type Focus = { m: Market; sym: string; href: string; kind: string; head: string; eur: number | null };
const day = (v: string) =>
  new Date(v + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmt = (n: number) => n.toLocaleString('en-GB');
const percent = (n: number, d: number) => Math.round((n * 100) / d) + '%';
const tickerUrl = (m: Market, t: string) =>
  '/command-center?market=' + m + '&symbol=' + encodeURIComponent(t);
const initials = (m: Market) => (m === 'IN' ? 'India' : 'US');

function MarketRead({ m }: { m: Market }) {
  const [p, setP] = useState<DecisionPulse | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(
    () =>
      visibleUpdates(async (signal) => {
        try {
          const res = await fetch('/api/v1/stock-screener?view=pulse&market=' + m, {
            cache: 'no-store',
            signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
          });
          if (!res.ok) throw Error();
          const data = await res.json();
          if (signal.aborted) return false;
          if (
            !data.ok ||
            data.market !== m ||
            !(data.total > 0) ||
            !data.session ||
            !(
              data.active <= data.checked &&
              data.checked <= data.total &&
              data.above <= data.observed &&
              data.observed <= data.total
            )
          )
            throw Error();
          setP(data);
          setFailed(false);
          return !!data.checked;
        } catch {
          if (!signal.aborted) setFailed(true);
          return false;
        }
      }, 180_000),
    [m],
  );
  const sector = p?.leading;
  return (
    <div className={styles.market}>
      <div>
        <strong>{initials(m)}</strong>
        <small>{p ? 'Close · ' + day(p.session) : failed ? 'Unavailable' : 'Checking…'}</small>
        {failed && <small className={styles.warn}>Retrying{p ? ' · last read' : ''}</small>}
      </div>
      <a href={'/command-center?market=' + m + '&screen=ipo-vwap-cross'}>
        <b>{p?.checked ? fmt(p.active) : '—'} IPO reclaims</b>
        <small>
          {p?.latest
            ? p.latest.ticker + ' · ' + day(p.latest.day) + ' · +' + p.latest.pct.toFixed(1) + '% vs VWAP'
            : p?.checked
              ? 'None active in 30 days'
              : 'Waiting for history'}
        </small>
        {p && (
          <small>
            {fmt(p.checked)} of {fmt(p.total)} checked
          </small>
        )}
      </a>
      <a href="/market-leadership">
        <b>{p?.observed ? percent(p.above, p.observed) : '—'} above EMA 200</b>
        {p && (
          <small>
            {fmt(p.above)} of {fmt(p.observed)} measured
          </small>
        )}
        {sector && (
          <small title="Highest share above EMA 200 among sectors with at least 10 measured stocks">
            Top breadth · {sector.name} {sector.above}/{sector.observed}
          </small>
        )}
      </a>
    </div>
  );
}

export default function InvestorOverview({
  scope,
  actions,
  ready,
  incomplete,
  ideas,
  ideaAt,
  soon,
  book,
  now,
  priceAt,
  complete,
  onActions,
}: {
  scope: Market | 'BOTH';
  actions: Focus[];
  ready: boolean;
  incomplete: boolean;
  ideas: Idea[];
  ideaAt?: string;
  soon: { sym: string; m: Market; days: number }[];
  book: Record<
    Market,
    { n: number; priced: number; compared: number; day: number; prevValue: number }
  > | null;
  complete: Record<Market, boolean>;
  now: Date | null;
  priceAt: Record<Market, number | null>;
  onActions: () => void;
}) {
  const [detail, setDetail] = useState(false);
  const markets: Market[] = scope === 'BOTH' ? ['IN', 'US'] : [scope];
  const lead = actions[0],
    idea = ideas[0];
  const event = soon.filter((e) => e.days >= 0).sort((a, b) => a.days - b.days)[0];
  const age = now && ideaAt ? (now.getTime() - Date.parse(ideaAt)) / 3600000 : null;
  const old = age === null || !Number.isFinite(age) || age > 24 || age < -0.1;
  const m = scope === 'US' ? 'US' : 'IN';
  const cb = m === 'US' ? '/us-conviction-beats?' : '/watchlists?tab=conviction&';
  return (
    <section aria-label="Investor overview" className={styles.wrap}>
      <div className={styles.head}>
        <h2>Review first</h2>
        {markets.map((mk) => {
          const b = book?.[mk],
            stamp = priceAt[mk];
          const valid =
            b &&
            stamp &&
            b.prevValue > 0 &&
            complete[mk] &&
            b.compared === b.n &&
            now &&
            now.getTime() - stamp < 15 * 60_000;
          return (
            <a key={mk} href={mk === 'IN' ? '/portfolio' : '/us-portfolio-book'}>
              {initials(mk)} book ·{' '}
              {valid
                ? (b.day > 0 ? '+' : '') + ((b.day / b.prevValue) * 100).toFixed(2) + '% vs prior close'
                : b
                  ? b.priced + '/' + b.n + ' priced'
                  : '…'}
            </a>
          );
        })}
      </div>
      <div className={styles.grid}>
        <button type="button" className={styles.tile} onClick={onActions}>
          <small>Actions · {ready ? actions.length + ' open' : 'checking'}</small>
          <strong>
            {lead
              ? lead.sym + ' · ' + lead.kind + (scope === 'BOTH' ? ' · ' + lead.m : '')
              : !ready
                ? 'Reading your book'
                : incomplete
                  ? 'Coverage incomplete'
                  : 'No new action'}
          </strong>
          <span>{lead ? lead.head : 'Review holdings and outstanding signals'}</span>
          {incomplete && lead && <small className={styles.warn}>Check data gaps</small>}
        </button>
        <a
          className={styles.tile}
          href={
            event
              ? event.m === 'IN'
                ? '/earnings-hub?tab=calendar'
                : '/us-earnings-opportunities'
              : '#home-act'
          }
        >
          <small>Held · next result</small>
          <strong>
            {event
              ? event.sym +
                ' · ' +
                (event.days === 0 ? 'today' : event.days === 1 ? 'tomorrow' : 'in ' + event.days + ' days')
              : ready
                ? incomplete
                  ? 'Check calendar'
                  : 'No date found'
                : 'Checking calendar'}
          </strong>
          <span>
            {event ? 'Review position size before earnings' : 'Check the calendar for missing dates'}
          </span>
        </a>
        <a className={styles.tile} href={idea ? tickerUrl(idea.m, idea.sym) : '#home-ideas'}>
          <small>Research · {idea ? initials(idea.m) : 'new names'}</small>
          <strong>
            {idea
              ? idea.sym +
                ' · ' +
                idea.sources.length +
                ' evidence ' +
                (idea.sources.length === 1 ? 'type' : 'types')
              : old
                ? 'Waiting for data'
                : 'No matching idea'}
          </strong>
          <span>
            {idea
              ? idea.warn ||
                (!old && idea.entry && idea.entryRisk != null
                  ? idea.entry + ' · stop ' + idea.entryRisk.toFixed(1) + '% below'
                  : idea.tag || 'Check the supporting facts')
              : 'See research filters'}{' '}
          </span>
          {old && idea && <small className={styles.warn}>Verify price and source date</small>}
        </a>
      </div>
      <div className={styles.markets}>
        {markets.map((mk) => (
          <MarketRead key={mk} m={mk} />
        ))}
      </div>
      <nav aria-label="Research shortcuts" className={styles.links}>
        <a href={cb + 'view=analytics'}>Transformations</a>
        <a href={cb + 'view=calls'}>Call review</a>
        <a href="/business-change?view=companies">Business change</a>
        <a href={'/bets?market=' + m}>Multibagger Bets</a>
        <a href="/charts">Charts + Watchlist</a>
        <a href="/market-leadership">Rotation</a>
        <a href={'/command-center?market=' + m}>Command Center</a>
      </nav>
      <details onToggle={(e) => setDetail(e.currentTarget.open)}>
        <summary>Sources and automatic updates</summary>
        {detail && <UpdateStatus key={scope} scope={scope} />}
        <p>
          Portfolio actions follow your open list. Earnings dates can change. Research uses the same ranking
          as New opportunities.{' '}
          {ideaAt && Number.isFinite(Date.parse(ideaAt))
            ? 'Intelligence updated ' + new Date(ideaAt).toLocaleString() + '.'
            : ''}
        </p>
        <p>
          Market figures check for new snapshots every three minutes while visible. IPO reclaims cover 30
          calendar days with no EMA filter. Breadth uses available completed closes. Sector comparisons
          require ten measured stocks. {scope === 'BOTH' ? 'Shortcuts with a market choice open India.' : ''}
        </p>
      </details>
    </section>
  );
}
