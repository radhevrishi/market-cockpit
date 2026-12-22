import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IBD_REFERENCE } from '../command-center/ibd-reference';
import { rankIbdLeaders, tenWeekAverage, weekLastSession } from '../command-center/ibd-leaders';
import { addDays } from '../exchange-calendar';
import type { ScreenRow } from '../screener/types';

const session = '2026-12-18';
const today = new Date('2026-12-20T21:40:00Z');
const row = (ticker: string, value: number): ScreenRow => ({
  t: ticker, n: ticker, q: 'Q3 2026', exch: ['NASDAQ'], ind: 'Software', scanAt: session,
  scan: { session: 'completed', asOf: session }, scanPx: 25, px: 25, sma10W: 20,
  'adv$': 15, rsR: 99, epsQYoY: value, epsTTMYoY: value, revQYoY: value, revTTMYoY: value,
  opmTTM: value, roeTTM: value, udv: value,
} as ScreenRow);
const candidates = Array.from({ length: 600 }, (_, i) => row('F' + String(i).padStart(3, '0'), i));

test('preserves all 50 screenshot tickers and published ranks plus RS, including the short tickers and unmatched names', () => {
  const expected = 'TENB SN ETON PAYS MGNI QLYS GDYN CDNA RDWR PANW VCEL S SEZL PGNY GCT P ZS ATEN BB RELY CVLT ANF AMPL REGN EXTR ONC HAE PLMR FROG CBOE CPAY OSW QNST AZTA KNSA EXEL BOX APPN EXPO MOD ALRM UFPT CRAI ARGX FIGS HAS RPRX LIVN FLYW GMAB'.split(' ');
  assert.deepEqual(IBD_REFERENCE.map(r => r.ticker), expected);
  assert.deepEqual(IBD_REFERENCE.map(r => r.rank), Array.from({ length: 50 }, (_, i) => i + 1));
  assert.deepEqual(IBD_REFERENCE.map(r => r.rs), [99,99,99,98,98,98,99,99,98,98,98,99,97,97,97,98,97,98,99,96,96,97,98,96,96,96,97,95,98,95,95,96,96,98,98,95,97,98,95,94,94,95,94,93,98,93,94,95,96,98]);
  const result = rankIbdLeaders([row('TENB', 1000), row('P', 990), ...candidates], today);
  assert.equal(result.byTicker.get('TENB')?.rank, 1);
  assert.equal(result.byTicker.get('P')?.rank, 2);
  assert.equal(result.byTicker.has('ONC'), false);
  assert.equal(result.leaders.some(r => r.ticker === 'ONC'), false);
});

test('enforces dated close, exchange, trend, liquidity and RS while capping at 50 without padding', () => {
  const specialRows = [
    { ...row('PAYS', 1000), 'adv$': 14.99 },
    { ...row('OTCNAME', 1000), exch: ['OTC'] },
    { ...row('TRENDBREAK', 1000), sma10W: 25, sma50: 20 },
    { ...row('RSLOW', 1000), rsR: 89 },
    { ...row('BADPX', 1000), scanPx: 9.99 },
    { ...row('NODATA', 1000), q: null },
    { ...row('STALE', 1000), scanAt: '2026-12-17' },
    { ...row('LEGACY', 1000), sma10W: null, sma50: 21 },
    { ...row('LIVE', 1000), scanAt: '2026-12-21', scan: { session: 'open', asOf: '2026-12-21' } },
  ] as ScreenRow[];
  const result = rankIbdLeaders([...specialRows, ...candidates], today);
  assert.equal(result.session, session);
  assert.equal(result.leaders.length, 50);
  assert.equal(new Set(result.leaders.map(r => r.ticker)).size, 50);
  assert.equal(result.leaders[0].ticker, 'LEGACY');
  assert.equal(result.leaders[0].proxy, true);
  for (const ticker of ['PAYS','OTCNAME','TRENDBREAK','RSLOW','BADPX','NODATA','STALE','LIVE']) assert.equal(result.byTicker.get(ticker)?.rank, null);
  assert.equal(result.byTicker.get('F548')?.reason, 'Qualified outside the top 50');
  assert.ok(result.leaders.every(r => r.composite! >= 90 && r.rs! >= 90));
  assert.deepEqual(rankIbdLeaders([...candidates].reverse(), today).leaders, rankIbdLeaders(candidates, today).leaders);
  assert.ok(rankIbdLeaders(candidates.slice(0, 40), today).leaders.length < 50);
});

