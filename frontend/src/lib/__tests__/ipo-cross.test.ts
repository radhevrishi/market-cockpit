import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchoredVwapSeries } from '../anchored-vwap';
import { addDays, isTradingDay } from '../exchange-calendar';
import { includeIpoSessions, buildIpoCross, barsFromDate, ipoHistoryDays, listingDate } from '../screener/ipo-cross-build';
import { ipoCrossScan } from '../screener/ipo-cross';
import { assembleInRow, parseEquityListings, type BhavDay } from '../screener/in-build';
import { assembleUsRows } from '../screener/us-build';
import { framePeriods } from '../screener/sec-assemble';
import { HISTORY_DAYS, type TechStored } from '../screener/tech-fetch';
import { rowsJson, type ScreenMarket, type ScreenRow } from '../screener/types';
import type { DailyBars } from '../screener/tech';

const session = '2026-06-15', now = new Date(session + 'T22:00Z');
const days = ['2026-06-10', '2026-06-11', '2026-06-12', session];
function bars(d: string[], c = d.map(() => 100)): DailyBars {
  return { d, c, o: [...c], h: [...c], l: [...c], v: c.map(() => 1) };
}
function sessions(first: string, last: string, m: ScreenMarket = 'US') {
  const d: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) if (isTradingDay(m, day)) d.push(day);
  return d;
}
function read(b: DailyBars, market: ScreenMarket = 'US', at = session) {
  return buildIpoCross(b, market, at, b.d[0]).ipoCross!;
}
const recross = bars(days, [100, 110, 90, 120]);

test('IPO cross uses both running HLC3 lines and weights, excluding a return below the line from active reclaims', () => {
  const b = bars(days, [99, 101, 101, 90]);
  b.h[0] = 102; // 99 close, 100 HLC3
  b.v[0] = 3;
  const r = read(b), series = anchoredVwapSeries(b, 0).vwap;
  assert.equal(r.state, 'checked');
  assert.equal(r.hit?.day, days[1]);
  assert.equal(r.hit?.previousClose, 99);
  assert.equal(r.hit?.previousVwap, 100);
  assert.equal(r.hit?.vwap, 100.25);
  assert.equal(r.hit?.lastVwap, series[3]);
  const scan = ipoCrossScan([{t:'AA', ipoCross:r}], 'US', now);
  assert.equal(scan.checked, 1);
  assert.deepEqual(scan.matched, []);
});

test('each close uses its own line, never the latest line or an intraday touch', () => {
  const b = bars(days, [100, 110, 112, 90]);
  b.l[0] = 70; // above since listing
  b.h[2] = 124;
  assert.deepEqual(read(b), {session,state:'checked'});
  assert.equal(read(bars(days,[100,100,100,100])).hit, undefined);
  assert.equal(read(bars(days,[0.1,0.1,0.1,0.1])).hit, undefined);
  const tie = read(bars(days,[100,120,110,110])).hit!;
  assert.equal(tie.previousClose,tie.previousVwap);
  assert.equal(tie.lastClose,tie.lastVwap);
});

test('repeated crossings count once per symbol, newest first, with the latest day and prior close', () => {
  const r = read(recross);
  assert.equal(r.hit?.crossings, 2);
  assert.equal(r.hit?.previous, '2026-06-12');
  assert.equal(r.hit?.day, session);
  const early = read(bars(days,[100,110,110,110]));
  const rows = [{t:'OLD',ipoCross:early},{t:'M&M',ipoCross:r},{t:'M&M',ipoCross:r}];
  const scan = ipoCrossScan(Object.freeze(rows),'US',now);
  assert.equal(scan.total,2);
  assert.deepEqual(scan.matched.map(h=>h.t), ['M&M','OLD']);
  assert.deepEqual(ipoCrossScan(rows.slice(0,1),'US',now).matched.map(h=>h.t), ['OLD']);
  assert.deepEqual(ipoCrossScan([], 'US', now).matched, []);
});

test('30 calendar days include the first date, allow the previous close outside, and expire the next day', () => {
  const d = sessions('2026-05-15','2026-06-17');
  const b = bars(d, d.map((_,i)=>i ? 102 : 100));
  const june16 = read(b,'US','2026-06-16');
  assert.equal(june16.hit?.day,'2026-05-18');
  assert.equal(june16.hit?.previous,'2026-05-15');
  assert.equal(read(b,'US','2026-06-17').hit,undefined);
  assert.equal(ipoCrossScan([{t:'AA',ipoCross:june16}],'US',new Date('2026-06-16T21:00Z')).from,'2026-05-18');
});

