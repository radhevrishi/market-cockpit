import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closingCandidates, confirmedReclaims, reclaimBatch, reclaimWindow, scanReclaims, visibleReclaims,
} from '../home-ema-reclaims-server';
import { chartReclaim, verifiedHistory, reclaimMid, officialNseClose } from '../home-ema-history';
import { _setSnapshotReaderForTests, type SnapshotData } from '../screener/snapshot-cache';
import { prevTradingDay } from '../exchange-calendar';
import type { ScreenRow } from '../screener/types';
import { GET } from '../../app/api/v1/home/ema-reclaims/route';
import { packSeries, type DailySeries } from '../chart-data';
import { NextRequest } from 'next/server';
import { readReclaims } from '../home-ema-reclaims-server';

const session = '2026-12-21';
const now = new Date(session + 'T15:00:00Z');
const close = new Date(session + 'T21:00:00Z');
const previous = prevTradingDay('US', session);
const seed = {date:previous, prev:100, stage:2, ema50:100, ema200:100,
  sum49:4900, turn19:19 * 300e6, sum29w:2900, past30w:100};
const prior = {t:'XYZ', n:'Example', sesD:Date.parse(previous)/86400000, sesC:100,
  scanEx:'NasdaqGS', reclaimSeed:seed} as ScreenRow;
const quote = {price:105, dayHigh:106, dayLow:100, prevClose:100, volume:3e6, marketTime:now.getTime()};
const snap: SnapshotData = {market:'US', rows:[prior], builtAt:previous+'T22:00:00Z', meta:{}};
const live = reclaimWindow('US', now);

test('the bell cuts off intraday results immediately, including India and short US days', () => {
  for (const [market,stamp] of [['IN', '2026-12-21T10:00:00Z'], ['US','2026-11-27T18:00:00Z'], ['US',close.toISOString()]] as const) {
    const bell = new Date(stamp);
    assert.equal(reclaimWindow(market, new Date(+bell-1)).mode, 'live');
    const view = reclaimWindow(market, bell);
    assert.equal(view.mode, 'confirmed');
    assert.equal(view.session, stamp.slice(0,10));
  }
  assert.equal(reclaimWindow('US', new Date('2026-12-25T15:00:00Z')).session, '2026-12-24');
  assert.equal(reclaimWindow('US', new Date(session+'T11:00:00Z')).session, previous);
});

test('same ticker in different markets, BSE, class shares and unknown venues', () => {
  assert.equal(reclaimMid('IN', {t:'XYZ', scanEx:'NSE'}),'IN:XYZ');
  assert.equal(reclaimMid('IN', {t:'XYZ', scanEx:'BSE'}),'IN:BSE:XYZ');
  assert.equal(reclaimMid('IN', {t:'XYZ.BO', scanEx:'NSE'}),null);
  assert.equal(reclaimMid('US', {t:'BRK.B', scanEx:'NYSE'}),'US:BRK.B');
  assert.equal(reclaimMid('US', {t:'XYZ', scanEx:'NSE'}),null);
  assert.equal(reclaimMid('IN', {t:'XYZ'}),null);
});

test('rotate through a busy market while refreshing hits every minute', () => {
  const mids = Array.from({length:1351}, (_,i) => 'US:T'+i);
  const seen = new Set<string>();
  let cursor = '';
  for (let i=0; i<4; i++) {
    const batch = reclaimBatch(mids, new Set(['US:T93']), cursor);
    assert.equal(batch.mids[0],'US:T93');
    assert.equal(new Set(batch.mids).size,400);
    batch.mids.forEach(m => seen.add(m));
    cursor = batch.cursor;
  }
  assert.equal(seen.size, mids.length);
});

test('intraday coverage and both lines, stale, withdrawn, wrong basis and delayed reads', async () => {
  const current = await scanReclaims(live, snap, undefined, async mids => {
    assert.deepEqual(mids, ['US:XYZ']);
    return new Map([[mids[0],quote]]);
  }, () => now);
  assert.ok(current);
  const shown = visibleReclaims(live, current, now);
  assert.equal(shown.status, 'ready');
  assert.equal(shown.checked,1);
  assert.deepEqual(shown.rows.map(r => r.lines), [[50,200]]);
  assert.equal(visibleReclaims(live, current, new Date(+now+181000)).status,'waiting');
  assert.equal(visibleReclaims(live, {...current, session:previous}, now).rows.length,0);
  assert.equal(visibleReclaims(reclaimWindow('US', close), current, close).rows.length,0);
  for (const q of [{...quote, price:102}, {...quote, prevClose:77}, {...quote,marketTime:+now-21*60000}]) {
    const result = await scanReclaims(live, snap, current, async () => new Map([['US:XYZ',q]]), () => now);
    assert.ok(result);
    assert.deepEqual(result.rows, []);
    assert.equal(result.coverage.length, q.price === 102 ? 1 : 0);
  }
  assert.equal(await scanReclaims(live,snap,current,async () => new Map([['US:XYZ', quote]]), () => close),null);
});

