import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAll, screenEPS, screenSD, screenTI, screenHB, screenBB, screenEM, requiredCagr, outOfUniverse, convergence, type AsInput } from '../ai-screeners/core';

// a clean small-cap compounder in the middle of a business change
const good: AsInput = {
  m: 'IN', t: 'GOODCO', n: 'Good Co', ind: 'Defence electronics', rs: 88, held: false, rejected: false,
  r: { t: 'GOODCO', px: 500, avgVol30: 200_000, mc: 3_000, revQYoY: 38, revTTMYoY: 32, revAYoY: 22, epsQYoY: 55, epsTTMYoY: 45, opmTTM: 22, opmFY: 18,
    gmFY: 45, fcfmT: 9, nmTTM: 12, roceTTM: 28, roceP: 24, roceFY: 24, roeTTM: 22, de: 0.1, deFY: 0.3, pe: 30, prom: 62, ebitdaTTMYoY: 50,
    twSt: 2, twH: 2, twWk: 10, tt: 6, ema10: 495, ema21: 480, ema50: 450, x10A: 0.8, x50A: 2.5, accR: 5, udv: 1.6, hi52: 510, perf3M: 18, perf1Y: 60, perf5Y: 120,
    nhD: 3, vboX: 2.6, vboD: 3, rslD: 1, mrs: 1.2, bb: 0 },
  evidence: [
    { family: 'EARNINGS', tool: 'Earnings Ops', line: 'STRONG Q2 FY27 result — sales +38%, profit +55%', date: '2026-11-10' },
    { family: 'GUIDANCE', tool: 'Guidance Upgrades', line: 'FY27 revenue guidance raised to 30% growth', date: '2026-11-11' },
    { family: 'EVENT', tool: 'Transformational Gainers', line: 'New plant commissioned; first commercial order worth 120 Cr from the customer; capex approved', date: '2026-11-02' },
    { family: 'THEME', tool: 'Theme Rotation', line: 'Defence electronics — leading', date: null },
  ],
};

test('universe rule: large, tiny and thin names are out', () => {
  assert.equal(outOfUniverse('IN', { mc: 50_000 }), 'large company');
  assert.equal(outOfUniverse('IN', { mc: 100 }), 'too small');
  assert.equal(outOfUniverse('IN', { mc: 1000, px: 10, avgVol30: 1000 }), 'thinly traded');
  assert.equal(outOfUniverse('IN', good.r), null);
});

test('required EPS CAGR matches the 5-bagger note (5× in 4 years at an unchanged P/E ≈ 49.5%)', () => {
  assert.ok(Math.abs(requiredCagr(5, 20, 20) - 0.4953) < 0.001);
  assert.ok(Math.abs(requiredCagr(2, 20, 20, 3) - 0.2599) < 0.001);
});

test('a clean compounder passes several screens and converges', () => {
  const row = runAll(good)!;
  assert.ok(row);
  assert.equal(screenTI(good).pass, true, screenTI(good).headline);
  assert.ok(screenTI(good).stage! >= 3);
  assert.equal(row.res.EM.pass, true, row.res.EM.headline);
  assert.equal(screenBB(good).pass, true, screenBB(good).headline);
  assert.ok(row.passes.length >= 2);
  assert.equal(convergence([row]).length, 1);
  assert.ok(!row.passes.includes('SD'), 'the book check is never a buy screen');
});

test('a missing figure is "not known", never a pass', () => {
  const thin: AsInput = { ...good, evidence: [], r: { t: 'X', mc: 2000, px: 100, avgVol30: 100_000 } };
  const ti = screenTI(thin);
  assert.equal(ti.pass, false);
  assert.ok(ti.checks.some((c) => c.state === 'na'));
  assert.equal(screenEPS(thin).verdict, 'NA');
  assert.equal(screenHB(thin).verdict, 'WATCH');   // too few criteria known → never Build
});

test('EPS: a low-confidence 10× never outranks a supported 5× (note rule)', () => {
  const hot: AsInput = { ...good, evidence: [], r: { ...good.r, fcfmT: -5, roceP: 30, roceTTM: 25, revTTMYoY: 45, revAYoY: 45, revQYoY: 45, pe: 12 } };
  const e = screenEPS(hot);
  assert.equal(e.confidence, 'Low');
  assert.notEqual(e.verdict, 'BUILD');
});

