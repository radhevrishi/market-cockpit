'use client';

import { useEffect, useState } from 'react';
import { pollWhenVisible } from '@/lib/client-fetch';
import { marketDate } from '@/lib/exchange-calendar';
import { ALLOCATION_INDICATORS, ALLOCATION_RULES, type AllocationOverview } from '@/lib/allocation-signals';
import NavLink from '@/components/NavLink';

const sessionLabel = (t: number) => new Date(t).toLocaleDateString('en-GB', { timeZone: 'America/New_York', day: 'numeric', month: 'short' });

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

  return (
    <section id="allocation-signals" aria-labelledby="allocation-title" style={{ marginBottom: 16, scrollMarginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 7 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <h2 id="allocation-title" style={{ fontSize: 17, margin: 0 }}>Market breadth</h2>
          <span style={{ fontSize: 12, color: 'var(--mc-text-3)' }}>TradingView · US session close</span>
        </div>
        <NavLink href="/price-alerts" style={{ color: 'var(--mc-cyan)', fontSize: 12 }}>Alert history →</NavLink>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))', gap: 10 }}>
        {ALLOCATION_INDICATORS.map(id => {
          const rule = ALLOCATION_RULES[id], state = data?.states[id];
          const advisory = 'alertAt' in rule;
          const equity = state?.equity;
          const late = !!state && (failed || marketDate('US', new Date(state.at)) < (data?.expectedSession ?? ''));
          const tone = late || state?.risk || equity === 0 ? 'var(--mc-warn)' : 'var(--mc-cyan)';
          return (
            <div key={id} style={{ border: '1px solid var(--mc-border-1)', borderLeft: `3px solid ${tone}`, borderRadius: 8, background: 'var(--mc-bg-1)', padding: '9px 12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                <b>{advisory ? 'US risk alert' : 'India paper tracker'}</b>
                <a href={`https://www.tradingview.com/symbols/INDEX-${id}/`} target="_blank" rel="noopener noreferrer"
                  title={rule.title} style={{ color: 'var(--mc-cyan)', fontSize: 13 }}>{id}{state && ` · ${state.value.toFixed(2)}`}</a>
              </div>
              <div style={{ fontSize: 'clamp(16px, 2vw, 21px)', color: tone, fontWeight: 800, marginTop: 3, fontVariantNumeric: 'tabular-nums' }}>
                {advisory && state?.risk != null ? (state.risk ? 'Risk alert active' : 'Risk alert clear')
                  : equity != null && !advisory ? `Paper target · ${equity}% equity · ${100 - equity}% cash`
                    : failed ? 'Reading unavailable' : state && !advisory ? 'Waiting for a paper allocation trigger' : 'Waiting for first reading'}
              </div>
              <div style={{ marginTop: 3, color: 'var(--mc-text-3)', fontSize: 12 }}>
                {state ? <>{late ? 'Last available' : 'Session'} · {sessionLabel(state.at)} ET
                  {state.changedAt && state.changedAt !== state.at ? ` · Signal since ${sessionLabel(state.changedAt)}` : ''}
                  {state.bothTouched && (advisory ? ' · Alert priority after both levels touched' : ' · Cash priority after both levels touched')}</> : rule.title}
              </div>
              <details style={{ marginTop: 5, fontSize: 12, color: 'var(--mc-text-2)' }}>
                <summary style={{ cursor: 'pointer' }}>{advisory ? 'Alert rules' : 'Paper allocation rules'}</summary>
                <div style={{ padding: '3px 0' }}>{advisory
                  ? `Risk alert at ${rule.alertAt}. Clear at ${rule.clearAt}.`
                  : `Next-open paper target. Cash at ${rule.cashAt}. After an exit, ${rule.partialEquity}% equity at ${rule.partialAt} and full equity at ${rule.fullAt}.`}</div>
                {state && <div>Session range {state.low.toFixed(2)}–{state.high.toFixed(2)}.</div>}
              </details>
            </div>
          );
        })}
      </div>
    </section>
  );
}
