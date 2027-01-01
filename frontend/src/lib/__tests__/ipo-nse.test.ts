import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, isTradingDay } from '../exchange-calendar';
import { assembleInRow, type BhavDay } from '../screener/in-build';
import { ipoCrossScan } from '../screener/ipo-cross';
import { buildIpoCross } from '../screener/ipo-cross-build';
import { archivedJoins, archivedNse, joinNsePrefix, nseIpoHistory, rollNsePrefixes, type NsePrefix } from '../screener/ipo-nse';
import type { DailyBars } from '../screener/tech';

const anchor = '2026-04-20';
const listing = { XYZ: anchor };
const id = { XYZ: 'INE123A01019' };
const now = new Date('2026-06-15T16:00:00Z');

function sample(end = '2026-06-15') {
  const bhav: BhavDay[] = [];
  let previous = 100;
  for (let d=anchor; d<=end; d=addDays(d, 1)) {
    if (!isTradingDay('IN', d)) continue;
    const c = d === '2026-06-12' ? 95 : d === '2026-06-15' ? 105 : 100;
    bhav.unshift({date:d, px:{XYZ:[c, previous, 100, c, c+1, c-1]}});
    previous = c;
  }
  return bhav;
}

function read(days: BhavDay[], p?: NsePrefix) {
  return assembleInRow('XYZ','XYZ',days[0],days,undefined,undefined,undefined,undefined,now,anchor,days,p);
}

test('rolling NSE sums replay the same daily line and current reclaim as the full archive, without extra points', () => {
  const full = sample();
  const first = rollNsePrefixes(sample('2026-06-10'),listing,id,{},{}).prefixes;
  assert.equal(first.XYZ.anchor,anchor);
  assert.equal(first.XYZ.through,'2026-05-08');
  const late = full.filter(f=>f.date>=first.XYZ.through);
  const roll = rollNsePrefixes(late,listing,id,first,{});
  assert.equal(roll.updated,1);
  assert.equal(roll.through,'2026-05-13');
  assert.equal(rollNsePrefixes(late,listing,id,roll.prefixes,{}).updated,0);
  assert.equal(read(late).ipoCross,undefined);
  const row = read(late,roll.prefixes.XYZ);
  assert.deepEqual(row.ipoCross, read(full).ipoCross);
  const hits = ipoCrossScan([row],'IN', now).matched;
  assert.equal(hits.length,1);
  assert.equal(hits[0].day,'2026-06-15');
  assert.equal(hits[0].previous,'2026-06-12');
  assert.equal(hits[0].anchor,anchor);
  assert.equal(hits[0].lastVwap,100);
  assert.equal(hits[0].source,'NSE daily');
  assert.equal(row.sma200,null);
});

test('missing files, changed ISIN, stale overlap, zero volume and unadjusted split days do not roll forward', () => {
  const first = rollNsePrefixes(sample('2026-06-10'),listing,id,{},{}).prefixes;
  const late = sample().filter(f=>f.date>=first.XYZ.through);
  const next = (files: BhavDay[], isins = id) => rollNsePrefixes(files,listing,isins,first,{}).prefixes.XYZ;
  assert.equal(next([]),undefined);
  assert.equal(next(late,{XYZ:'INE123A01027'}),undefined);
  assert.equal(next(late.filter(f=>f.date!=='2026-05-12')),undefined);
  assert.equal(next(late.slice(0,-1)),undefined);
  const prior = late[late.length-1].px.XYZ;
  prior[2]++;
  assert.equal(next(late),undefined);
  prior[2]--;
  const bar = late.find(f=>f.date==='2026-05-12')!.px;
  bar.XYZ[2]=0;
  assert.equal(next(late),undefined);
  bar.XYZ=[50,100,200,50,51,49];
  assert.equal(next(late),undefined);
});

test('pre-window archive and historical vendor data require a real common bar, verified price and inverse share basis', () => {
  const p: NsePrefix = { anchor, isin:id.XYZ, through:'2026-04-21', pv:3000, volume:30, h:110,l:90,c:100,v:20 };
  const b: DailyBars = { d:[p.through],o:[10],h:[11],l:[9],c:[10],v:[200] };
  const joined = joinNsePrefix(p,b,anchor,id.XYZ);
  assert.equal(joined?.volume,300);
  assert.equal(joined?.pv,3000);
  assert.equal(joined?.h,11);
  assert.equal(joinNsePrefix(p,b,anchor,'INE123A01027'),undefined);
  assert.equal(joinNsePrefix(p,b,'2026-04-17',id.XYZ),undefined);
  assert.equal(joinNsePrefix(p,{...b,v:[20]},anchor,id.XYZ),undefined);
  assert.equal(joinNsePrefix(p,{...b,l:[8]},anchor,id.XYZ),undefined);
  assert.equal(joinNsePrefix(p,{...b,d:['2026-04-22']},anchor,id.XYZ),undefined);
  assert.equal(joinNsePrefix(p,{...b,d:[anchor]},anchor,id.XYZ),undefined);
  assert.equal(buildIpoCross(b,'IN','2026-04-21',anchor,{ipoPrefix:joined}).ipoCross?.state,'noAnchor');
});

test('archived sums are bound to actual listings, never to the first vendor observation', () => {
  const a = archivedNse['3BBLACKBIO'];
  assert.equal(a.anchor,'2026-04-20');
  assert.ok(a.volume > a.v && a.pv > 0);
  assert.equal(archivedNse.ACGL.anchor,'2026-08-17');
  assert.equal(archivedNse.ADDIND.anchor,'2026-08-17');
  assert.equal(archivedNse.ADDIND.firstTrade,'2026-08-18');
  assert.equal(archivedJoins.KMEW.anchor,'2024-11-14');
  assert.equal(archivedJoins.KMEW.through,'2024-12-06');
  for (const p of [...Object.values(archivedNse),...Object.values(archivedJoins)]) {
    assert.match(p.isin,/^IN[A-Z0-9]{10}$/);
    assert.ok(p.anchor < p.through && p.h >= p.c && p.c >= p.l && p.l > 0);
    assert.ok(p.pv > 0 && p.volume >= p.v && p.v > 0);
  }
});

test('exchange history can replace leading vendor placeholders, never a conflicting traded bar', () => {
  const p: NsePrefix = { anchor, isin:id.XYZ, through:'2026-04-21', pv:3000, volume:30, h:110,l:90,c:100,v:20 };
  const b: DailyBars = { d:[anchor,p.through],o:[10,10],h:[10,11],l:[10,9],c:[10,10],v:[0,200] };
  assert.deepEqual(nseIpoHistory(p,b,anchor,id.XYZ).d,[p.through]);
  assert.equal(nseIpoHistory(p,b,anchor,'INE123A01027'),b);
  assert.equal(b.d[0],anchor);
  b.v[0]=1;
  assert.equal(nseIpoHistory(p,b,anchor,id.XYZ),b);
  b.v[0]=0;
  b.h[1]=12;
  assert.equal(nseIpoHistory(p,b,anchor,id.XYZ),b);
});
