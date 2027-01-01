/** Only applies to the specific stored claims whose source was checked.
 * A later document, a different horizon or a corrected calculation must pass through. */
type Evidence = { reason: string; url: string };
type Exception = Evidence & { day: string; metric: 'REVENUE'|'PAT'; from: number; to: number; rate: number };
const bse = 'https://www.bseindia.com/stockinfo/AnnPdfOpen.aspx?Pname=';
const audited: ReadonlyMap<string, Exception> = new Map<string, Exception>([
  ['STLTECH', {
    day: '2026-10-27', metric: 'REVENUE', from: 26, to: 29, rate: 40.9,
    reason: 'The roadmap shows FY26 sales of ₹4,750 Cr and a FY29 target of ₹20,000 Cr. Those amounts imply 61.5% CAGR over three years. The 40.9% rate does not reconcile.',
    url: bse + '22dd005a-d464-49ac-a22a-db0a1eeeb0fa.pdf#page=30',
  }],
  ['TIERAMET', {
    day: '2026-12-11', metric: 'REVENUE', from: 26, to: 30, rate: 49.5,
    reason: 'Pages 5 and 9 show a FY30 target of ₹5,000 Cr and restated FY26 sales of ₹2,372 Cr. That implies 20.5% CAGR. The fivefold figure came from a question.',
    url: bse + 'ec16f9a5-1db1-4513-b915-05409d105913.pdf#page=9',
  }],
  ['SKYGOLD', {
    day: '2026-10-27', metric: 'PAT', from: 26, to: 30, rate: 35.3,
    reason: 'On pages 8 and 10 management referred to the ₹945 Cr FY30 PAT target as earlier guidance and said it no longer gives forward guidance. Treat this as history.',
    url: 'https://nsearchives.nseindia.in/corporate/SKYGOLD_05112026145406_Transcript.pdf#page=10',
  }],
  ['INDSWFTLAB', {
    day: '2026-08-20', metric: 'PAT', from: 26, to: 30, rate: 46.9,
    reason: 'Management described FY30 net profit of approximately ₹200 Cr or more as a possibility. It gave no firm PAT growth rate. The later 20–25% CAGR guidance concerns revenue.',
    url: bse + '20e51151-92d1-4584-b075-38946d071365.pdf#page=4',
  }],
]);

export function focusException(market: string, ticker: string | null, sourceDate: string | null, metric: string | null,
  period: string | null, value: number | null): Evidence | null {
  if (market !== 'IN' || !ticker || !sourceDate || !period || value == null || !Number.isFinite(value)) return null;
  const item = audited.get(ticker);
  if (!item || (metric === 'REVENUE_GROWTH' ? 'REVENUE' : metric) !== item.metric || Math.round(value * 10) !== item.rate * 10) return null;
  if (sourceDate !== item.day && !(sourceDate.startsWith(item.day + 'T') && Number.isFinite(Date.parse(sourceDate)))) return null;
  const years = /^FY\s*['’]?(?:20)?(\d{2})\s*(?:[-–—]|to)\s*(?:FY\s*)?['’]?(?:20)?(\d{2})$/i.exec(period.trim());
  // The saved AI extract of this same Sky Gold document kept the end year only.
  const endpoint = ticker === 'SKYGOLD' && /^FY2030$/i.test(period.trim());
  if (!endpoint && (!years || Number(years[1]) !== item.from || Number(years[2]) !== item.to)) return null;
  return { reason: item.reason, url: item.url };
}
