import type { AsRow } from './ai-screeners/core';
import type { RadarIndustry } from './inflection/server';
import { challengeText, verifiedReport } from './transformational/investigation';
import type { TgItem } from './transformational/core';
// Summaries are views of the actual filtered lists. Avoid new point systems, and
// always keep an adverse observation visible alongside stronger candidates.
export const compactText = (s: string, max = 102) =>
  s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : s;
export const briefPct = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? '—' : (v > 0 ? '+' : '') + Number(v.toFixed(1)) + '%';
export function focusRows<T extends { risk?: boolean }>(rows: T[], max = 3) {
  const first = rows.slice(0, max);
  if (first.length >= max && !first.some((x) => x.risk)) {
    const risk = rows.find((x) => x.risk);
    if (risk) first[max - 1] = risk;
  }
  return first;
}
export function industryFocus(rows: RadarIndustry[], smallOnly: boolean) {
  return rows
    .flatMap((x) => {
      const names = x.companies.filter((c) => !smallOnly || !c.large);
      if (!names.length || !x.signals.length) return [];
      const sample =
        names.find((c) => c.inUniverse && c.rewarded === false && c.revQYoY != null) ??
        names.find((c) => c.inUniverse && c.revQYoY != null) ??
        names[0];
      const topic = x.signals[0];
      return [
        {
          key: x.id,
          label: x.confirmations ? 'Corroborated news' : 'Single signal',
          risk: !x.confirmations,
          name: x.name,
          numbers:
            x.top +
            '/100 · ' +
            x.confirmations +
            ' confirming · ' +
            sample.ticker +
            ' sales YoY ' +
            briefPct(sample.revQYoY),
          check:
            compactText((sample.rewarded ? 'Price already ran. ' : '') + topic.headline) +
            ' · ' +
            topic.at.slice(0, 10),
        },
      ];
    })
    .slice(0, 3);
}
export function companyFocus(
  x: TgItem,
  flags: readonly string[],
  danger: boolean,
  issue: string | null | undefined,
) {
  const critical = flags.find((s) => s === 'Credit downgrade' || s === 'Adverse update or revision');
  const caution = danger ? 'Forensic warning' : critical || issue || (x.dilution ? 'Check dilution' : null);
  const event = flags.find((s) => s.startsWith('Order ≥') || s === 'Commissioned capacity');
  const facts = ['Sales YoY ' + briefPct(x.facts.revenueYoY), 'PAT YoY ' + briefPct(x.facts.patYoY)];
  const kind = {
    ORDERS: 'Order',
    CAPACITY: 'Capacity',
    APPROVAL: 'Approval',
    NEW_BUSINESS: 'New business',
    STRATEGIC: 'Strategic event',
    GUIDANCE: 'Outlook',
    RESULTS: 'Results',
    TURNAROUND: 'Turnaround',
  }[x.kind];
  return {
    risk: !!caution,
    label:
      caution ||
      event ||
      (verifiedReport(x)
        ? 'Verified excerpt'
        : x.evidence === 'official'
          ? 'Filing to check'
          : 'Press report'),
    name: x.ticker + ' · ' + x.market,
    numbers: facts.join(' · '),
    check: compactText((kind || 'Event') + ' · ' + (x.eventDate || x.sessionDate) + ' · ' + x.headline),
  };
}
export function proofFocus(row: AsRow) {
  const result = row.res.TI;
  const warnings = row.evidence?.map((e) => challengeText(e.line)).find(Boolean);
  const checks = result.checks ?? [];
  const byId = (id: string) => checks.find((c) => c.id === id);
  const financial = checks.filter((c) => c.id.startsWith('v-'));
  const issue =
    checks.find((c) => c.id.startsWith('g-') && c.state === 'fail') ??
    financial.find((c) => c.state === 'fail') ??
    financial.find((c) => c.state === 'na');
  const caution = warnings
    ? 'Check ' + warnings.toLowerCase()
    : issue
      ? issue.state === 'na'
        ? 'Unknown · ' + issue.label
        : issue.why
      : result.missing?.[0]
        ? 'Verify ' + result.missing[0]
        : 'Check the next quarter against guidance';
  const cash = byId('v-cash');
  const revenue = byId('v-rev');
  return {
    name: row.t + ' · ' + result.score + '/100',
    label: (result.pass ? 'Pass' : 'Below threshold') + ' · Stage ' + (result.stage || '—') + '/10',
    risk:
      !!warnings ||
      !!checks.find((c) => c.id.startsWith('g-') && c.state === 'fail') ||
      cash?.state === 'fail',
    numbers: [
      revenue && revenue.state !== 'na' ? revenue.why : 'Revenue unknown',
      cash && cash.state !== 'na' ? cash.why : 'FCF unknown',
    ].join(' · '),
    check: compactText(
      caution === cash?.why ? 'Check why operations are not generating free cash.' : caution,
    ),
  };
}