const closed = {...prior, sesD:Date.parse(session)/86400000, sesC:105, sesChg:5, sesV:315, dcr:83.3333,
  twSt:2, ma30P:4.8, ma30S:0, adv$:300, ema50:100+10/51, ema200:100+10/201} as ScreenRow;

function history() {
  const days = [session];
  while (days.length < 280) days.unshift(prevTradingDay('US', days[0]));
  const series = (p:number, end:number) => days.map(d => d === session ? end : p);
  return {chart:{result:[{meta:{symbol:'XYZ', fullExchangeName:'NasdaqGS', dataGranularity:'1d'},
    timestamp:days.map(d => Date.parse(d+'T15:00:00Z')/1000),
    indicators:{quote:[{close:series(100,105),volume:series(3e6,3e6),open:series(100,100),
      high:series(101,106), low:series(99,100)}]}}]}};
}

test('dated OHLCV history can confirm an old snapshot, mismatched and synthetic data cannot', () => {
  const bars = history();
  const recovered = verifiedHistory('US',session,closed,bars);
  assert.deepEqual(recovered?.hit?.lines,[50,200]);
  assert.equal(verifiedHistory('US',session,{...closed,scanEx:'NYSE'},bars),undefined);
  assert.equal(verifiedHistory('US',session,{...closed,ema200:110},bars),undefined);
  assert.equal(verifiedHistory('US',session,{...closed,sesC:120},bars),undefined);
  assert.equal(verifiedHistory('US',previous,closed,bars),undefined);
  bars.chart.result[0].indicators.quote[0].low.pop();
  assert.equal(verifiedHistory('US',session,closed,bars),undefined);
});

test('closed GET only reads current-session full Strong Closes, with explicit missing coverage', async () => {
  const view = reclaimWindow('US',close);
  assert.equal(closingCandidates(view,snap),null);
  const row = {...closed,reclaimClose:verifiedHistory('US',session,closed,history())};
  const snapshot = {...snap, builtAt:close.toISOString(),rows:[row,{...row, t:'THIN',adv$:1}]};
  const selected = closingCandidates(view,snapshot)!;
  assert.deepEqual(selected.map(r => r.t),['XYZ']);
  assert.equal(confirmedReclaims(view,snapshot,[closed]).status,'partial');
  assert.equal(confirmedReclaims(view,snapshot,selected).status,'ready');
  _setSnapshotReaderForTests({builtAt:async () => snapshot.builtAt,full:async () => snapshot});
  try {
    const answer = await readReclaims('US',() => close);
    assert.equal(answer.markets.US?.rows[0].t,'XYZ');
    assert.equal(answer.markets.US?.checked,1);
    assert.equal(answer.markets.IN,undefined);
    const invalid = await GET(new NextRequest('https://example.test/api/v1/home/ema-reclaims?market=AU'));
    assert.equal(invalid.status,400);
  } finally { _setSnapshotReaderForTests(null); }
});

test('official NSE file recovers both EMAs without synthetic ranges or stale prices', () => {
  const d = '2027-01-01';
  const indian = {...closed, scanAt:d, sesD:Date.parse(d)/86400000, scanEx:'NSE',
    sesV:31.5, ema50:101+8/51, ema200:102+6/201, adv$:30};
  const day: import('../screener/tech').NseDay = [105,100,3e6,101,106,100];
  const file = {date:d, px:{XYZ:day}};
  assert.deepEqual(officialNseClose(d,indian,file)?.hit?.lines,[50,200]);
  assert.equal(officialNseClose(d,{...indian,scanAt:previous},file),undefined);
  assert.equal(officialNseClose(d,{...indian,scanEx:'BSE'},file),undefined);
  assert.equal(officialNseClose(d,{...indian,ema50:closed.ema50},file),undefined);
  assert.equal(officialNseClose(d,{...indian,sesV:32},file),undefined);
  assert.equal(officialNseClose(d,{...indian,dcr:81},file),undefined);
  assert.equal(officialNseClose(d,{...indian,pxConflict:1},file),undefined);
  assert.equal(officialNseClose(d,indian,{...file,date:previous}),undefined);
  assert.equal(officialNseClose(d,indian,{date:d,px:{XYZ:[105,100,3e6]}}),undefined);
});

