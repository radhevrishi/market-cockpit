import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIpoCross } from '../screener/ipo-cross-build';
import { archivedJoins, archivedNse, joinNsePrefix, rollNsePrefixes, type NsePrefix } from '../screener/ipo-nse';
import type { DailyBars, NseDay } from '../screener/tech';

// Official NSE daily files from the prefix overlap through 1 January 2027.
// Date, close, prior, volume, open, high, low.
const tape: [string,number,number,number,number,number,number][] = [
  ['2026-11-27', 364.80, 345.70, 776841, 343.90, 369.00, 343.30],
  ['2026-11-30', 374.40, 364.80, 748221, 369.80, 377.95, 361.25],
  ['2026-12-01', 376.70, 374.40, 329229, 375.00, 383.95, 375.00],
  ['2026-12-02', 391.45, 376.70, 1055435, 374.15, 396.90, 372.05],
  ['2026-12-03', 416.05, 391.45, 2008836, 394.95, 422.50, 391.65],
  ['2026-12-04', 404.80, 416.05, 444865, 416.05, 421.80, 402.35],
  ['2026-12-07', 389.15, 404.80, 387229, 405.00, 407.00, 386.45],
  ['2026-12-08', 387.45, 389.15, 193605, 389.15, 396.00, 384.55],
  ['2026-12-09', 378.55, 387.45, 182287, 387.45, 391.70, 378.00],
  ['2026-12-10', 374.50, 378.55, 248730, 377.00, 384.75, 370.30],
  ['2026-12-11', 370.90, 374.50, 310596, 372.50, 376.55, 364.00],
  ['2026-12-14', 366.55, 370.90, 496141, 370.90, 373.80, 361.10],
  ['2026-12-15', 360.70, 366.55, 331869, 366.55, 369.95, 357.80],
  ['2026-12-16', 353.90, 360.70, 162125, 357.50, 365.90, 352.75],
  ['2026-12-17', 359.65, 353.90, 392415, 353.15, 369.00, 351.80],
  ['2026-12-18', 360.20, 359.65, 186375, 360.90, 363.60, 355.00],
  ['2026-12-21', 361.60, 360.20, 221779, 360.20, 366.00, 358.20],
  ['2026-12-22', 355.85, 361.60, 448795, 359.00, 360.55, 351.30],
  ['2026-12-23', 361.00, 355.85, 225948, 355.75, 364.00, 351.55],
  ['2026-12-24', 358.35, 361.00, 138238, 358.55, 362.35, 356.80],
  ['2026-12-28', 353.25, 358.35, 118862, 360.90, 360.90, 351.50],
  ['2026-12-29', 361.00, 353.25, 231065, 352.00, 364.00, 341.95],
  ['2026-12-30', 353.80, 361.00, 518586, 357.60, 360.10, 341.20],
  ['2026-12-31', 351.15, 353.80, 174589, 348.50, 356.00, 346.20],
  ['2027-01-01', 385.90, 351.15, 1455069, 350.00, 386.25, 348.55],
];
const k = archivedNse.KARAMTARA;
const listings = { KARAMTARA: '2026-09-17' };
const ids = { KARAMTARA: 'INE590T01012' };
const days = tape.map(([date,...prices]) => ({date,px:{KARAMTARA:prices as NseDay}}));
const old = (p:NsePrefix):NsePrefix => ({...p,observed:undefined,ema50:undefined});

test('all 73 KARAMTARA NSE sessions including Muhurat contribute once to the short EMA and IPO VWAP',()=>{
  assert.equal(k.observed,49);
  assert.equal(k.through,'2026-11-27');
  assert.equal(k.isin,ids.KARAMTARA);
  const bars:DailyBars = {d:[],o:[],h:[],l:[],c:[],v:[]};
  for (const [d,c,,v,o,h,l] of tape) {
    bars.d.push(d);bars.o.push(o);bars.h.push(h);bars.l.push(l);bars.c.push(c);bars.v.push(v);
  }
  const r = buildIpoCross(bars,'IN','2027-01-01',k.anchor,{ipoPrefix:k}).ipoCross;
  assert.equal(r?.shortEMA?.n,73);
  assert.ok(Math.abs(r!.shortEMA!.ema50-369.89720284335095)<1e-9);
  assert.equal(r?.hit?.day,'2027-01-01');
  assert.ok(Math.abs(r!.hit!.lastVwap-369.48157287748415)<1e-9);
});

test('rolling prefix upgrades saved sums, even at the same date, without changing VWAP or counting the overlap twice',()=>{
  const existing = {KARAMTARA:old(k)};
  const newest = [...days].reverse();
  const roll = rollNsePrefixes(newest,listings,ids,existing);
  assert.equal(roll.updated,1);
  assert.deepEqual(roll.prefixes.KARAMTARA,k);
  assert.equal(rollNsePrefixes(newest,listings,ids,roll.prefixes).updated,0);
  const later = [{date:'2027-01-04',px:{}},...newest];
  const next = rollNsePrefixes(later,listings,ids,existing).prefixes.KARAMTARA;
  const avg = (k.ema50!*49+374.4)/50;
  const day51 = avg+(376.7-avg)*2/51;
  assert.equal(next.through,'2026-12-02');
  assert.equal(next.observed,52);
  assert.ok(Math.abs(next.ema50! - (day51+(391.45-day51)*2/51))<1e-10);
  const saved = old(next);
  const upgraded = (p:NsePrefix)=>rollNsePrefixes(later,listings,ids,{KARAMTARA:p}).prefixes.KARAMTARA;
  assert.deepEqual(upgraded(saved),next);
  assert.equal(upgraded({...saved,pv:saved.pv*1.001}).ema50,undefined);
  assert.equal(upgraded({...saved,volume:saved.volume+1}).ema50,undefined);
  assert.equal(rollNsePrefixes(later,listings,{KARAMTARA:'INE590T01020'},existing).prefixes.KARAMTARA,undefined);
  assert.equal(rollNsePrefixes(later.filter(d=>d.date!=='2026-11-30'),listings,ids,{KARAMTARA:saved}).prefixes.KARAMTARA.ema50,undefined);
});

test('the verified EMA follows the price adjustment only after a fully matched overlap',()=>{
  const p = archivedJoins.SCANSTL;
  assert.ok(p.ema50 && p.observed);
  const bars = {d:[p.through],o:[p.c/2],h:[p.h/2],l:[p.l/2],c:[p.c/2],v:[p.v*2]};
  const scaled = joinNsePrefix(p,bars,p.anchor,p.isin);
  assert.equal(scaled?.observed,p.observed);
  assert.equal(scaled?.ema50,p.ema50/2);
  assert.equal(scaled?.volume,p.volume*2);
  assert.equal(scaled?.pv,p.pv);
  assert.equal(joinNsePrefix(p,{...bars,v:[p.v]},p.anchor,p.isin),undefined);
  assert.equal(joinNsePrefix(old(p),bars,p.anchor,p.isin)?.ema50,undefined);
});

test('NSE rename joins follow the unchanged issue and preserve the original listing date',()=>{
  // The official NSE rename ASHIKA → ASHIKAG took effect on 27 July.
  const p = archivedNse.ASHIKAG;
  assert.equal(p.anchor,'2026-04-20');
  assert.equal(p.isin,'INE094B01013');
  assert.equal(p.through,'2026-11-27');
  assert.equal(p.observed,153);
  assert.equal(p.c,393.35);
  assert.equal(p.v,77690);
  assert.equal(archivedNse.ASHIKA,undefined);
});
