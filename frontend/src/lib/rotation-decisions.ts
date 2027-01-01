import type { GroupRow } from './rotation-engine/types';
import type { MomentumWindow } from './rotation-engine/view';
import type { Cycle } from './market-leadership/perf';
import type { MarketPayload } from './market-leadership/server';

export function changeLabel(n: number | null | undefined, unit = ' pp') {
  return n == null || !Number.isFinite(n) ? '—' : (n > 0 ? '+' : '') + Number(n.toFixed(1)) + unit;
}

export function groupFocus(ordered: GroupRow[], period: MomentumWindow, selected?: string | null) {
  const valid = ordered.filter((x) => x[period] != null && Number.isFinite(x[period]));
  const first = valid[0];
  const last = valid[valid.length - 1];
  const pick = valid.find((x) => x.id === selected);
  const picks = pick ? [pick, first, last] : [first, last];
  return [...new Set(picks.filter(Boolean))].map((g) => {
    const lead = g[period]!;
    const thin = g.a50 != null && g.a50 < 50;
    return {
      id: g.id,
      name: g.name,
      label:
        g.id === selected ? 'Selected' : g === first ? 'Highest relative return' : 'Lowest relative return',
      numbers:
        changeLabel(lead) +
        ' · ' +
        (g.coverage?.[period] == null ? g.n + ' members' : g.coverage[period] + ' measured') +
        ' · ' +
        (g.a50 == null ? 'Breadth unknown' : Math.round(g.a50) + '% above 50-day'),
      risk: lead < 0 || thin,
      check:
        g.a50 == null
          ? 'Check participation before relying on the ranking.'
          : thin
            ? 'Fewer than half above the 50-day line. Check concentration.'
            : lead > 0
              ? 'Check whether the leading members also have earnings support.'
              : 'Watch for a positive return relative to the index.',
    };
  });
}

export function riskFocus(p: MarketPayload) {
  const known = p.recovery.checks.filter((c) => c.state !== 'unknown');
  const met = known.filter((c) => c.state === 'met');
  const b = p.breadth;
  const delta = b?.a50 != null && b.a50Prev != null ? b.a50 - b.a50Prev : null;
  return [
    {
      label: 'Risk posture',
      name: p.posture.label,
      numbers:
        'Risk · ' +
        p.posture.level +
        ' · ' +
        (p.health ? p.health.healthy + '/' + p.health.n + ' leaders healthy' : 'Leader health unknown'),
      check: p.posture.worsen[0]
        ? 'Watch for ' + p.posture.worsen[0]
        : p.posture.watch[0] || 'Check the latest benchmark close.',
      risk: ['High', 'Elevated'].includes(p.posture.level),
    },
    {
      label: 'Participation',
      name: b?.a50 != null ? Number(b.a50.toFixed(1)) + '% above 50-day' : '50-day breadth unknown',
      numbers: b ? b.adv + ' up · ' + b.dec + ' down · ' + b.n + ' tracked' : 'No breadth data',
      risk: delta != null && delta < 0,
      check:
        delta != null ? 'Change vs prior close ' + changeLabel(delta) + '.' : 'Prior comparison unavailable.',
    },
    {
      label: 'Recovery',
      name: met.length + '/' + known.length + ' known checks met',
      numbers: p.recovery.checks.length - known.length + ' unmeasured · ' + p.recovery.stage,
      check: known.find((c) => c.state === 'not-met')?.label
        ? 'Still open · ' + known.find((c) => c.state === 'not-met')!.label
        : p.posture.improve[0] || 'Recheck on the next close.',
      risk: known.length === 0,
    },
  ];
}

export function cycleFocus(rows: Cycle[]) {
  const done = rows.filter((c) => !c.current);
  const gains = done
    .map((c) => c.gainPct)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const fall = done
    .map((c) => c.fall?.depthPct)
    .filter((n): n is number => n != null && Number.isFinite(n))
    .map(Math.abs);
  const middle = gains.length
    ? (gains[Math.floor((gains.length - 1) / 2)] + gains[Math.floor(gains.length / 2)]) / 2
    : null;
  const recent = rows[rows.length - 1];
  if (!recent) return [];
  return [
    {
      label: recent.current ? 'Current cycle · to peak' : 'Last completed run',
      name: changeLabel(recent.gainPct, '%') + ' in ' + recent.months + ' months',
      numbers: recent.start + ' → ' + recent.peak,
      check: recent.ledBy.length
        ? 'Led by ' +
          recent.ledBy
            .slice(0, 2)
            .map((x) => x.name)
            .join(' and ')
        : 'Sector leaders unavailable.',
    },
    {
      label: done.length + ' completed runs',
      name: middle == null ? 'No median available' : changeLabel(middle, '%') + ' median gain',
      numbers: fall.length
        ? 'Worst subsequent decline ' + changeLabel(-Math.max(...fall), '%')
        : 'Subsequent decline unavailable',
      check: 'Runs use weekly closes and a 20% drawdown threshold. Peaks are identified in hindsight.',
      risk: true,
    },
  ];
}

export function activeHolding(quantity: unknown, listing?: unknown) {
  if (listing != null && listing !== 'US') return false;
  return (
    quantity == null ||
    ((typeof quantity === 'number' || typeof quantity === 'string') &&
      Number.isFinite(+quantity) &&
      +quantity > 0)
  );
}
