// zzz1429 — Guidance board: what happened after raises, cuts and repeats, and which parts of the score told the difference. Pure.
// Results after the two reaction days, against the size-matched index, after a round trip of costs. Only facts known on the day are tested.
import { gapInterval, BLOCK_DAYS, MIN_CASES, statusOf, medianOf, type Case, type Interval } from '../signal-stats';
import { distinctDisclosures } from './identity';
import { HORIZONS } from './config';
import type { GbCell, GbPartTest, GbRow, GbStudyRow } from './types';

const DAY = 86_400_000, r1 = (v: number) => Math.round(v * 10) / 10, r2 = (v: number) => Math.round(v * 100) / 100;
const dayNo = (d: string) => Math.floor(Date.parse(d) / DAY);
export function cell(cs: Case[]): GbCell {
  const v = cs.map((c) => c[1]), med = medianOf(v), iv0 = cs.length >= 8 ? gapInterval(cs, null) : null, iv = iv0 && iv0.blocks >= 6 ? iv0 : null;   // under 6 separate months a range means nothing
  let halves: GbCell['halves'] = null;
  if (cs.length >= 2 * MIN_CASES && med != null) {   // walk-forward in its simplest form: does the later half agree with the earlier one?
    const s = [...cs].sort((a, b) => a[0] - b[0]), m = s.length >> 1, a = medianOf(s.slice(0, m).map((c) => c[1]))!, b = medianOf(s.slice(m).map((c) => c[1]))!;
    halves = Math.sign(a) === Math.sign(b) ? 'both' : 'no';
  }
  return { n: cs.length, med: med == null ? null : r1(med), hit: cs.length ? Math.round((v.filter((x) => x > 0).length / v.length) * 100) : null, iv, st: statusOf(cs.length, iv), halves };
}
// Deliberately omit the current priority, later revisions, trailing accounts,
// valuations and completed deliveries. Even the old event score used a prior
// estimated from the entire sample, including events after the announcement.
type Row = Pick<GbRow, 'k' | 'd' | 'px' | 'ch' | 'head' | 'review' | 'src'> & Partial<Pick<GbRow,'id'|'upstreamId'|'m'|'t'|'also'>>;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const eligible=(r:Row)=>!r.review?.length&&!!r.src.u&&finite(dayNo(r.d))&&finite(r.px?.react);
const comparable=(c:Row['ch'][number])=>!c.review&&!!c.b&&c.b.every(finite)&&c.a.every(finite)&&
  c.b[0]<=c.b[1]&&c.a[0]<=c.a[1]&&finite(c.d);