test('Hold / Sell: ROCE down + growth gone = SELL; ROCE down while growing = HOLD (capex phase)', () => {
  const broken = screenSD({ ...good, r: { ...good.r, revAYoY: 4, revTTMYoY: 3, revQYoY: 2, roceTTM: 12, roceFY: 20 } });
  assert.equal(broken.verdict, 'AVOID'); assert.match(broken.headline, /^SELL/);
  const capex = screenSD({ ...good, r: { ...good.r, roceTTM: 18, roceFY: 26 } });
  assert.equal(capex.verdict, 'BUILD'); assert.match(capex.headline, /^HOLD/);
});

test('lenders are not scored on margin / FCF screens', () => {
  const bank = runAll({ ...good, ind: 'Non Banking Financial Company (NBFC)' })!;
  assert.equal(bank.res.TI.verdict, 'NA'); assert.equal(bank.res.HB.verdict, 'NA');
});

test('EPS path: bogus P/E or unknown margin is not modelled; re-rating capped at 3×', () => {
  assert.equal(screenEPS({ ...good, r: { ...good.r, pe: 0.5 } }).verdict, 'NA');
  assert.equal(screenEPS({ ...good, r: { ...good.r, nmTTM: null } }).verdict, 'NA');
  const e = screenEPS({ ...good, r: { ...good.r, pe: 5 } });
  assert.ok((e.multiple ?? 0) <= 4.5 * 3);
});

test('review fixes: chased names never pass momentum; stage 8+ is past the sweet spot; SD needs data; "margin expansion" is not capacity', () => {
  const chased = screenEM({ ...good, r: { ...good.r, x50A: 10 } });
  assert.equal(chased.pass, false);
  assert.equal(screenSD({ ...good, r: { t: 'X' } }).verdict, 'NA');
  const words = screenTI({ ...good, evidence: [{ family: 'RADAR', tool: 'Radar', line: 'margin expansion and double-digit growth in order to scale', date: null }] });
  assert.notEqual(words.stage, 10); assert.notEqual(words.stage, 5);
  const bbForming = screenBB({ ...good, r: { ...good.r, nhD: null, athD: null, dc55D: null, ctrBo: null, vboX: null, vboD: null, ctrS: 80 } });
  assert.equal(bbForming.pass, false);
});

test('EPS: no P/E rise without ROCE ≥ 18% and FCF > 0; cyclical growth capped at 15%', () => {
  const noQ = screenEPS({ ...good, r: { ...good.r, pe: 8, fcfmT: -2 } });
  assert.ok(noQ.checks.find((c) => c.id === 'exit')!.why.includes('at 8×'));
  const steel = screenEPS({ ...good, ind: 'Iron & Steel', r: { ...good.r, pe: 6, revQYoY: 60, revTTMYoY: 60, revAYoY: 60 } });
  assert.ok((steel.multiple ?? 99) <= Math.pow(1.15, 4) + 0.01);
});
test('zzz1442 — the hold / sell check never gives a loss-making company full marks, and says when the price trend disagrees', () => {
  const lossy = screenSD({ ...good, r: { ...good.r, roceTTM: -10, roceFY: 46, roceP: 46, revAYoY: 80, revTTMYoY: 76 } });
  assert.equal(lossy.verdict, 'AVOID'); assert.match(lossy.headline, /fell below zero/);
  const early = screenSD({ ...good, r: { ...good.r, roceTTM: -10, roceFY: -20, roceP: -20 } });
  assert.equal(early.verdict, 'BUILD'); assert.ok(early.score < 100); assert.match(early.headline, /still loses money/);
  assert.match(screenSD({ ...good, r: { ...good.r, twSt: 4 } }).headline, /trend is DOWN/);
  const thin = screenSD({ ...good, r: { t: 'X', revAYoY: 20, revTTMYoY: 20, roceTTM: -5, epsQYoY: 1, revQYoY: 20 } });
  assert.ok(thin.score < 80, 'unknown checks are not counted as passed'); assert.match(thin.headline, /checks known/);
});
test('zzz1442 — a compounder needs a full year with an operating profit', () => {
  const r = screenHB({ ...good, r: { ...good.r, opmFY: -10 } });
  assert.equal(r.pass, false); assert.notEqual(r.verdict, 'BUILD');
});
