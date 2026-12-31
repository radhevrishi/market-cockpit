import type { ScreenRow } from './screener/types';

export const questions: Record<string, string[]> = {
  Themes: [
    'Any nuclear stocks or hidden proxies in my screener?',
    'Which companies benefit from AI data centres?',
    'Find indirect beneficiaries of semiconductor manufacturing.',
    'Which companies supply equipment to defence companies?',
    'Find Indian beneficiaries of US electricity shortages.',
    'Who supplies transformers, cables or grid equipment to utilities?',
    'Which companies sell cooling, switchgear or backup power to data centres?',
    'Find water treatment and desalination suppliers with confirmed orders.',
    'Which companies benefit from rail electrification or rolling stock orders?',
  ],
  Multibaggers: [
    'Apply my 15 multibagger transformation patterns to this screener.',
    'Which companies have three or more independent catalysts?',
    'Find the next PG Electroplast or Azad Engineering.',
    'Which companies are doubling capacity in the next two years?',
    'Which companies have improving margins before earnings accelerate?',
    'Rank my current screener by multibagger potential.',
    'Which new plants have started commercial production but still have spare capacity?',
    'Where is growth shifting to recurring, higher-margin products?',
    'Which companies are converting pilot qualifications into repeat orders?',
  ],
  Management: [
    'Which management teams consistently deliver guidance?',
    'Find companies with suspicious receivables or accounting issues.',
    'Who is increasing promoter ownership?',
    'Which companies have announced significant customer wins?',
    'Which companies have hidden subsidiaries or upcoming demergers?',
    'Which promoters have pledged shares? Flag dilution and refinancing risk.',
    'Compare prior capex promises with actual commissioning dates.',
    'Which related-party transactions or auditor comments need investigation?',
  ],
  Charts: [
    'Which nuclear proxies are forming a VCP?',
    'Find companies with earnings acceleration and relative strength above 80.',
    'Which fundamentally strong stocks are near a breakout?',
    'Which stocks are close to a pivot on contracting volume?',
    'Find high RS leaders above both moving averages with positive EPS growth.',
    'Which breakouts lack earnings or cash-flow support?',
  ],
  Earnings: [
    'Which results show genuine operating leverage rather than a low base?',
    'Which companies raised guidance and backed it with signed orders?',
    'Where is cash generation lagging reported profits?',
    'Which margin gains look temporary due to input costs or pricing?',
    'Which earnings depend on one-off items or other income?',
    'Find evidence of rising utilisation and incremental returns on capital.',
  ],
  Portfolio: [
    'Which holdings share the same hidden customer or sector risk?',
    'Rank downside risks and the next signal that would invalidate each thesis.',
    'Which valuations leave the least room for an earnings miss?',
    'Identify overlapping exposures and suggest what to monitor at the next results.',
    'Compare balance-sheet resilience if rates stay high.',
  ],
  Valuation: [
    'Which companies combine ROCE above 18%, three-year CFO/PAT above 1 and P/E below 30? Show missing fields.',
    'Which earnings multiples look vulnerable after adjusting for peak margins?',
    'Which companies are funding expansion internally without issuing shares?',
    'Compare free cash flow with earnings and identify potential value traps.',
    'What growth assumptions would have to hold to justify current valuations?',
  ],
  'News & filings': [
    'Separate confirmed orders from bids, MoUs and management aspirations.',
    'Which recent disclosures materially change the investment thesis?',
    'Which disclosures point to a change in promoter control or a strategic investor?',
    'Which announcements could trigger an earnings downgrade?',
    'Which contracts are large relative to annual revenue?',
    'What deadlines, approvals and project milestones should I track next?',
  ],
};
export const patterns = [
  'Low to high margin',
  'Commodity to CDMO',
  'Debt to growth',
  'Traditional to technology',
  'Capacity inflection',
  'Customer inflection',
  'Parent transformation',
  'Acquisition transformation',
  'Product mix shift',
  'Addressable market expansion',
  'Export inflection',
  'Utilisation inflection',
  'Recurring revenue',
  'Consolidation winner',
  'Perception transformation',
];
export function category(path: string) {
  if (/portfolio|watchlist|holdings|risk/.test(path)) return 'Portfolio';
  if (/news|filing|order|event/.test(path)) return 'News & filings';
  if (/earn|result|quarter/.test(path)) return 'Earnings';
  if (/forensic|management|guidance/.test(path)) return 'Management';
  if (/valuation|fair-value/.test(path)) return 'Valuation';
  if (/chart|technical|pine|breakout/.test(path)) return 'Charts';
  if (/multibagger|thesis|bets/.test(path)) return 'Multibaggers';
  return 'Themes';
}
export const batchSize = 32;
export const validTicker = (s: unknown): s is string =>
  typeof s === 'string' && /^[A-Z0-9][A-Z0-9.&_-]{0,24}$/.test(s);
