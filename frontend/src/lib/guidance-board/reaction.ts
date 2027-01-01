// zzz1429 — Guidance board: what the price did. The announcement day is known, the hour often is not (before the open or after the close),
// so the reaction is always two sessions: the close before the first session on or after the date, to the close one session later.
// Everything after that is measured from that second close, so no result uses a price nobody could have paid. Pure.
import { HORIZONS } from './config';
import type { GbPrice } from './types';

export interface Closes { d: string[]; c: number[] }
const r1 = (v: number) => Math.round(v * 10) / 10;
export const barsToCloses = (bars: ReadonlyArray<{ t: number; c: number }>): Closes => {
  const d: string[] = [], c: number[] = [];
  for (const b of bars) { const x = new Date(b.t).toISOString().slice(0, 10); if (!(b.c > 0) || (d.length && x <= d[d.length - 1])) continue; d.push(x); c.push(b.c); }
  return { d, c };
};
const at = (x: Closes, day: string) => { let lo = 0, hi = x.d.length; while (lo < hi) { const m = (lo + hi) >> 1; if (x.d[m] < day) lo = m + 1; else hi = m; } return lo; };   // first index with d >= day
/** How strongly the share moves with the index: 120 sessions before the event, pulled one third toward 1; 0.2 to 2.5. */
export function betaOf(s: Closes, b: Closes, end: number): number {
  const xs: number[] = [], ys: number[] = [];
  for (let i = Math.max(1, end - 120); i < end; i++) {
    const j = at(b, s.d[i]), k = at(b, s.d[i - 1]);
    if (b.d[j] !== s.d[i] || b.d[k] !== s.d[i - 1]) continue;
    xs.push(Math.log(b.c[j] / b.c[k])); ys.push(Math.log(s.c[i] / s.c[i - 1]));
  }
  if (xs.length < 60) return 1;
  const mx = xs.reduce((a, v) => a + v, 0) / xs.length, my = ys.reduce((a, v) => a + v, 0) / ys.length;
  let xy = 0, xx = 0; xs.forEach((x, i) => { xy += (x - mx) * (ys[i] - my); xx += (x - mx) ** 2; });
  return Math.round(Math.max(0.2, Math.min(2.5, (2 / 3) * (xx > 0 ? xy / xx : 1) + 1 / 3)) * 100) / 100;
}
export function priceRead(s: Closes, b: Closes, date: string): GbPrice | null {
  const i0 = at(s, date), n = s.c.length;
  if (i0 < 1 || i0 >= n || Date.parse(date)-Date.parse(s.d[i0-1])>7*86400000 || Date.parse(s.d[i0])-Date.parse(date)>6*86400000) return null;
  const pre = s.c[i0 - 1], beta = betaOf(s, b, i0 - 1), last = s.c[n - 1];
  const bench = (day: string): number | null => { const j = at(b, day); return b.d[j] === day ? b.c[j] : j > 0 && Date.parse(day) - Date.parse(b.d[j - 1]) < 6 * 86_400_000 ? b.c[j - 1] : null; };
  const move = (i: number, j: number) => { const x = bench(s.d[i]), y = bench(s.d[j]); return { raw: (s.c[j] / s.c[i] - 1) * 100, ix: x && y ? (y / x - 1) * 100 : null }; };
  // Short listing history prevents a 20-day run-up, but the reaction is still observable.
  const run = i0 >= 21 ? move(i0 - 21, i0 - 1) : null;
  const out: GbPrice = { pre: Math.round(pre * 100) / 100, last: Math.round(last * 100) / 100, lastD: s.d[n - 1], beta, run: run?.ix == null ? null : r1(run.raw - run.ix), react: null, reactA: null, f: HORIZONS.map(() => null), since: null, sinceA: null, n: Math.max(0, n - 1 - (i0 + 1)) };
  const sinceAnnouncement=move(i0,n-1);
  out.announcement=s.c[i0]; out.announcementDate=s.d[i0];
  out.returnSince=r1(sinceAnnouncement.raw);
  out.indexSince=sinceAnnouncement.ix==null?null:r1(sinceAnnouncement.ix);
  const e = i0 + 1;
  if (e < n) {
    const m = move(i0 - 1, e); out.react = r1(m.raw); out.reactA = m.ix == null ? null : r1(m.raw - beta * m.ix);
    HORIZONS.forEach((h, k) => { if (e + h < n) { const f = move(e, e + h); out.f[k] = f.ix == null ? null : r1(f.raw - f.ix); } });
    if (n - 1 > e) { const f = move(e, n - 1); out.since = r1(f.raw); out.sinceA = f.ix == null ? null : r1(f.raw - f.ix); }
  }
  const from = Math.max(0, i0 - 20), step = Math.max(1, Math.ceil((n - from) / 70)), sp: number[] = [];
  let spI = 0;
  for (let i = from; i < n; i++) if (i === i0 - 1 || i === n - 1 || (i - from) % step === 0) { if (i <= i0 - 1) spI = sp.length; sp.push(r1((s.c[i] / pre) * 100)); }
  out.sp = sp; out.spI = spI;
  return out;
}

/** Same two dates, same market sector, each other issuer counted once.
 * The panel describes this limited universe, never a sector index. */
export function sectorReturn(series:ReadonlyMap<string,Closes>,exclude:string,start:string,end:string){
  const values:number[]=[];
  if(start>=end)return null;
  for(const [ticker,s] of series){
    if(ticker===exclude)continue;
    const i=at(s,start),j=at(s,end);
    if(s.d[i]!==start || s.d[j]!==end || !(s.c[i]>0) || !(s.c[j]>0))continue;
    const v=(s.c[j]/s.c[i]-1)*100;
    if(Number.isFinite(v))values.push(v);
  }
  if(values.length<5)return null;
  values.sort((a,b)=>a-b);
  const k=Math.floor(values.length/2);
  return {n:values.length,median:r1((values[k]+values[values.length-1-k])/2)};
}
