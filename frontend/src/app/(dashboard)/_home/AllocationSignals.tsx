'use client';

import { useEffect, useState } from 'react';
import { pollWhenVisible } from '@/lib/client-fetch';
import { marketDate } from '@/lib/exchange-calendar';
import { ALLOCATION_INDICATORS, ALLOCATION_RULES, INDIA_BREADTH_BANDS, INDIA_BREADTH_TEST, indiaBreadthBand, type AllocationIndicator, type AllocationOverview, type AllocationState, type IndiaBreadth } from '@/lib/allocation-signals';
import NavLink from '@/components/NavLink';
import styles from './AllocationSignals.module.css';

const { NDFI } = ALLOCATION_RULES;
const sessionLabel = (t: number) => new Date(t).toLocaleDateString('en-GB', {
  timeZone: 'America/New_York', day: 'numeric', month: 'short',
});

type Tone = 'hold' | 'watch' | 'risk' | 'muted';
type Trigger = { level: number; direction: 'up' | 'down'; label: string; tone: Tone };

const paperTriggers = (rule: (typeof ALLOCATION_RULES)[AllocationIndicator]) => ({
  cash: { level: rule.cashAt, direction: 'up', label: '100% cash', tone: 'risk' },
  partial: { level: rule.partialAt, direction: 'down', label: `${rule.partialEquity}% equity`, tone: 'watch' },
  full: { level: rule.fullAt, direction: 'down', label: '100% equity', tone: 'hold' },
} satisfies Record<string, Trigger>);
const triggers = { NDFI: paperTriggers(NDFI), ESTH: paperTriggers(ALLOCATION_RULES.ESTH) };
const signs = { hold: '✓', watch: '◐', risk: '!', muted: '–' };

type Action = { title: string; detail: string; tone: Tone; next: Trigger[] };

function currentAction(id: AllocationIndicator, state: AllocationState): Action {
  const { cash, partial, full } = triggers[id];
  const { equity } = state;
  if (equity == null) {
    return { title: 'Wait for a signal', detail: 'The paper tracker has yet to establish a target.', tone: 'muted', next: [cash, full] };
  }
  const detail = `Paper target · ${equity}% equity / ${100 - equity}% cash`;
  switch (equity) {
    case 0:
      return { title: 'Stay in cash', detail, tone: 'risk', next: [partial, full] };
    case 100:
      return { title: 'Stay fully invested', detail, tone: 'hold', next: [cash] };
    default:
      return { title: `Hold ${equity}% equity`, detail, tone: 'watch', next: [full, cash] };
  }
}

function scaleLevels(id: AllocationIndicator) {
  const { cash, partial, full } = triggers[id];
  return [full, partial, cash];
}

function levelLabel(t: Trigger) {
  return `${t.direction === 'up' ? '≥' : '≤'} ${t.level}`;
}

function BreadthScale({ id, state, next }: { id: AllocationIndicator; state?: AllocationState; next: Trigger[] }) {
  return (
    <div className={styles.scale}>
      <div className={styles.scaleCaption}>
        <span>Last close <strong>{state ? state.value.toFixed(2) : '—'}</strong></span>
        {state && <span>Session range <strong>{state.low.toFixed(2)}–{state.high.toFixed(2)}</strong></span>}
      </div>
      <div className={styles.track} aria-hidden="true">
        {state && <span className={styles.range} style={{ left: `${state.low}%`, width: `${state.high - state.low}%` }} />}
        {scaleLevels(id).map(t => (
          <span key={t.level} className={styles.tick} data-tone={t.tone} data-next={next.includes(t)}
            style={{ left: `${t.level}%` }} />
        ))}
        {state && <span className={styles.marker} style={{ left: `${state.value}%` }} />}
      </div>
      <div className={styles.scaleEnds} aria-hidden="true"><span>0</span><span>100</span></div>
    </div>
  );
}

