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
  family: string; supersededBy?: string; hold?: string;
  outcome: { text: string; url: string; quote: string; date: string } | null;
}
const issuerName = (s?:string) => typeof s==='string' ? s.trim().toUpperCase().replace(/\s+/g,' ') : '';
const issuer = (doc:GuidanceDocIndexRow) => [doc.market,doc.ticker,issuerName(doc.company)];
// First calendar day after the reporting period. A US fiscal year label
// alone does not establish the issuer's fiscal year end.
function firstReportDay(market: GuidanceDocIndexRow['market'], period: string) {
  const match = /^(?:Q([1-4]) )?(FY|CY)(?:20)?(\d\d)$/.exec(period);
  if (!match || (match[2] === 'FY' && market !== 'IN')) return null;
  const fiscal = match[2] === 'FY';
  const startYear = 2000 + Number(match[3]) - (fiscal ? 1 : 0);
  return new Date(Date.UTC(startYear, (fiscal ? 3 : 0) + 3 * Number(match[1] ?? 4), 1)).toISOString().slice(0,10);
}

const annualBase = /\b(?:yoy|y\/y|year[- ](?:over|on)[- ]year)\b/i;
const sequentialBase = /\b(?:qoq|q\/q|quarter[- ](?:over|on)[- ]quarter|sequential(?:ly)?|previous quarter|prior quarter)\b/i;