test('unfinished bars never count, exchange time, holidays and early closes advance independently', () => {
  assert.equal(read(recross,'US','2026-06-12').hit?.day,'2026-06-11');
  const during = new Date('2026-06-15T17:00Z');
  assert.equal(ipoCrossScan([], 'US', during).session,'2026-06-12');
  assert.equal(ipoCrossScan([], 'IN', during).session,session);
  assert.equal(ipoCrossScan([], 'US', new Date('2026-11-27T18:05Z')).session,'2026-11-27');
  assert.equal(ipoCrossScan([], 'US', new Date('2026-11-27T17:55Z')).session,'2026-11-25');
});

test('no inferred listing from a truncated window, a year, or a stale first price', () => {
  assert.equal(buildIpoCross(recross,'US',session,undefined).ipoCross?.state,'noAnchor');
  assert.equal(buildIpoCross(recross,'US',session,'2026-06-09').ipoCross?.state,'noAnchor');
  assert.equal(read(bars([session])).state,'incomplete');
  assert.equal(listingDate('US',undefined,null,2026),undefined);
  assert.equal(listingDate('US',undefined,Date.parse(days[0])/1000,2025),undefined);
  assert.equal(listingDate('US',undefined,Date.parse(days[0])/1000,2026),days[0]);
  assert.equal(listingDate('IN',undefined,Date.parse(days[0])/1000),undefined);
});

test('NSE listing day overrides predecessor history and vendor data starts, rejects malformed dates and non-equities', () => {
  const csv = 'SYMBOL, SERIES, DATE OF LISTING\nTCS,EQ,25-AUG-2004\nBAD,EQ,31-FEB-2025\nMENONBE,BE,09-Mar-2015\nBOND,N1,01-JAN-2020';
  assert.deepEqual(parseEquityListings(csv),{TCS:'2004-08-25',MENONBE:'2015-03-09'});
  const start = listingDate('IN',days[2],Date.parse(days[0])/1000);
  assert.equal(buildIpoCross(recross,'IN',session,start).ipoCross?.hit?.crossings,1);
  assert.equal(buildIpoCross(recross,'IN',session,start).ipoCross?.hit?.anchor,days[2]);
});

test('incomplete coverage cannot create events from missing closes, bad volume or duplicate dates', () => {
  for (const b of [bars(days.slice(0,-1)),bars([days[0],session]),bars([days[0],days[1],days[1],session]),
    {...recross,v:[1,1,0,1]}, {...recross,v:[1,1,1,-1]}, {...recross,h:[100,NaN,90,120]}]) {
    const r = read(b);
    assert.equal(r.session,session);
    assert.equal(r.state,'incomplete');
    assert.equal(r.hit,undefined);
    assert.ok(r.reason);
  }
});

test('current checked, stale, pending, missing and conflicting evidence remain distinct', () => {
  const r = read(recross);
  const rows: Pick<ScreenRow,'t'|'ipoCross'|'pxConflict'>[] = [
    {t:'A',ipoCross:r}, {t:'B',ipoCross:{session,state:'checked'}}, {t:'C'},
    {t:'D',ipoCross:{...r,session:days[2]}}, {t:'E',ipoCross:{session,state:'noAnchor'}},
    {t:'F',ipoCross:{session,state:'incomplete'}}, {t:'G',ipoCross:r,pxConflict:1},
    {t:'H',ipoCross:{...r,hit:{...r.hit!,day:'2026-05-04'}}}, {t:'I',ipoCross:{...r,hit:{...r.hit!,close:89}}},
  ];
  const { matched,...coverage } = ipoCrossScan(rows,'US',now);
  assert.deepEqual(matched.map(h=>h.t),['A']);
  assert.deepEqual(coverage, {session,from:'2026-05-17',total:9,checked:2,pending:1,stale:1,noAnchor:1,incomplete:4});
});

