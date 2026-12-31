import type { GuidanceExtractResult, ExtractedGuidance, GuidanceDocIndexRow } from './guidance-docs-types';

type Range = { low: number; high: number };
export function rangeChange(a: Range, b: Range) {
  const d = b.low + b.high - a.low - a.high;
  if (a.low === b.low && a.high === b.high) return 'Repeated';
  if (b.low >= a.low && b.high <= a.high) return 'Narrowed · ' + (d > 0 ? 'higher' : d < 0 ? 'lower' : 'same') + ' midpoint';
  if (b.low <= a.low && b.high >= a.high) return 'Widened';
  return d > 0 ? 'Raised' : 'Lowered';
}
export function delivered(r: Range, actual: number) {
  if (actual < r.low) return 'Missed by ' + +((r.low - actual).toFixed(4)) + ' pp';
  if (actual > r.high) return 'Exceeded by ' + +((actual - r.high).toFixed(4)) + ' pp';
  return 'Achieved · within range';
}
export function passageContext(text: string | undefined, quote: string) {
  const clean = (s: string) => s.replace(/\s+/g,' ').trim();
  const q = clean(quote);
  if (!text || !q) return null;
  for (const section of text.split('\n[…]\n')) {
    const s = clean(section), index = s.indexOf(q);
    if (index >= 0) return { before: s.slice(Math.max(0,index-260),index), quote: q, after: s.slice(index+q.length,index+q.length+260) };
  }
  return null;
}
export interface Commitment {
  doc: string; version: string; index: number; date: string; url: string;
  metric: string; period: string; quote: string; speaker: string | null; label: string;
  range: Range | null; key: string | null; change: string;
  outcome: { text: string; url: string; quote: string; date: string } | null;
}
// Compare only percentage growth explicitly stated for whole-company reported
// revenue. Segment amounts, currency conversions and inferred bases stay open.
function series(doc: GuidanceDocIndexRow, r: ExtractedGuidance, q: string) {
  if (!/^((Q[1-4] )?(FY|CY)(20)?\d\d)$/.test(r.period) ||
      !['REVENUE','REVENUE_GROWTH'].includes(r.metric) ||
      !['GAAP','REPORTED'].includes(r.basis) || r.unit !== '%' ||
      !/^(?:revenue|sales)(?: growth)?$/i.test(r.metricLabel) ||
      /\b(?:segment|division|exports?|organic|constant|adjusted|subsidiary|business unit|pro forma|CAGR|excluding|domestic|international|standalone and consolidated)\b/i.test(q)) return null;
  const scope = q.match(/\b(consolidated|standalone) (?:sales|revenue)\b/i)?.[1]?.toLowerCase();
  const periods = q.toUpperCase().match(/\b(?:Q[1-4] )?(?:FY|CY)(?:20)?\d\d\b/g);
  if (!periods || periods.length !== 1 || periods[0] !== r.period ||
      r.periodKind !== (r.period.startsWith('Q') ? 'QUARTER' : 'ANNUAL') ||
      (!r.period.startsWith('Q') && /\b(?:Q[1-4]|H[12]|quarters?|half|YTD)\b/i.test(q))) return null;
  if (!scope || /consolidated/i.test(q) && /standalone/i.test(q)) return null;
  return JSON.stringify([doc.market, doc.ticker, r.period, r.periodKind, r.basis, r.currency, scope]);
}
export function commitmentHistory(docs: GuidanceDocIndexRow[], results: unknown[]) {
  const rows: Commitment[] = [], actuals = new Map<string,{value:number; quote:string; date:string; url:string}[]>();
  let unavailable = 0;
  docs.forEach((doc,i) => {
    const x = results[i] as GuidanceExtractResult | null;
    if (!x || x.docId !== doc.docId || x.market !== doc.market || !x.ticker || x.ticker !== doc.ticker ||
        x.docUrl !== doc.url || x.filedAt !== doc.filedAt || !/^https?:\/\//i.test(x.docUrl) ||
        !Array.isArray(x.rows) || !Number.isFinite(Date.parse(x.extractedAt)) || !Number.isFinite(Date.parse(x.filedAt)) ||
        !['ok','no_guidance'].includes(x.status)) { unavailable++; return; }
    if (x.status !== 'ok') return;
    x.rows.forEach((r,index) => {
      if (typeof r?.quote !== 'string' || !r.quote.trim()) return;
      const key = series(doc,r,r.quote), low = r.growthPctLow ?? r.low, high = r.growthPctLow != null ? r.growthPctHigh ?? low : r.high ?? low;
      const range = key && low != null && high != null && Number.isFinite(low) && Number.isFinite(high) && low <= high &&
        !/\b(?:about|at least|up to|over|more than|less than)\b/i.test(r.quote) && !['WITHDRAWN','UNCLEAR'].includes(r.status)
        ? {low,high} : null;
      const change = /\b(?:postponed|delayed|deferred)\b/i.test(r.quote) && r.status !== 'WITHDRAWN' ? 'Possible delay' :
        ({NEW:'New',REITERATED:'Repeated',NARROWED:'Narrowed',WITHDRAWN:'Withdrawn',LOWERED:'Lowered',RAISED:'Raised',UNCLEAR:'Unclear'})[r.status];
      rows.push({doc:x.docId,version:x.extractedAt,index,date:x.filedAt,url:x.docUrl,metric:r.metricLabel || r.metric,
        period:r.period,quote:r.quote,speaker:r.speaker || null, label:[r.basis,r.unit,r.currency].filter(Boolean).join(' · '),
        range: change === 'Possible delay' ? null : range,key,change,outcome:null});
      const a = r.priorActual;
      if (typeof a?.quote !== 'string' || !Number.isFinite(a.value)) return;
      const k = series(doc,{...r,period:a.period},a.quote);
      // A prior amount or another forecast can share a period and number.
      // Require an explicit reported percentage in its own complete sentence.
      const match = a.quote.trim().match(/^(?:(?:Q[1-4] )?(?:FY|CY)(?:20)?\d\d) (?:consolidated|standalone) (?:revenue|sales) (?:grew|growth was|increased) (?:by )?([+-]?\d+(?:\.\d+)?)%[.]?$/i);
      if (k && match && +match[1] === a.value) actuals.set(k,[...(actuals.get(k) || []),{value:a.value,quote:a.quote,date:x.filedAt,url:x.docUrl}]);
    });
  });
  rows.sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  const prior = new Map<string,Commitment>();
  for (const r of rows) {
    if (!r.key) continue;
    const prev = prior.get(r.key);
    if (prev?.range && r.range && Date.parse(prev.date) < Date.parse(r.date)) r.change = rangeChange(prev.range,r.range);
    prior.set(r.key,r);
    if (!r.range) continue;
    if (rows.some(x => x.key === r.key && x.date === r.date && x !== r &&
      (x.range?.low !== r.range?.low || x.range?.high !== r.range?.high))) {
      r.change = 'Conflicting statements';
      continue;
    }
    const matches = (actuals.get(r.key) || []).filter(a=>Date.parse(a.date)>Date.parse(r.date));
    const a = matches[0];
    if (a && rows.some(x => x.key === r.key && Date.parse(x.date)>Date.parse(r.date) && Date.parse(x.date)<=Date.parse(a.date) &&
      ['Possible delay','Withdrawn'].includes(x.change))) continue;
    if (a && matches.every(x => x.value === a.value)) r.outcome = {text:a.value+'% · '+delivered(r.range,a.value),url:a.url,quote:a.quote,date:a.date};
  }
  return { rows:rows.reverse(), unavailable };
}
