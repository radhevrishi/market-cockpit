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

test('IPO cross uses both running HLC3 lines and weights, retaining a return below the line', () => {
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
  assert.equal(scan.matched[0].above, false);
  assert.equal(scan.matched[0].pct, (90 / series[3]! - 1) * 100);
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
  const early = read(bars(days,[100,110,110,100]));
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
    assert.deepEqual(read(b),{session,state:'incomplete'});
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