// Compare only percentage growth explicitly stated for whole-company reported
// revenue. Segment amounts, currency conversions and inferred bases stay open.
function series(doc: GuidanceDocIndexRow, r: ExtractedGuidance, q: string) {
  if (!issuerName(doc.company) || !r.currency || !/^((Q[1-4] )?(FY|CY)(20)?\d\d)$/.test(r.period) ||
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
  const yoy = annualBase.test(q), sequential = sequentialBase.test(q);
  if (r.periodKind === 'QUARTER' ? yoy === sequential : sequential) return null;
  return JSON.stringify([...issuer(doc), r.period, r.periodKind, r.basis, r.currency, scope, sequential ? 'QoQ' : 'YoY']);
}
export function commitmentHistory(docs: GuidanceDocIndexRow[], results: unknown[], asOf = Date.now()) {
  const rows: Commitment[] = [], actuals = new Map<string,{value:number; quote:string; date:string; url:string; reportDay:string}[]>();
  const seen = new Set<string>();
  let unavailable = 0;
  docs.forEach((doc,i) => {
    const x = results[i] as GuidanceExtractResult | null;
    if (!Number.isFinite(asOf) || Date.parse(doc.filedAt)>asOf) return;
    if (!x || issuerName(doc.company)!==issuerName(x.company) || x.docId !== doc.docId || x.market !== doc.market || !x.ticker || x.ticker !== doc.ticker ||
        x.docUrl !== doc.url || x.filedAt !== doc.filedAt || !/^https?:\/\//i.test(x.docUrl) ||
        Date.parse(x.extractedAt)>asOf || !Array.isArray(x.rows) || !Number.isFinite(Date.parse(x.extractedAt)) || !Number.isFinite(Date.parse(x.filedAt)) ||
        !['ok','no_guidance'].includes(x.status)) { unavailable++; return; }
    if (x.status !== 'ok') return;
    x.rows.forEach((r,index) => {
      if (typeof r?.quote !== 'string' || !r.quote.trim() || typeof r.period!=='string') return;
      const identity=JSON.stringify([...issuer(doc),x.docId,x.extractedAt,r]);
      if (seen.has(identity)) return;
      seen.add(identity);
      const family=JSON.stringify([...issuer(doc),r.period,['REVENUE','REVENUE_GROWTH'].includes(r.metric)?'REVENUE':r.metric]);
      const key = series(doc,r,r.quote), low = r.growthPctLow ?? r.low, high = r.growthPctLow != null ? r.growthPctHigh ?? low : r.high ?? low;
      const numbers = (r.quote.replace(/\b(?:Q[1-4] )?(?:FY|CY)(?:20)?\d\d\b/gi,'').replace(/(\d)\s*[-–—]\s*(?=\d)/g,'$1 ').match(/[-+]?\d+(?:\.\d+)?/g) || []).map(Number);
      const range = key && r.quote.includes('%') && low != null && high != null && Number.isFinite(low) && Number.isFinite(high) && low <= high && numbers.includes(low) && numbers.includes(high) &&
        !/\b(?:about|at least|up to|over|more than|less than)\b/i.test(r.quote.replace(annualBase,'').replace(sequentialBase,'')) && ['NEW','RAISED','LOWERED','NARROWED','REITERATED'].includes(r.status)
        ? {low,high} : null;
      const change = /\b(?:withdrawn|withdrawing|withdraw|suspend(?:ed|ing)?)\b/i.test(r.quote) && r.status !== 'WITHDRAWN' ? 'Possible withdrawal' :
        /\b(?:postponed|delayed|deferred)\b/i.test(r.quote) && r.status !== 'WITHDRAWN' ? 'Possible delay' :
        ({NEW:'New',REITERATED:'Repeated',NARROWED:'Narrowed',WITHDRAWN:'Withdrawn',LOWERED:'Lowered',RAISED:'Raised',UNCLEAR:'Unclear'})[r.status];
      rows.push({family,doc:x.docId,version:x.extractedAt,index,date:x.filedAt,url:x.docUrl,metric:r.metricLabel || r.metric,
        period:r.period,quote:r.quote,speaker:r.speaker || null, label:[r.basis,r.unit,r.currency].filter(Boolean).join(' · '),
        range: change === 'Possible delay' || change === 'Possible withdrawal' ? null : range,key,change,outcome:null});
      const a = r.priorActual;
      if (typeof a?.quote !== 'string' || !Number.isFinite(a.value)) return;
      const reportDay = firstReportDay(doc.market,a.period);
      if (!reportDay || x.filedAt.slice(0,10) < reportDay) return;
      const k = series(doc,{...r,period:a.period},a.quote);
      // A prior amount or another forecast can share a period and number.
      // Require an explicit reported percentage in its own complete sentence.
      const match = a.quote.trim().match(/^(?:(?:Q[1-4] )?(?:FY|CY)(?:20)?\d\d) (?:consolidated|standalone) (?:revenue|sales) (?:grew|growth was|increased) (?:by )?([+-]?\d+(?:\.\d+)?)%(?: (?:yoy|y\/y|year[- ](?:over|on)[- ]year|qoq|q\/q|quarter[- ](?:over|on)[- ]quarter|sequentially))?[.]?$/i);
      if (k && match && +match[1] === a.value) actuals.set(k,[...(actuals.get(k) || []),{value:a.value,quote:a.quote,date:x.filedAt,url:x.docUrl,reportDay}]);
    });
  });
  rows.sort((a,b)=>Date.parse(a.date)-Date.parse(b.date) || a.doc.localeCompare(b.doc) || a.index-b.index);
  // Same-day contradictory extracts are unordered. Do not compare a later filing
  // with an arbitrary member of that set, or count a withdrawal as delivery.
  for (const r of rows) {
    if (!r.key || !r.range) continue;
    const seriesRows = rows.filter(x => x.family===r.family && (x.key===r.key ||
      (!x.key && ['Withdrawn','Possible delay','Possible withdrawal'].includes(x.change))));
    const date = r.date.slice(0,10);
    const conflict = seriesRows.some(x => x.date.slice(0,10)===date && x!==r &&
      (x.range?.low!==r.range?.low || x.range?.high!==r.range?.high));
    if (conflict) {
      r.change='Conflicting statements';
      r.hold='Same-day statements disagree';
      continue;
    }
    const previous = seriesRows.filter(x => x.date.slice(0,10)<date).at(-1);
    if (previous?.range && previous.change!=='Conflicting statements') r.change=rangeChange(previous.range,r.range);
    const later=seriesRows.filter(x=>x.date.slice(0,10)>date);
    if (later.length) r.supersededBy=later[0].date.slice(0,10);
    const matches=(actuals.get(r.key)||[]).filter(a=>date<a.reportDay && a.date.slice(0,10)>date).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
    const a=matches[0];
    const stop=later.find(x=>(!a || x.date.slice(0,10)<=a.date.slice(0,10)) &&
      ['Possible delay','Withdrawn','Possible withdrawal'].includes(x.change));
    if (stop) {
      r.hold=stop.change+' · '+stop.date.slice(0,10);
    } else if (a && matches.some(x=>x.value!==a.value)) {
      r.hold='Conflicting reported results';
    } else if (a) {
      r.outcome={text:a.value+'% · '+delivered(r.range,a.value),url:a.url,quote:a.quote,date:a.date};
    }
  }
  return { rows:rows.reverse(), unavailable };
}