function indiaChart(t: string, low=99): DailySeries {
  const d = ['2027-01-01'];
  while (d.length < 275) d.unshift(prevTradingDay('IN',d[0]));
  const bars = d.map((s,i) => ({t:Date.parse(s),o:i===274?102:100,h:i===274?105.5:101,
    l:i===274?low:99,c:i===274?105:100,v:4e6}));
  return {symbol:t+'.NS', exchange:'NSE',currency:'INR',name:t,granularity:'1d',bars};
}

function indiaRow(t: string, low=99): ScreenRow {
  return {...closed,t, scanAt:'2027-01-01', scanEx:'NSE', sesD:20819, sesV:31.5,
    dcr:(105-low)/(105.5-low)*100, adv$:30};
}

test('chart fallback checks the dated low, prior EMAs and trading venue against the closing screen', () => {
  const when = Date.parse('2027-01-01T10:00:00Z');
  const r = indiaRow('XYZ'), series = indiaChart('XYZ');
  const check = (s:DailySeries, tick=r, at=when) => chartReclaim('IN','2027-01-01',tick,s,at);
  const extended = {...series,bars:[...series.bars,{t:when+86400000,o:200,h:209,l:199,c:206,v:3e6}]};
  assert.deepEqual(check(extended)?.hit?.lines,[50,200]);
  assert.equal(check(series,r,when-1),undefined);
  assert.equal(check({...series,lastBarSynthetic:true,quoteAt:'2027-01-01T09:30:00Z'}),undefined);
  assert.equal(check({...series,exchange:'BSE'}),undefined);
  assert.equal(check({...series,symbol:'XYZ.BO'}),undefined);
  assert.equal(check({...series,bars:series.bars.slice(0,-1)}),undefined);
  assert.equal(check({...series,bars:series.bars.slice(-200)}),undefined);
  assert.equal(check(series,{...r,dcr:81}),undefined);
  assert.equal(check(series,{...r,sesC:106}),undefined);
  assert.equal(check(series,{...r,ema50:108}),undefined);
  assert.equal(check(series,{...r,scanAt:previous}),undefined);
});

test('Home uses a single bounded database-only read for 13 stored daily charts and no official file',async () => {
  const at = new Date('2027-01-01T11:00:00Z');
  const rows = Array.from({length:13},(_,i) => indiaRow('TEST'+i, i<2?99:101));
  const snapshot = {...snap,market:'IN' as const,rows, builtAt:at.toISOString()};
  const oldUrl = process.env.DATABASE_URL, oldPool = (globalThis as any).__MC_PG_POOL__;
  const originalFetch = globalThis.fetch;
  let chartReads = 0, requests = 0;
  _setSnapshotReaderForTests({builtAt:async () => snapshot.builtAt,full:async () => snapshot});
  process.env.DATABASE_URL = 'postgres://example.invalid/test';
  (globalThis as any).__MC_PG_POOL__ = {query:async (sql:string,[keys]: [string[]]) => {
    if (!sql.includes('SELECT key,data,fetched_at')) return {rows:[]};
    chartReads++;
    assert.deepEqual(keys,rows.map(r => 'chart-series:v1:IN:'+r.t+':10y:auto'));
    return {rows:keys.map((key,i) => ({key,fetched_at:at,data:packSeries(indiaChart(rows[i].t,i<2?99:101))}))};
  }};
  globalThis.fetch = async () => {requests++; throw Error('unexpected network call')};
  try {
    for (let i=0;i<2;i++) {
      const result = (await readReclaims('IN', () => at)).markets.IN!;
      assert.equal(result.eligible,13);
      assert.equal(result.checked,13);
      assert.equal(result.status,'ready');
      assert.deepEqual(result.rows.map(r => r.t),['TEST0','TEST1']);
    }
    assert.equal(chartReads,1);
    assert.equal(requests,0);
  } finally {
    if (oldUrl===undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL=oldUrl;
    (globalThis as any).__MC_PG_POOL__=oldPool;
    globalThis.fetch=originalFetch;
    _setSnapshotReaderForTests(null);
  }
});
