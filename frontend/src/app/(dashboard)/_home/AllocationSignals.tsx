'use client';

import { useEffect, useState } from 'react';
import { pollWhenVisible } from '@/lib/client-fetch';
import { marketDate } from '@/lib/exchange-calendar';
import { ALLOCATION_INDICATORS, ALLOCATION_RULES, type AllocationIndicator, type AllocationOverview, type AllocationState } from '@/lib/allocation-signals';
import NavLink from '@/components/NavLink';
import styles from './AllocationSignals.module.css';

const { NDFI, ESTH } = ALLOCATION_RULES;
const sessionLabel = (t: number) => new Date(t).toLocaleDateString('en-GB', {
  timeZone: 'America/New_York', day: 'numeric', month: 'short',
});

type Tone = 'hold' | 'watch' | 'risk' | 'muted';
type Trigger = { level: number; direction: 'up' | 'down'; label: string; tone: Tone };

const usRaise: Trigger = { level: NDFI.alertAt, direction: 'up', label: 'Risk alert', tone: 'risk' };
const usClear: Trigger = { level: NDFI.clearAt, direction: 'down', label: 'Clear alert', tone: 'hold' };
const indiaExit: Trigger = { level: ESTH.cashAt, direction: 'up', label: '100% cash', tone: 'risk' };
const indiaPartial: Trigger = { level: ESTH.partialAt, direction: 'down', label: '60% equity', tone: 'watch' };
const indiaFull: Trigger = { level: ESTH.fullAt, direction: 'down', label: '100% equity', tone: 'hold' };
const levels = { NDFI: [usClear, usRaise], ESTH: [indiaFull, indiaPartial, indiaExit] };
const signs = { hold: '✓', watch: '◐', risk: '!', muted: '–' };

type Action = { title: string; detail: string; tone: Tone; next: Trigger[] };

function currentAction(id: AllocationIndicator, state: AllocationState): Action {
  if (id === 'NDFI') {
    return state.risk
      ? { title: 'Review US risk', detail: 'The breadth alert is active. Review your US exposure.', tone: 'risk', next: [usClear] }
      : { title: 'No breadth action', detail: 'US breadth is clear. Follow your usual allocation rules.', tone: 'hold', next: [usRaise] };
  }
  switch (state.equity) {
    case 0:
      return { title: 'Stay in cash', detail: 'Paper target · 100% cash', tone: 'risk', next: [indiaPartial, indiaFull] };
    case ESTH.partialEquity:
      return { title: 'Hold 60% equity', detail: 'Paper target · 60% equity / 40% cash', tone: 'watch', next: [indiaFull, indiaExit] };
    case 100:
      return { title: 'Stay fully invested', detail: 'Paper target · 100% equity', tone: 'hold', next: [indiaExit] };
    default:
      return { title: 'Wait for a signal', detail: 'The paper tracker has yet to establish a target.', tone: 'muted', next: [indiaExit, indiaFull] };
  }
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
        {levels[id].map(t => (
          <span key={t.level} className={styles.tick} data-tone={t.tone} data-next={next.includes(t)}
            style={{ left: `${t.level}%` }} />
        ))}
        {state && <span className={styles.marker} style={{ left: `${state.value}%` }} />}
      </div>
      <div className={styles.scaleEnds} aria-hidden="true"><span>0</span><span>100</span></div>
    </div>
  );
}

function BreadthCard({ id, state, expectedSession, failed }: {
  id: AllocationIndicator; state?: AllocationState; expectedSession?: string; failed: boolean;
}) {
  const late = !!state && !!expectedSession && marketDate('US', new Date(state.at)) < expectedSession;
  const paused = failed || late;
  const action = state && !paused ? currentAction(id, state) : null;
  const tone = action?.tone ?? (paused ? 'watch' : 'muted');
  const title = action?.title ?? (paused ? 'Wait for a fresh reading' : 'Waiting for first reading');
  const detail = action?.detail ?? (state
    ? 'The scale shows the last available session.'
    : failed ? 'The data feed could not be reached.' : 'The signal uses the completed US session.');
  const next = action?.next ?? [];

  return (
    <article className={styles.card} data-tone={tone} aria-labelledby={`breadth-${id}`}>
      <header className={styles.cardHead}>
        <h3 id={`breadth-${id}`}><span aria-hidden="true">{id === 'NDFI' ? '🇺🇸' : '🇮🇳'}</span> {id === 'NDFI' ? 'US risk alert' : 'India paper tracker'}</h3>
        <a href={`https://www.tradingview.com/symbols/INDEX-${id}/`} target="_blank" rel="noopener noreferrer"
          title={ALLOCATION_RULES[id].title}>{id} <span aria-hidden="true">↗</span></a>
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
          <ul>{levels[id].map(t => <li key={t.level}>{levelLabel(t)} · {t.label}</li>)}</ul>
          <p>Triggers use the session high or low. {id === 'NDFI' ? 'If both levels are touched, the risk alert takes priority.' : 'Paper changes apply at the next open. If both directions trigger, cash takes priority.'}</p>
          {state?.bothTouched && <p>Both directions triggered in the displayed session.</p>}
        </details>
      </footer>
    </article>
  );
}

export function MarketBreadthCards({ data, failed = false }: { data: AllocationOverview | null; failed?: boolean }) {
  return (
    <section id="allocation-signals" aria-labelledby="allocation-title" className={styles.section}>
      <div className={styles.heading}>
        <div><h2 id="allocation-title">Market breadth</h2><span>TradingView · US session close</span></div>
        <NavLink href="/price-alerts">Alert history <span aria-hidden="true">→</span></NavLink>
      </div>
      <div className={styles.grid}>
        {ALLOCATION_INDICATORS.map(id => (
          <BreadthCard key={id} id={id} state={data?.states[id]} expectedSession={data?.expectedSession} failed={failed} />
        ))}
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