test('one cold full read then validated bounded checkpoint on a legacy symbol gives identical proof', () => {
  const d = sessions('2009-01-05', session);
  const b = bars(d);
  b.h[d.length - 1] = b.c[d.length - 1] = 112;
  const ipoD = Date.parse(d[0]) / 86400000;
  assert.ok(ipoHistoryDays('US',session,HISTORY_DAYS,undefined)>HISTORY_DAYS);
  assert.ok(ipoHistoryDays('US',session,HISTORY_DAYS,{ipoD})>HISTORY_DAYS);
  const cold = buildIpoCross(b,'US',session,d[0],undefined,true);
  assert.ok(cold.ipoPrefix);
  assert.equal(cold.ipoCross?.hit?.vwap,anchoredVwapSeries(b,0).vwap.at(-1));
  assert.equal(ipoHistoryDays('US',session,HISTORY_DAYS,{ipoD,...cold}),HISTORY_DAYS);
  const recent = barsFromDate(b,addDays(session,1-HISTORY_DAYS));
  assert.ok(recent.d.length < d.length);
  assert.deepEqual(buildIpoCross(recent,'US',session,d[0],cold),cold);
  recent.c[recent.d.indexOf(cold.ipoPrefix.through)] /= 2;
  const split = buildIpoCross(recent,'US',session,d[0],cold);
  assert.equal(split.ipoCross?.state,'incomplete');
  assert.equal(split.ipoPrefix,undefined);
  assert.ok(ipoHistoryDays('US',session,HISTORY_DAYS,{ipoD,...split}) > HISTORY_DAYS);
});

test('a provider with truncated older history is not repeatedly asked for full history on each refresh', () => {
  const listing = '1995-02-08';
  const cold = buildIpoCross(recross,'IN',session,listing,undefined,true);
  assert.equal(cold.ipoCross?.state,'noAnchor');
  assert.equal(ipoHistoryDays('IN',session,HISTORY_DAYS,{ipoD:null,...cold},listing),HISTORY_DAYS);
  assert.ok(ipoHistoryDays('IN',addDays(session,31),HISTORY_DAYS,{ipoD:null,...cold},listing)>HISTORY_DAYS);
});

test('real IN and US snapshot assembly includes only current universe tickers and does not expose private cache', () => {
  const u = { ipoCross:read(recross),ipoListed:'private' } as TechStored;
  const market = { t:'US',n:'US',px:120,chg:0,vol:1,mc:1,sec:null,ind:null };
  const us = assembleUsRows([market],new Map(),{},framePeriods(now),
    new Map([['US',u],['OUTSIDE',u]]),new Map(),new Map(),new Map(),{},session).rows;
  const file: BhavDay = {date:session,px:{'INDIA':[120,90,1]}};
  const india = [assembleInRow('INDIA','India',file,[file],undefined,{...u,ipoCross:read(recross,'IN')},undefined,undefined,now)];
  for (const [m, rows] of [['US',us],['IN',india]] as const) {
    const json = rowsJson(rows);
    assert.ok(!json.includes('private') && !json.includes('OUTSIDE'));
    const hits = ipoCrossScan(JSON.parse(json),m,now).matched;
    assert.deepEqual(hits.map(h=>h.t),[m === 'US' ? 'US':'INDIA']);
  }
});

test('a recent Indian listing is scanned from complete NSE files even with no technical cache or Yahoo rows', () => {
  const bhav: BhavDay[] = days.map((date,i) => {
    const close = recross.c[i];
    return { date, px: { NEW: [close,recross.c[i-1] ?? close,10,close,close,close] } } as BhavDay;
  }).reverse();
  const row = (files: BhavDay[]) => assembleInRow('NEW','New',files[0],files,undefined,undefined,undefined,undefined,now,days[0]);
  const hit = ipoCrossScan([row(bhav)],'IN',now).matched[0];
  assert.equal(hit.source,'NSE daily');
  assert.equal(hit.crossings,2);
  assert.equal(hit.anchor,days[0]);
  assert.equal(row(bhav.slice(0,-1)).ipoCross,undefined);
  assert.equal(row(bhav.filter(f=>f.date!==days[1])).ipoCross,undefined);
  bhav[0].px.NEW[1] = 45; // prior session was 90, so the exchange signals a basis change
  assert.equal(row(bhav).ipoCross,undefined);
});

test('a large hole in an otherwise plausible history is reported as incomplete', () => {
  const d = ['2020-06-01', ...sessions('2026-05-01',session)];
  assert.equal(read(bars(d)).state,'incomplete');
});

