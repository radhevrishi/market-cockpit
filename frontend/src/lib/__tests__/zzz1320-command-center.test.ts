import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CC_SCREENS, runCc, rvolBar, sessionDone, cleanLayout, withLive, poolForLive, type CcCtx } from '../command-center/screens';

const now = new Date('2026-12-01T20:00:00Z');   // Tuesday 15:00 New York
const ctx = (p: Partial<CcCtx> = {}): CcCtx => ({ market: 'US', now, sessionDone: 1, smallMid: true, ...p });
const day = Math.floor(now.getTime() / 86_400_000);
const row = (p: Record<string, unknown>) => ({ t: 'ABC', n: 'Abc Inc', px: 50, chg: 0, mc: 2_000, sma50: 40, sma200: 30, ema200: 32, twSt: 2, avgVol10: 2_000_000, hi52: 52, perf1M: 5, perf6M: 10, ...p }) as any;
const scr = (id: string) => CC_SCREENS.find((s) => s.id === id)!;

test('01 IPO leaders: listed < 12 months, above 50-day, up 20%+ in a month', () => {
  assert.equal(runCc([row({ ipoD: day - 200, perf1M: 25 })], scr('ipo-leaders'), ctx()).length, 1);
  assert.equal(runCc([row({ ipoD: day - 400, perf1M: 25 })], scr('ipo-leaders'), ctx()).length, 0);
  assert.equal(runCc([row({ ipoD: day - 200, perf1M: 15 })], scr('ipo-leaders'), ctx()).length, 0);
});
test('02 daily gainers need liquidity and price above $5, no relative volume rule', () => {
  assert.equal(runCc([row({ chg: 6, rvol: 0.2 })], scr('daily-gainers'), ctx()).length, 1);
  assert.equal(runCc([row({ chg: 6, avgVol10: 100_000 })], scr('daily-gainers'), ctx()).length, 0);
  assert.equal(runCc([row({ chg: 6, px: 4, sma50: 3 })], scr('daily-gainers'), ctx()).length, 0);
});
test('03 RS Stage 2 leaders', () => {
  assert.equal(runCc([row({ perf6M: 45 })], scr('rs-stage2'), ctx()).length, 1);
  assert.equal(runCc([row({ perf6M: 45, hi52: 60 })], scr('rs-stage2'), ctx()).length, 0);   // 17% off the high
  assert.equal(runCc([row({ perf6M: 45, sma50: 25 })], scr('rs-stage2'), ctx()).length, 0);  // 50-day under 200-day
});
test('04 volume surge: relative-volume bar is scaled during the session', () => {
  assert.equal(rvolBar(1), 0.8);
  assert.equal(rvolBar(0.25), 0.35);
  const r = row({ chg: 4, rvol: 0.5 });
  assert.equal(runCc([r], scr('volume-surge'), ctx({ sessionDone: 1 })).length, 0);
  assert.equal(runCc([r], scr('volume-surge'), ctx({ sessionDone: 0.5 })).length, 1);
});
test('small + mid caps only by default', () => {
  assert.equal(runCc([row({ perf6M: 45, mc: 50_000 })], scr('rs-stage2'), ctx()).length, 0);
  assert.equal(runCc([row({ perf6M: 45, mc: 50_000 })], scr('rs-stage2'), ctx({ smallMid: false })).length, 1);
  assert.equal(runCc([row({ perf6M: 45, mc: 20_000 })], scr('rs-stage2'), ctx({ market: 'IN' })).length, 1);   // ₹20,000 Cr
});
test('live prices are laid over the snapshot and decide today\'s move', () => {
  const rows = [row({ chg: 1 })];
  const pool = poolForLive(rows, scr('daily-gainers'), ctx({ sessionDone: 0.4 }));
  assert.equal(pool.length, 1);
  const live = withLive(rows, { 'US:ABC': { last: 53, chgPct: 6 } }, 'US');
  assert.equal(runCc(live, scr('daily-gainers'), ctx()).length, 1);
});
test('session share: open, closed, weekend', () => {
  assert.ok(Math.abs(sessionDone('US', now) - 330 / 390) < 1e-9);
  assert.equal(sessionDone('US', new Date('2026-12-01T22:00:00Z')), 1);
  assert.equal(sessionDone('IN', new Date('2026-12-05T06:00:00Z')), 1);   // Saturday
});
test('layout cleaning', () => {
  const l = cleanLayout({ v: 2, market: 'IN', charts: 4, tfs: ['W', 'bad'], leftW: 9999 });
  assert.equal(l.market, 'IN'); assert.equal(l.charts, 4); assert.equal(l.leftW, 1000);
  const o = cleanLayout({ market: 'US', charts: 2, leftW: 400 });   // saved before zzz1322
  assert.equal(o.charts, 2); assert.equal(o.leftW, 560);
  assert.deepEqual(l.tfs, ['W', 'W', '60m', '15m']);
  assert.equal(cleanLayout(null).screen, 'rs-stage2');
});