function BreadthCard({ id, state, expectedSession, failed, loading }: {
  id: AllocationIndicator; state?: AllocationState; expectedSession?: string; failed: boolean; loading?: boolean;
}) {
  const late = !!state && !!expectedSession && marketDate('US', new Date(state.at)) < expectedSession;
  const loadingUsTarget = id === 'NDFI' && state?.equity === null;
  const paused = failed || late;
  const action = state && !paused && !loadingUsTarget ? currentAction(id, state) : null;
  const tone = action?.tone ?? (paused ? 'watch' : 'muted');
  const title = action?.title ?? (paused ? 'Wait for a fresh reading' : loadingUsTarget ? 'Building US paper target' : loading ? 'Loading…' : 'Waiting for first reading');
  const detail = action?.detail ?? (state
    ? 'The scale shows the last available session.'
    : failed ? 'The data feed could not be reached.' : 'The signal uses the completed US session.');
  const next = action?.next ?? [];

  return (
    <article className={styles.card} data-tone={tone} aria-labelledby={`breadth-${id}`}>
      <header className={styles.cardHead}>
        <h3 id={`breadth-${id}`}><span aria-hidden="true">🇺🇸</span> US paper tracker</h3>
        <a href={`https://www.tradingview.com/symbols/INDEX-${id}/`} target="_blank" rel="noopener noreferrer"
          title={ALLOCATION_RULES[id].title}>{id}</a>
      </header>
      <div className={styles.action}>
        <span className={styles.icon} aria-hidden="true">{signs[tone]}</span>
        <div><p className={styles.actionTitle}>{title}</p><p className={styles.detail}>{detail}</p></div>
      </div>
      <BreadthScale id={id} state={state} next={next} />
      {next.length > 0 && (
        <div className={styles.next}>
          <span className={styles.nextLabel}>Watch next</span>
          <ul>{next.map(t => (
            <li key={t.level} data-tone={t.tone}><b>{levelLabel(t)}</b><span>{t.label}</span></li>
          ))}</ul>
        </div>
      )}
      <footer className={styles.foot}>
        <span>{state ? `${paused ? 'Last available' : 'Session'} · ${sessionLabel(state.at)} ET` : 'TradingView'}</span>
        <details>
          <summary>Trigger rules</summary>
          <ul>{scaleLevels(id).map(t => <li key={t.level}>{levelLabel(t)} · {t.label}</li>)}</ul>
          <p>Cash triggers on the session high. Re-entry uses the session low and only applies after an exit.
            If both directions trigger, cash takes priority. Paper changes apply at the next open.</p>
          {id === 'NDFI' && <p>The US risk alert is active while the paper target is all cash.</p>}
          {state?.bothTouched && <p>Both directions triggered in the displayed session.</p>}
        </details>
      </footer>
    </article>
  );
}