test('dated NSE Muhurat turnover is counted once in IPO VWAP without changing regular indicator bars', () => {
  const b: DailyBars = {
    d: ['2026-11-06','2026-11-09'], o:[100,102], h:[100,102], l:[100,102], c:[100,102], v:[10,10],
  };
  const sunday: BhavDay = {date:'2026-11-08',px:{NEW:[90,100,20,90,90,90]}};
  const merged = includeIpoSessions(b,'NEW',[sunday])!;
  assert.deepEqual(b.d,['2026-11-06','2026-11-09']);
  assert.deepEqual(merged.d,['2026-11-06','2026-11-08','2026-11-09']);
  assert.equal(includeIpoSessions(merged,'NEW',[sunday]),merged);
  assert.equal(buildIpoCross(b,'IN',b.d[1],b.d[0]).ipoCross?.state,'incomplete');
  const r = buildIpoCross(merged,'IN',b.d[1],b.d[0]).ipoCross;
  const hit = ipoCrossScan([{t:'NEW',ipoCross:r}],'IN',new Date('2026-11-09T15:00Z')).matched[0];
  assert.equal(hit.previous,'2026-11-08');
  assert.equal(hit.vwap,95.5);
  sunday.px.NEW[1] = 50;
  assert.equal(includeIpoSessions(b,'NEW',[sunday]),null);
});

test('active reclaims reject sustained strength from months ago and a return to the line, but allow a fresh recross', () => {
  for (const m of ['IN','US'] as const) {
    const d = sessions('2026-01-05',session,m);
    const c: number[] = d.map((_,i) => i ? 110 : 100);
    const check = () => ipoCrossScan([{t:'HELD',ipoCross:read(bars(d,c),m)}],m,now);
    assert.deepEqual(check().matched, []);
    c[c.length-2]=85;
    const h = check().matched[0];
    assert.equal(h.day,session);
    assert.equal(h.ageDays,m === 'IN'?1:0);
    assert.ok(h.previousClose <= h.previousVwap && h.close > h.vwap && h.lastClose > h.lastVwap);
    const touch = read(bars(days,[100,120,110,110]),m);
    assert.ok(touch.hit);
    assert.deepEqual(ipoCrossScan([{t:'TIE',ipoCross:touch}],m,now).matched,[]);
  }
});

test('a session-cached reclaim expires at local midnight before the next close, including weekends', () => {
  const d = sessions('2026-05-13','2026-06-12');
  const historic = read(bars(d,d.map((_,i)=>i ? 112 : 100)),'US','2026-06-12');
  assert.equal(historic.hit?.day,'2026-05-14');
  const scan = (time:string) => ipoCrossScan([{t:'BOUNDARY',ipoCross:historic}],'US',new Date(time));
  const friday = scan('2026-06-13T03:59:59Z');
  assert.equal(friday.matched[0].ageDays,29);
  assert.equal(friday.from,'2026-05-14');
  const saturday = scan('2026-06-13T04:00:00Z');
  assert.equal(saturday.session,friday.session);
  assert.equal(saturday.checked,1);
  assert.equal(saturday.from,'2026-05-15');
  assert.deepEqual(saturday.matched,[]);
  assert.deepEqual(scan('2026-06-15T16:30Z').matched,[]);
});

test('active result matches an independent integer comparison over varied listing ages, volumes and price paths', () => {
  // Compare close × 3 × cumulative volume directly with cumulative (H+L+C) × volume.
  let seed = 43;
  const roll = (n: number) => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) % n);
  for (const m of ['IN','US'] as const) {
    const dates = sessions('2026-01-05',session,m);
    const first = m==='IN'?'2026-05-18':'2026-05-17';
    for (let i=0;i<500;i++) {
      const d = dates.slice(roll(dates.length-1));
      const b = bars(d,d.map(()=>100+roll(55)));
      let cum=0, vol=0, priorAbove: boolean|undefined, expected: string|undefined;
      for(let j=0;j<d.length;j++) {
        b.h[j]+=roll(7); b.l[j]-=roll(9); b.v[j]=1+roll(100000);
        vol+=b.v[j];
        cum+=(b.h[j]+b.l[j]+b.c[j])*b.v[j];
        const above = 3*b.c[j]*vol > cum;
        if(!above) expected=undefined;
        else if(priorAbove===false && d[j]>=first) expected=d[j];
        priorAbove=above;
      }
      const scan = ipoCrossScan([{t:'PATH',ipoCross:read(b,m)}],m,now);
      assert.equal(scan.checked,1);
      assert.equal(scan.matched[0]?.day,expected,m+' price path '+i);
    }
  }
});