export function terms(q: string) {
  const topics: [RegExp, string][] = [
    [/nuclear|uranium/i, 'nuclear reactor NPCIL'],
    [/data cent|datacent/i, 'data centre datacenter cooling'],
    [/semiconductor/i, 'semiconductor wafer'],
    [/defen[cs]e/i, 'defence military'],
    [/electricity|grid|transformer/i, 'power transformer grid'],
    [/promoter/i, 'promoter shareholding pledge'],
    [/receiv|accounting|audit/i, 'receivables auditor'],
    [/demerger|subsidiar/i, 'demerger subsidiary'],
    [/guidance/i, 'guidance target'],
    [/capacity|commission|plant/i, 'capacity commissioning'],
    [/customer|orders?|contract/i, 'order contract customer'],
    [/multibagger|catalyst|electroplast/i, 'expansion orders capacity margins'],
  ];
  return (
    topics.find(([re]) => re.test(q))?.[1] ||
    q
      .replace(
        /\b(which|who|the|my|a|find|what|with|companies|stocks|are|and|show|from|this|have|for|in)\b/gi,
        ' ',
      )
      .trim()
      .slice(0, 120)
  );
}
export function shortlist(
  rows: ScreenRow[],
  q: string,
  rs: Map<string, number>,
  hits: Set<string>,
) {
  const words = terms(q)
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length >= 4);
  const high = /relative strength above 80|rs\s*>\s*80/i.test(q);
  const mentioned = new Set(
    q
      .match(/\b[A-Z][A-Z0-9&.-]{1,23}\b/g)
      ?.filter(
        (s) =>
          ![
            'AI',
            'RS',
            'US',
            'VCP',
            'EPS',
            'ROCE',
            'PAT',
            'CFO',
            'IN',
            'FY',
            'SMA',
            'EBITDA',
          ].includes(s),
      ),
  );
  return rows
    .filter((r) => !high || (rs.get(r.t.toUpperCase()) ?? 0) > 80)
    .map((r) => {
      const label = [r.t, r.n, r.ind, r.sec].join(' ').toLowerCase();
      const exact = mentioned.has(r.t) || q.toUpperCase().trim() === r.t;
      const score =
        (exact ? 1000 : 0) +
        (hits.has(r.t) ? 500 : 0) +
        words.filter((w) => label.includes(w)).length * 150 +
        (/vcp|pivot|breakout/i.test(q)
          ? (r.ctrS ?? 0)
          : /pledge/i.test(q)
            ? (r.plg ?? 0)
            : /suspicious|accounting issues/i.test(q)
              ? 100 - (r.fsc ?? 100)
              : /ROCE above 18/i.test(q)
                ? Number(
                    (r.roceFY ?? 0) > 18 &&
                      (r.cp3 ?? 0) > 1 &&
                      (r.pe ?? 100) < 30,
                  ) * 100
                : /cash generation lagging/i.test(q)
                  ? 100 - Math.min(100, (r.cp3 ?? 1) * 100)
                  : (rs.get(r.t) ?? 0) / 5 +
                    Math.max(-40, Math.min(40, r.epsQYoY ?? 0)) / 2 +
                    Math.max(-40, Math.min(40, r.revQYoY ?? 0)) / 2 +
                    Math.max(-40, Math.min(40, r.roceFY ?? 0)));
      return { r, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((v) => v.r);
}