const signed = (v: number, unit = '%') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}${unit}`;
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** India: a reading, not a cash rule. The old rule read a US index and, tested on Indian breadth, did worse than holding. */
function IndiaBreadthCard({ india, failed, loading }: { india?: IndiaBreadth | null; failed: boolean; loading: boolean }) {
  const band = india ? indiaBreadthBand(india.a200) : null;
  const tone: Tone = !india || !band ? 'muted' : india.a200 >= 60 ? 'hold' : india.a200 >= 45 ? 'watch' : 'risk';
  const t = INDIA_BREADTH_TEST;
  return (
    <article className={styles.card} data-tone={tone} aria-labelledby="breadth-IN">
      <header className={styles.cardHead}>
        <h3 id="breadth-IN"><span aria-hidden="true">🇮🇳</span> India breadth</h3>
        <NavLink href="/market-leadership?market=india">Details</NavLink>
      </header>
      <div className={styles.action}>
        <span className={styles.icon} aria-hidden="true">{signs[tone]}</span>
        <div>
          <p className={styles.actionTitle}>{india && band ? `${band.label}: ${india.a200.toFixed(0)} of 100 companies above their 200-day average` : loading ? 'Loading…' : 'No reading yet'}</p>
          <p className={styles.detail}>{india ? <>
            {india.weekAgo ? `${signed(india.a200 - india.weekAgo.a200, ' points')} since ${dayLabel(india.weekAgo.d)}` : 'No reading from a week ago'}
            {india.a50 != null && ` · ${india.a50.toFixed(0)} of 100 above the 50-day`}
          </> : failed ? 'The data could not be reached.' : 'Written once a day by our screener.'}</p>
        </div>
      </div>
      <div className={styles.scale}>
        <div className={styles.scaleCaption}><span>Above the 200-day <strong>{india ? `${india.a200.toFixed(1)}%` : '—'}</strong></span></div>
        <div className={styles.track} aria-hidden="true">
          {INDIA_BREADTH_BANDS.slice(1).map(b => <span key={b.from} className={styles.tick} data-tone="muted" style={{ left: `${b.from}%` }} />)}
          {india && <span className={styles.marker} style={{ left: `${india.a200}%` }} />}
        </div>
        <div className={styles.scaleEnds} aria-hidden="true"><span>0</span><span>100</span></div>
      </div>
      {band && <div className={styles.next}><span className={styles.nextLabel}>
        After past month-ends in this band, the Nifty 500 moved {signed(band.avg3m)} on average over 3 months and rose {band.up} of {band.cases} times.
      </span></div>}
      <footer className={styles.foot}>
        <span>{india ? `Our screener · ${dayLabel(india.d)}` : 'Our screener'}</span>
        <details>
          <summary>Why no cash rule</summary>
          <p>This card used to follow ESTH, which counts US companies. We tested the same levels (all cash at 80, back in at 65 and 30) on
            Indian breadth, {t.from} to {t.to}: the rule made {signed(t.rulePct)} and holding the Nifty 500 made {signed(t.holdPct)}. The
            rule&apos;s deepest fall was {signed(t.ruleMaxFall)} against {signed(t.holdMaxFall)}. So the reading is shown without a signal.</p>
          <p>Month-end data ({t.months} readings, StockScans breadth of companies above ₹1,000 Cr), cash at 0.5% a month, no costs or tax.
            Few cases in each band: a description, not a forecast.</p>
        </details>
      </footer>
    </article>
  );
}

export function MarketBreadthCards({ data, failed = false }: { data: AllocationOverview | null; failed?: boolean }) {
  return (
    <section id="allocation-signals" aria-labelledby="allocation-title" className={styles.section}>
      <div className={styles.heading}>
        <div><h2 id="allocation-title">Market breadth</h2><span>how many companies are rising · can disagree with the market regime above</span></div>
        <NavLink href="/price-alerts">Alert history <span aria-hidden="true">→</span></NavLink>
      </div>
      <div className={styles.grid}>
        {ALLOCATION_INDICATORS.map(id => (
          <BreadthCard key={id} id={id} state={data?.states[id]} expectedSession={data?.expectedSession} failed={failed} loading={!data && !failed} />
        ))}
        <IndiaBreadthCard india={data?.india} failed={failed} loading={!data && !failed} />
      </div>
    </section>
  );
}

export default function AllocationSignals() {
  const [data, setData] = useState<AllocationOverview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const lifetime = new AbortController();
    const stop = pollWhenVisible(() => {
      void fetch('/api/v1/allocation-signals', { cache: 'no-store', signal: lifetime.signal }).then(async r => {
        if (!r.ok) throw new Error('Allocation unavailable');
        const result: AllocationOverview = await r.json();
        if (!lifetime.signal.aborted) { setData(result); setFailed(false); }
      }).catch(() => { if (!lifetime.signal.aborted) setFailed(true); });
    }, 60_000, { runImmediately: true });
    return () => { stop(); lifetime.abort(); };
  }, []);
  return <MarketBreadthCards data={data} failed={failed} />;
}