import { keyStats } from '../command-center/key-stats';
test('zzz1321 key numbers: distance from high / averages, RS, stage, money in market units', () => {
  const s = keyStats({ t: 'ABC', n: 'Abc', px: 90, chg: 2, hi52: 100, sma50: 80, sma200: 60, mc: 2500, revQYoY: 30, twSt: 2, twH: 2, 'adv$': 12 } as any, 'US', 85, now);
  const by = Object.fromEntries(s.map((x) => [x.k, x]));
  assert.equal(by['From 52w high'].v, '-10.0%');
  assert.equal(by['vs 50-day'].v, '+12.5%');
  assert.equal(by['vs 200-day'].tone, 'warn');   // 50% above the 200-day = stretched
  assert.equal(by['RS rank'].v, '85');
  assert.equal(by['Stage'].v, '2 · uptrend');
  assert.equal(by['Mkt cap'].v, '$2.5B');
  assert.equal(keyStats({ t: 'X', n: 'X', px: 10, mc: 1200 } as any, 'IN', null, now).find((x) => x.k === 'Mkt cap')!.v, '₹1,200 Cr');
});

test('zzz1322 every screen needs the price above the 200-day EMA', () => {
  const under = row({ perf6M: 45, ema200: 55, chg: 6, ipoD: day - 100, perf1M: 30 });   // px 50 < EMA 200 55
  assert.equal(runCc([under], scr('rs-stage2'), ctx()).length, 0);
  assert.equal(runCc([under], scr('daily-gainers'), ctx()).length, 0);
  assert.equal(runCc([under], scr('ipo-leaders'), ctx()).length, 0);   // zzz1507 — no longer an exception once the line exists
  assert.equal(runCc([{ ...under, ema200: null, sma200: null }], scr('ipo-leaders'), ctx()).length, 1);   // too young for a line
  assert.equal(runCc([row({ perf6M: 45, ema200: null })], scr('rs-stage2'), ctx()).length, 1);   // SMA 200 used when no EMA
});

test('zzz1323 liquidity filter on every screen (default on)', () => {
  const thin = row({ perf6M: 45, avgVol10: 50_000 });
  assert.equal(runCc([thin], scr('rs-stage2'), ctx()).length, 0);
  assert.equal(runCc([thin], scr('rs-stage2'), ctx({ liquidOnly: false })).length, 1);
  assert.equal(runCc([row({ perf6M: 45, 'adv$': 8 })], scr('rs-stage2'), ctx({ market: 'IN' })).length, 1);
  assert.equal(runCc([row({ perf6M: 45, 'adv$': 2 })], scr('rs-stage2'), ctx({ market: 'IN' })).length, 0);
  assert.equal(cleanLayout(null).liquidOnly, true);
});

test('zzz1325 fundamentals row is always complete: gross profit growth shown, blanks say why', () => {
  const s = keyStats({ t: 'X', n: 'X', px: 10, gpQYoY: 31, opmTTM: 23, opmFY: 20 } as any, 'US', null, now);
  const by = Object.fromEntries(s.map((x) => [x.k, x]));
  assert.equal(by['Gross profit Q YoY'].v, '+31%');
  assert.equal(by['Gross profit FY YoY'].v, '—');
  assert.match(by['Gross profit FY YoY'].tip!, /not in our data/);
  assert.equal(by['OPM'].v, '23% (+3.0 pt)');
  for (const k of ['Sales Q YoY', 'EPS TTM YoY', 'Gross margin', 'FCF margin', 'ROE', 'P/S', 'Rule of 40']) assert.ok(by[k], k);
});