test('uses ten actual completed weekly closes, including a holiday-shortened week, with no midweek look-ahead', () => {
  assert.equal(weekLastSession('2026-12-21'), '2026-12-24');
  const end = '2026-12-24';
  const d = Array.from({ length: 10 }, (_, i) => weekLastSession(addDays(end, -7 * (9 - i))));
  const c = d.map((_, i) => 11 + i);
  assert.equal(tenWeekAverage({ d, c }, new Date('2026-12-24T20:00:00Z')), 15.5);
  assert.equal(tenWeekAverage({ d, c }, new Date('2026-12-23T23:00:00Z')), null);
  assert.equal(tenWeekAverage({ d: d.filter((_, i) => i !== 4), c: c.filter((_, i) => i !== 4) }, new Date('2026-12-24T20:00:00Z')), null);
});

test('India IBD-style ranks NSE and BSE stocks using rupee price, crore turnover and actual weekly history', () => {
  const india = (r: ScreenRow): ScreenRow => ({ ...r, exch: ['NSE'], scanPx: 100, sma10W: 95, 'adv$': 20 });
  const fixtures = [...candidates.map(india), { ...india(row('NSELEADER', 1200)), exch: ['BSE'] },
    { ...india(row('LOWTURNOVER', 1100)), 'adv$': 19.99 }, { ...india(row('PENNY', 1100)), scanPx: 99.99 },
    { ...india(row('NO10W', 1100)), sma10W: null, sma50: 80 }, row('USONLY', 1200)];
  const result = rankIbdLeaders(fixtures, today, 'IN');
  assert.equal(result.leaders.length, 50);
  assert.equal(result.leaders[0].ticker, 'NSELEADER');
  assert.ok(result.leaders.every(x => !x.proxy));
  for (const ticker of ['LOWTURNOVER', 'PENNY', 'NO10W', 'USONLY']) assert.equal(result.byTicker.get(ticker)?.rank, null);
  const d = Array.from({ length: 10 }, (_, i) => weekLastSession(addDays('2026-12-24', -7 * (9 - i)), 'IN'));
  const c = d.map((_, i) => 11 + i);
  assert.equal(tenWeekAverage({ d, c }, new Date('2026-12-24T11:00:00Z'), 'IN'), 15.5);
  assert.equal(tenWeekAverage({ d, c }, new Date('2026-12-24T09:00:00Z'), 'IN'), null);
});

test('the list stays full while the market is open: live rows rank on their last completed close', () => {
  const open = new Date('2026-12-22T06:34:00Z');   // 12:04 in India
  const completed = (r: ScreenRow): ScreenRow => ({ ...r, exch: ['NSE', 'BSE'], scanPx: 150, sma10W: 120, 'adv$': 20,
    scanAt: '2026-12-21', scan: { session: 'completed', asOf: '2026-12-21', px: 150 } } as ScreenRow);
  const live = (r: ScreenRow, px = 150): ScreenRow => ({ ...completed(r), scanAt: '2026-12-22', scanPx: 90,
    scan: { session: 'completed', asOf: '2026-12-21', px }, cc: { sma50: 110 } } as unknown as ScreenRow);
  const few = Array.from({ length: 10 }, (_, i) => completed({ ...row('OLD' + i, i), rsR: 40 }));
  const rows = [...few, live(row('UNDER10W', 1000), 119), ...candidates.map(r => live(r))];
  const result = rankIbdLeaders(rows, open, 'IN');
  assert.equal(result.session, '2026-12-21');
  assert.equal(result.leaders.length, 50);
  assert.equal(result.live, 601);
  assert.equal(result.byTicker.get('UNDER10W')?.reason, 'Close below the trend requirement');
  // the stored weekly selection still reads finished sessions only
  assert.equal(rankIbdLeaders(rows, open, 'IN', true).evaluated, 10);
});

test('the first companies of a new session do not empty the list for the rest', () => {
  const evening = new Date('2026-12-21T22:00:00Z');
  const next = (r: ScreenRow): ScreenRow => ({ ...r, scanAt: '2026-12-21', scan: { session: 'completed', asOf: '2026-12-21' } } as ScreenRow);
  const early = rankIbdLeaders(candidates.map((r, i) => i < 30 ? next(r) : r), evening);
  assert.equal(early.session, session);
  assert.equal(early.leaders.length, 50);
  assert.equal(rankIbdLeaders(candidates.map((r, i) => i < 400 ? next(r) : r), evening).session, '2026-12-21');
});
