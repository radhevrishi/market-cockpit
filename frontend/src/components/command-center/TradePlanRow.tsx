'use client';
import { useState } from 'react';
import { createAlertApi } from '@/lib/alerts/client';
import type { TradePlan } from '@/lib/command-center/buy-score';

export default function TradePlanRow({
  plan,
  m,
  t,
  source,
}: {
  source: string;
  plan: TradePlan;
  m: 'US' | 'IN';
  t: string;
}) {
  const [busy, setBusy] = useState(false);
  const [entry, setEntry] = useState<{ ok: boolean; error?: string }>();
  const [stop, setStop] = useState<{ ok: boolean; error?: string }>();
  const complete = entry?.ok && stop?.ok;
  const px = (v: number) =>
    (m === 'IN' ? '₹' : '$') +
    v.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: v < 100 ? 2 : 1 });
  const alerts = async () => {
    if (busy || complete) return;
    setBusy(true);
    try {
      const base = {
        target: { kind: 'ticker' as const, id: `${m}:${t}`, label: t },
        interval: 'D' as const,
        trigger: 'once' as const,
        session: 'regular' as const,
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        notify: { app: true as const, toast: true, browser: true, telegram: true, email: false, push: true },
      };
      if (!entry?.ok)
        setEntry(
          await createAlertApi({
            ...base,
            name: `${t} buy point`,
            conditions: [{ type: 'price_cross_up', value: Math.round(plan.entry * 100) / 100 }],
            message: `Command Center: ${t} crossed the buy point ${px(plan.entry)} — stop ${px(plan.stop)}.`,
          }),
        );
      if (!stop?.ok)
        setStop(
          await createAlertApi({
            ...base,
            name: `${t} stop`,
            conditions: [{ type: 'price_cross_down', value: Math.round(plan.stop * 100) / 100 }],
            message: `Command Center: ${t} hit the stop ${px(plan.stop)}.`,
          }),
        );
    } finally {
      setBusy(false);
    }
  };
  const q = encodeURIComponent(t);
  return (
    <div className="mc-cc-plan">
      <span>
        <b>Plan</b> · buy {px(plan.entry)} <span className="dim">({plan.entryNote})</span>
      </span>
      <span>
        stop {px(plan.stop)} <span className="dim">(−{plan.riskPct}%)</span>
      </span>
      <span>
        target {px(plan.target)} <span className="dim">(3R)</span>
      </span>
      <span title="Position size so a stop-out costs 1% of the account">
        size {plan.sizePct}% <span className="dim">of account at 1% risk</span>
      </span>
      {plan.earningsInDays != null && (
        <span
          style={{ color: plan.earningsWarn ? '#F23645' : undefined }}
          title="Estimated: last results + 91 days"
        >
          {plan.earningsWarn ? '⚠ ' : ''}results ~
          {plan.earningsInDays <= 0 ? 'due now' : `in ${plan.earningsInDays}d`}
        </span>
      )}
      <button
        type="button"
        className="mc-cc-btn"
        onClick={alerts}
        disabled={busy || complete}
        title="Two price alerts: buy point crossed up, stop crossed down (30 days)"
      >
        {busy ? 'Saving…' : complete ? 'Alerts saved' : entry || stop ? 'Retry failed alerts' : '🔔 Alerts'}
      </button>
      <span role="status">
        {entry && 'Entry ' + (entry.ok ? 'saved' : 'failed · ' + (entry.error || 'unconfirmed'))}{' '}
        {stop && 'Stop ' + (stop.ok ? 'saved' : 'failed · ' + (stop.error || 'unconfirmed'))}
      </span>
      <span className="dim">Screen plan · {source || 'quote date unavailable'}</span>
      <a className="mc-cc-btn" href={`/charts?m=${m}&t=${q}`} target="_blank" rel="noreferrer">
        Full chart
      </a>
      <a className="mc-cc-btn" href={`/company-lab?add=${m}:${q}`} target="_blank" rel="noreferrer">
        Company Lab
      </a>
      <a className="mc-cc-btn" href={`/news?search=${q}`} target="_blank" rel="noreferrer">
        News
      </a>
    </div>
  );
}
