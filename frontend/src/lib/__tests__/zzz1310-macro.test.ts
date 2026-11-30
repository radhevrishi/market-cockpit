// zzz1310f — RADHEV MACRO port: cycle classifier on fixture inputs, curve-move classifier, tilt, sizing, parsers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyCycle, clockAngle, expansionStats, type MacroInputs } from '../macro/classify';
import { classifyCurve, curveMove } from '../macro/curve';
import { riskTilt, dualLabel, type MarketInputs } from '../macro/tilt';
import { sizeFor, THEMES, themeStatus, typeAChecks, typeBChecks, avoidZone, GOLDEN_RULES } from '../macro/playbook';
import { parseFredCsv, parseFredJson, change, monthsAgo, zScore, yoy, toWeekly } from '../macro/series';
import { buildPayload } from '../macro/build';
import { HUBS, hubFor } from '../nav-hubs';

const base = (o: Partial<MacroInputs>): MacroInputs => ({
  s2s10: null, s3m10: null, s2s10_6m: null, min2s10_12m: null, min2s10_24m: null, min3m10_12m: null, min3m10_24m: null,
  d2y_3m: null, d10y_3m: null, dReal10_3m: null, dBE10_3m: null, d2y_1m: null, d10y_1m: null, dReal10_1m: null, dBE10_1m: null,
  nfci: null, nfci_3m: null, hy: null, hy_3m: null, hyMax12m: null, cfnai3: null, cfnai3Min12m: null, permitYoY: null, phci6m: null, neworderYoY: null,
  unrate: null, unrate_6m: null, unrateMin36m: null, claims4w: null, claimsChgPct: null, sahm: null,
  gdp: null, gdpPrev: null, corePce: null, corePce3m: null, fedFunds: null, usrec: 0, expansionMonths: 60, avgExpansionMonths: 64, ...o,
});

const MID = base({ s2s10: 0.56, s3m10: 0.7, s2s10_6m: 0.4, min2s10_12m: 0.3, min2s10_24m: 0.2, min3m10_12m: 0.4, min3m10_24m: 0.3, nfci: -0.52, nfci_3m: 0, hy: 3.2, hy_3m: 0.05, hyMax12m: 3.6,
  cfnai3: 0.1, cfnai3Min12m: -0.2, permitYoY: 2, phci6m: 1.5, neworderYoY: 3, unrate: 4.1, unrate_6m: 0.05, unrateMin36m: 3.9, claims4w: 215_000, claimsChgPct: 2, sahm: 0.1,
  gdp: 2.6, gdpPrev: 2.2, corePce: 2.2, corePce3m: 2.1, fedFunds: 3.6 });