// zzz1326 — buy score
import { buyScore } from '@/lib/command-center/buy-score';
test('buy score: clean Stage 2 base near the 50-day beats an extended name; caps bind', () => {
  const good: any = { t: 'GOOD', px: 100, sma50: 95, sma200: 80, ema200: 82, twSt: 2, twH: 2, twWk: 8, ttOk: 1, rslD: 0, rslG: 0, hi52: 102, sata: 9, adrP: 3, x10A: 0.5, accR: 5, accG: 'A', x50A: 1.2, wt3: 3,
    pat: [{ id: 'vcp', b: 'U', s: 'f', c: 80, p: 102, d: -2 }] };
  const ext: any = { ...good, t: 'EXT', x50A: 8.5, x10A: 4 };
  const g = buyScore(good, 92), e = buyScore(ext, 92);
  assert.ok(g.score >= 75, `good ${g.score}`); assert.equal(g.grade, 'A');
  assert.ok(e.score <= 50 && e.cap, `ext ${e.score}`);
  const s4 = buyScore({ ...good, twSt: 4 }, 92); assert.ok(s4.score <= 25);
  const under = buyScore({ ...good, px: 70 }, 92); assert.ok(under.score <= 40);
});
test('trade plan: pivot entry, ADR stop between 3 and 8%, 1% risk size, results warning', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const r: any = { t: 'X', px: 100, sma50: 95, sma200: 80, adrP: 4, earnD: Math.round(now.getTime() / 86_400_000) - 85,
    pat: [{ id: 'flat_base', b: 'U', s: 'f', c: 80, p: 104, d: -4 }] };
  const p = buyScore(r, 80, now).plan!;
  assert.equal(p.entry, 104); assert.equal(p.riskPct, 6); assert.ok(Math.abs(p.stop - 104 * 0.94) < 1e-9);
  assert.equal(p.sizePct, 16.7); assert.ok(p.earningsInDays === 6 || p.earningsInDays === 7); assert.equal(p.earningsWarn, true);
});
test('zzz1327: watchlist hidden by default, kept when ticked; screen 03 needs weekly Stage 2', () => {
  assert.equal(cleanLayout(null).showList, false);
  assert.equal(cleanLayout({ v: 2, showList: true }).showList, false);
  assert.equal(cleanLayout({ v: 3, showList: true }).showList, true);
  const s03 = CC_SCREENS.find((s) => s.id === 'rs-stage2')!;
  const r: any = { t: 'X', px: 100, hi52: 105, sma50: 90, sma200: 70, perf6M: 60 };
  assert.equal(s03.test(r, {} as any), false);
  for (const twSt of [null, undefined, NaN, 0, 4, '2']) assert.equal(s03.test({ ...r, twSt }, {} as any), false);
  assert.equal(s03.test({ ...r, twSt: 1 }, {} as any), false);
  assert.equal(s03.test({ ...r, twSt: 3 }, {} as any), false);
  assert.equal(s03.test({ ...r, twSt: 2 }, {} as any), true);
});

import { checkEntry } from '../command-center/buy-score';
test('shared calendar excludes holidays and respects early closes',()=>{
 assert.equal(sessionDone('US',new Date('2026-11-26T17:00:00Z')),1);
 assert.ok(Math.abs(sessionDone('US',new Date('2026-11-27T17:00:00Z'))-150/210)<1e-9);
 assert.equal(sessionDone('US',new Date('2026-11-27T18:00:00Z')),1);
});
test('entry readiness uses actual pivot and price without assuming a breakout',()=>{
 const r=row({px:100,atrP:2,scanPx:100});
 assert.equal(checkEntry(r,102,true).status,'WAIT_PIVOT');
 assert.equal(checkEntry({...r,px:103},102,true).status,'UNCONFIRMED');
 assert.equal(checkEntry({...r,px:103},102,false).status,'PIVOT_ZONE');
 assert.equal(checkEntry({...r,px:108},102,false).status,'EXTENDED');
 assert.equal(checkEntry(r,102,false).status,'BELOW_PIVOT');
 assert.equal(checkEntry(r,null,false).status,'WATCH');
});