// Same rules as the Revision, Margin and Visibility parts in researchFor,
// computed directly from the announcement. Fixed thresholds let a new
// disclosure enter the sample without reassigning any earlier disclosure.
export function announcementFactors(r:Pick<Row,'k'|'ch'|'head'|'review'|'src'>) {
  const c=r.ch[r.head];
  if(r.k!=='RAISE'||!c||!c.b||!comparable(c)||r.review?.length||!r.src.u||!(c.d!>0))return null;
  const before=(c.b[0]+c.b[1])/2, after=(c.a[0]+c.a[1])/2;
  const change=c.pct?c.d!:before>0?Math.round((after/before-1)*10000)/100:null;
  if(!finite(change)||change<=0)return null;
  const related=r.ch.filter(x=>x.per===c.per&&x.scope===c.scope&&comparable(x));
  const margin=related.find(x=>x.m==='OP_MARGIN'&&x.pct)?.d;
  const orders=related.find(x=>x.m==='ORDER_INTAKE'||x.m==='BACKLOG')?.d;
  const threshold=c.pct?3:10;
  return {
    revision:Math.round(25*Math.min(1,change/threshold)),
    full:change>=threshold,
    margin:finite(margin)?Math.round(5*Math.min(1,Math.max(0,Math.round(margin*100)/100))):null,
    visibility:finite(orders)?orders>0?10:orders<0?0:5:null,
    dual:finite(margin)&&margin>0&&related.some(x=>['REVENUE','REVENUE_GROWTH','ORGANIC_GROWTH'].includes(x.m)&&x.d!>0),
  };
}
export function studyRows(rows: readonly Row[], cost: number): GbStudyRow[] {
  const done=distinctDisclosures(rows.filter(eligible));
  const raises=done.flatMap(r=>{
    const f=announcementFactors(r);
    return f?[{r,f}]:[];
  });
  const G: Array<[string, string, string, Row[]]> = [
    ['raise','Comparable raises','A confirmed increase with a linked disclosure and comparable midpoints.',raises.map(x=>x.r)],
    ['large','Raise ≥10% or ≥3 pp','The lead amount rose at least 10%, or the rate rose at least 3 percentage points.',raises.filter(x=>x.f.full).map(x=>x.r)],
    ['smaller','Smaller raises','Positive revisions below the threshold for that measure.',raises.filter(x=>!x.f.full).map(x=>x.r)],
    ['dual','Revenue and margin raised','Both targets rose in one disclosure for the same period and scope.',raises.filter(x=>x.f.dual).map(x=>x.r)],
    ['mixed','Mixed guidance','At least one target rose and another fell.',done.filter(r=>r.k==='MIXED')],
    ['same','Reaffirmed','Comparable guidance without a material midpoint change.',done.filter(r=>r.k==='REAFFIRM')],
    ['cut','Cuts','Confirmed reductions.',done.filter(r=>r.k==='CUT')],
  ];
  return G.filter(([, , , g]) => g.length).map(([id, name, help, g]) => ({ id, name, help,
    react: cell(g.filter((r) => finite(r.px!.reactA)).map((r) => [dayNo(r.d), r.px!.reactA!] as const)),
    f: HORIZONS.map((_, k) => cell(g.filter((r) => finite(r.px!.f[k])).map((r) => [dayNo(r.d), r.px!.f[k]! - cost] as const))) }));
}
const ranks = (a: readonly number[]) => { const o = a.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]), r = new Array<number>(a.length); for (let i = 0; i < o.length;) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2; i = j + 1; } return r; };
export function rankCorr(x: readonly number[], y: readonly number[]): number | null {
  if (x.length < 10) return null;
  const a = ranks(x), b = ranks(y), m = (a.length - 1) / 2; let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - m) * (b[i] - m); aa += (a[i] - m) ** 2; bb += (b[i] - m) ** 2; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : null;
}
// Delete one whole 28-day block at a time to estimate sensitivity to
// overlapping returns. A sparse factor cannot borrow another factor's dates.
type Pair={block:number;value:number;outcome:number};
const correlation=(pairs:Pair[])=>rankCorr(pairs.map(x=>x.value),pairs.map(x=>x.outcome));
function sensitivity(pairs:Pair[],ic:number):Interval|null {
  const blocks=new Set(pairs.map(x=>x.block));
  if(blocks.size<6)return null;
  const values:number[]=[];
  for(const block of blocks){
    const c=correlation(pairs.filter(x=>x.block!==block));
    if(c==null)return null;
    values.push(c);
  }
  const n=values.length,mean=values.reduce((sum,c)=>sum+c,0)/n;
  const se=Math.sqrt((n-1)/n*values.reduce((sum,c)=>sum+(c-mean)**2,0));
  return {lo:r2(Math.max(-1,ic-1.645*se)),hi:r2(Math.min(1,ic+1.645*se)),blocks:n};
}
export function partTests(rows: readonly Row[]): GbPartTest[] {
  const cases=distinctDisclosures(rows).flatMap(r=>{
    const outcome=r.px?.f[2];
    if(!eligible(r)||!finite(outcome))return [];
    const factors=announcementFactors(r);
    return factors?[{block:Math.floor(dayNo(r.d)/BLOCK_DAYS),outcome,factors}]:[];
  });
  const one=(k:'revision'|'margin'|'visibility',name:string):GbPartTest=>{
    const pairs=cases.flatMap(({block,outcome,factors})=>{
      const value=factors[k];
      return value==null?[]:[{value,outcome,block}];
    });
    const ic=correlation(pairs),iv=ic==null?null:sensitivity(pairs,ic);
    return {k,name,n:pairs.length,ic:ic==null?null:r2(ic),lo:iv?.lo??null,hi:iv?.hi??null,st:statusOf(pairs.length,iv)};
  };
  return [one('revision','Size of revision'),one('margin','Margin target change'),one('visibility','Order target change')];
}
/** The usual two-day answer to a raise: median of raises with a similar size (small / middle / large); 8 cases at least. */
export function expectedMove(rows: ReadonlyArray<{ size: number | null; react: number | null }>): (size: number | null) => number | null {
  const g = rows.filter((r): r is { size: number; react: number } => r.size != null && r.react != null), all = medianOf(g.map((r) => r.react));
  const s = g.map((r) => r.size).sort((a, b) => a - b), a = s[Math.floor(s.length / 3)], b = s[Math.floor((2 * s.length) / 3)];
  return (size) => {
    if (g.length < 8 || all == null) return null;
    if (size == null || g.length < 24) return r1(all);
    return r1(medianOf(g.filter((r) => (size < a ? r.size < a : size < b ? r.size >= a && r.size < b : r.size >= b)).map((r) => r.react)) ?? all);
  };
}