test('expansion: positive curve, loose conditions, steady jobs → Mid cycle, Goldilocks wording only near target', () => {
  const r = classifyCycle(MID);
  assert.equal(r.phase, 'mid');
  assert.ok(r.confidence >= 55, `confidence ${r.confidence}`);
  assert.deepEqual(r.missing, []);
  assert.ok(r.bullets.some((b) => /near the Fed's 2% target/.test(b.text)));
});

test('v4.7 case: +56bp curve, NFCI −0.52, unemployment drifting up, Sahm 0.27, GDP 1.4%, core PCE 3.1% → Mid (softening leans, does not flip)', () => {
  const r = classifyCycle({ ...MID, unrate: 4.4, unrate_6m: 0.2, unrateMin36m: 3.9, claims4w: 213_000, claimsChgPct: 4, sahm: 0.27, gdp: 1.4, corePce: 3.1, corePce3m: 2.9 });
  assert.equal(r.phase, 'mid');
  assert.ok(r.flags.labourSoft);
  assert.ok(!r.bullets.some((b) => /near the Fed's 2% target/.test(b.text)), 'no Goldilocks above target');
  assert.ok(r.scores.late > 0);
});

test('late cycle: inverted curve, tightening conditions, rising claims, sticky inflation → Late', () => {
  const r = classifyCycle(base({ s2s10: -0.4, s3m10: -0.9, s2s10_6m: -0.2, min2s10_12m: -0.5, min2s10_24m: -0.5, min3m10_12m: -1, min3m10_24m: -1, nfci: 0.1, nfci_3m: 0.2, hy: 4.2, hy_3m: 0.6, hyMax12m: 4.3,
    cfnai3: -0.4, cfnai3Min12m: -0.4, permitYoY: -18, phci6m: 0.6, unrate: 4.0, unrate_6m: 0.2, unrateMin36m: 3.5, claims4w: 245_000, claimsChgPct: 12, sahm: 0.33, gdp: 0.8, gdpPrev: 1.5, corePce: 3.3, corePce3m: 3.4, fedFunds: 5.3, expansionMonths: 110 }));
  assert.equal(r.phase, 'late');
  assert.ok(r.flags.inverted);
});

test('contraction: Sahm triggered after an inversion, credit blowing out, GDP negative → Contraction with hard override', () => {
  const r = classifyCycle(base({ s2s10: 0.3, s3m10: 0.1, min2s10_12m: -0.6, min3m10_12m: -1.2, min2s10_24m: -0.6, min3m10_24m: -1.2, d2y_3m: -0.9, d10y_3m: -0.3, nfci: 0.6, nfci_3m: 0.4, hy: 7.5, hy_3m: 2.5, hyMax12m: 7.5,
    cfnai3: -0.9, cfnai3Min12m: -0.9, permitYoY: -25, phci6m: -0.8, unrate: 5.2, unrate_6m: 0.8, unrateMin36m: 3.6, claims4w: 330_000, claimsChgPct: 35, sahm: 0.6, gdp: -1.2, gdpPrev: -0.4, corePce: 2.6, corePce3m: 2.0, fedFunds: 4.5, expansionMonths: 120 }));
  assert.equal(r.phase, 'contraction');
  assert.ok(r.flags.resteep, 're-steepening after inversion flagged');
  assert.equal(r.scores.early, 0, 're-steepening strips early points');
  assert.ok(r.bullets.some((b) => /hard override/.test(b.text)));
});

test('recovery: young expansion, high but falling unemployment, spreads off their peak, steep curve → Early', () => {
  const r = classifyCycle(base({ s2s10: 1.6, s3m10: 2.2, s2s10_6m: 0.9, min2s10_12m: 0.6, min2s10_24m: -0.2, min3m10_12m: 0.8, min3m10_24m: -0.3, nfci: 0.1, nfci_3m: -0.4, hy: 5.2, hy_3m: -1.5, hyMax12m: 8.5,
    cfnai3: 0.8, cfnai3Min12m: -2.5, permitYoY: 20, phci6m: 2.5, unrate: 7.5, unrate_6m: -0.8, unrateMin36m: 3.6, claims4w: 420_000, claimsChgPct: -25, sahm: 1.2, gdp: 5.5, gdpPrev: -8, corePce: 1.4, corePce3m: 1.6, fedFunds: 0.1, expansionMonths: 8 }));
  assert.equal(r.phase, 'early');
});

test('early needs something to recover from; one noisy block cannot call a recession; too few inputs = not known', () => {
  const steepOld = classifyCycle({ ...MID, s2s10: 1.8, s2s10_6m: 1.7, expansionMonths: 90 });
  assert.notEqual(steepOld.phase, 'early');
  const creditOnly = classifyCycle({ ...MID, hy: 7.2, hy_3m: 1.4 });
  assert.notEqual(creditOnly.phase, 'contraction');
  const empty = classifyCycle(base({ s2s10: 0.5, nfci: -0.3 }));
  assert.equal(empty.phase, null);
  assert.ok(empty.missing.length > 8);
});

test('cycle clock points at the dominant phase', () => {
  assert.equal(clockAngle({ early: 0, mid: 1, late: 0, contraction: 0 }), 135);
  const a = clockAngle({ early: 0, mid: 1, late: 1, contraction: 0 })!;
  assert.ok(Math.abs(a - 180) < 0.5);
  assert.equal(clockAngle({ early: 0, mid: 0, late: 0, contraction: 0 }), null);
});

test('expansion age and the average expansion come from the NBER flag', () => {
  const d: string[] = [], v: number[] = [];
  const push = (n: number, val: number) => { for (let i = 0; i < n; i++) { d.push(`2000-${String(d.length).padStart(2, '0')}-01`); v.push(val); } };
  push(2, 0); push(3, 1); push(40, 0); push(2, 1); push(60, 0); push(4, 1); push(10, 0);
  const s = expansionStats(d, v, 1900);
  assert.equal(s.months, 10); assert.equal(s.avg, 50); assert.equal(s.count, 2); assert.equal(s.inRecession, false);
});

test('curve moves: bull / bear steepener and flattener, twists, little change', () => {
  assert.equal(curveMove(-0.4, -0.1), 'bull_steepener');
  assert.equal(curveMove(0.1, 0.4), 'bear_steepener');
  assert.equal(curveMove(0.4, 0.1), 'bear_flattener');
  assert.equal(curveMove(-0.1, -0.4), 'bull_flattener');
  assert.equal(curveMove(-0.2, 0.2), 'twist_steepener');
  assert.equal(curveMove(0.2, -0.2), 'twist_flattener');
  assert.equal(curveMove(0.03, 0.05), 'little_change');
  assert.equal(curveMove(null, 0.1), null);
});

test('steepening read: good bull steepener only with healthy jobs and no recent inversion; bear steepener split by driver', () => {
  assert.equal(classifyCurve({ d2: -0.5, d10: -0.1 }).verdict, 'good');
  const warn = classifyCurve({ d2: -0.5, d10: -0.1, invertedRecently: true });
  assert.equal(warn.verdict, 'bad'); assert.match(warn.text, /warning/);
  const real = classifyCurve({ d2: 0.05, d10: 0.4, dReal: 0.35, dBE: 0.05 });
  assert.equal(real.verdict, 'bad'); assert.equal(real.driver, 'real yields');
  const refl = classifyCurve({ d2: 0.05, d10: 0.4, dReal: 0.05, dBE: 0.35 });
  assert.equal(refl.verdict, 'mixed'); assert.equal(refl.driver, 'inflation expectations');
  assert.equal(classifyCurve({ d2: null, d10: null }).verdict, 'unknown');
});

const MK = (o: Partial<MarketInputs>): MarketInputs => ({ breadth200: null, breadth50: null, iwmVsSpy3m: null, defVsSpy3m: null, vix: null, vix3m: null, vix9d: null, vix6m: null, vvix: null, skew: null, hy_3m: null, copperGold3m: null, copper3m: null, oil3m: null, dxy3m: null, dxyAbove200: null, equityRegime: null, equityRegimeLabel: null, ...o });

test('risk tilt: calm vs stressed markets, missing factors are named not counted; dual label', () => {
  const c = classifyCycle(MID);
  const calm = riskTilt(MK({ breadth200: 70, iwmVsSpy3m: 6, defVsSpy3m: -5, vix: 13, vix3m: 16, hy_3m: -0.4, copperGold3m: 10, equityRegime: 'STRONG_UPTREND' }), c);
  assert.equal(calm.tilt, 'SUPPORTIVE');
  const stress = riskTilt(MK({ breadth200: 35, iwmVsSpy3m: -8, defVsSpy3m: 6, vix: 32, vix3m: 28, hy_3m: 0.9, equityRegime: 'MARKET_CORRECTION' }), c);
  assert.equal(stress.tilt, 'DEFENSIVE');
  const blind = riskTilt(MK({}), c);
  assert.equal(blind.used, 0); assert.equal(blind.tilt, 'NEUTRAL');
  assert.ok(blind.factors.every((f) => f.pts == null && f.value === 'not known'));
  assert.equal(dualLabel({ phase: 'mid', transition: null }, 'CAUTIOUS'), 'Mid-cycle expansion with elevated late-cycle risk');
});

test('sizing: old table bands, shrunk by the tilt, conviction picks the point', () => {
  assert.deepEqual(sizeFor('aligned', 70, 'NEUTRAL', 10).band, [8, 12]);
  assert.equal(sizeFor('aligned', 70, 'NEUTRAL', 10).pct, 12);
  assert.equal(sizeFor('aligned', 70, 'NEUTRAL', 1).pct, 8);
  assert.deepEqual(sizeFor('aligned', 70, 'DEFENSIVE', 10).band, [4, 6]);
  assert.deepEqual(sizeFor('partial', 30, 'NEUTRAL', 5).band, [1, 3]);
  assert.equal(sizeFor('misaligned', 90, 'SUPPORTIVE', 10).pct, 0);
});

test('triggers: Type A needs all four; unknown is never "met"; Type B leaves company checks to the owner; 25 themes, 15 rules', () => {
  const ti = { dReal10_1m: -0.1, dReal10_3m: -0.2, dxy3m: -2, dxyAbove200: false, hy: 3.2, hy_3m: 0.1, breadth200: 60, breadth200Chg: 3, copperAbove200: true, copper3m: 4, neworderYoY: 2, copperVol1m: 18 };
  assert.equal(typeAChecks(ti).filter((c) => c.state === 'met').length, 4);
  assert.equal(typeAChecks({ ...ti, breadth200: null }).find((c) => c.key === 'breadth')!.state, 'not known');
  assert.equal(typeBChecks(ti).filter((c) => c.state === 'your check').length, 3);
  assert.equal(THEMES.length, 25);
  assert.equal(new Set(THEMES.map((t) => t.id)).size, 25);
  assert.equal(GOLDEN_RULES.length, 15);
  const crypto = THEMES.find((t) => t.id === 'crypto')!;
  const av = avoidZone(ti, classifyCurve({ d2: -0.2, d10: -0.1 }));
  assert.equal(themeStatus(crypto, 'mid', typeAChecks(ti), typeBChecks(ti), av, 'NEUTRAL').status, 'GO');
  assert.equal(themeStatus(crypto, 'contraction', typeAChecks(ti), typeBChecks(ti), av, 'NEUTRAL').status, 'AVOID');
});

test('FRED parsers skip "." and blanks; series helpers', () => {
  const s = parseFredCsv('X', 'observation_date,X\n2025-01-01,1.0\n2025-02-01,.\n2025-03-01,\n2025-04-01,2.0\n2026-04-01,3.0\n')!;
  assert.deepEqual(s.v, [1, 2, 3]);
  assert.equal(parseFredCsv('X', '<html>'), null);
  assert.deepEqual(parseFredJson('X', { observations: [{ date: '2025-01-01', value: '.' }, { date: '2025-01-02', value: '4.1' }] })!.v, [4.1]);
  assert.equal(monthsAgo(s, 12), 2); assert.equal(change(s, 12), 1); assert.equal(yoy(s), 50);
  assert.equal(zScore(s), null, 'too few points for a z-score');
  const daily = { id: 'D', d: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-09', '2026-11-10'], v: [1, 2, 3, 4, 5] };
  assert.deepEqual(toWeekly(daily).v, [3, 5]);
});

test('payload with no data says "not known" everywhere and lists the missing series', () => {
  const p = buildPayload({}, {}, { equity: null, breadth200: null, breadth50: null, breadth200MonthAgo: null }, null, { fredAt: null, marketAt: null, now: Date.parse('2026-11-30') });
  assert.equal(p.cycle.phase, null);
  assert.ok(p.tiles.every((t) => t.value == null && t.display === 'not known'));
  assert.ok(p.missingSeries.some((m) => m.startsWith('FRED T10Y2Y')));
  assert.ok(p.themes.every((t) => t.examples.every((e) => e.size === 'not known')));
});

test('page is in the Markets & News hub and on the home favourites; page file only default-exports', () => {
  assert.equal(hubFor('/macro')?.hub.id, 'markets');
  assert.ok(HUBS.find((h) => h.id === 'markets')!.tabs.some((t) => t.href === '/macro'));
  const root = join(__dirname, '..', '..');
  const home = readFileSync(join(root, 'app/(dashboard)/page.tsx'), 'utf8');
  assert.match(home.slice(home.indexOf('const FAVS'), home.indexOf('const FAV_ORDER_KEY')), /href: '\/macro'/);
  const page = readFileSync(join(root, 'app/(dashboard)/macro/page.tsx'), 'utf8');
  assert.ok(!/export (const|function|interface|type) /.test(page.replace(/export const metadata/, '')));
});
