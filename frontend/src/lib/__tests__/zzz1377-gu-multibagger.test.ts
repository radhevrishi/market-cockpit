// zzz1377 — Guidance Upgrades multibagger score (owner's inflection ladder + Story → Evidence + 15 patterns + validation).
import test from 'node:test';
import assert from 'node:assert/strict';
import { multibaggerScore, stageFromFigures, evidenceItems, figurePatterns, mbBandOf, MB_WEIGHTS, type MbInput } from '../gu-multibagger';
import { emptyFacts, type SkyFacts } from '../gu-skygold-facts';

const facts = (o: Partial<SkyFacts> = {}): SkyFacts => ({ ...emptyFacts('IN', 'ABC', 'test'),
  salesYoyQ: 38, salesCagr3y: 18, salesGrowthFy: 25, opGrowthFy: 40, opmNow: 18, opmYearAgo: 14, roce: 24, cfoToPat: 1.0, fcf: 40,
  lossMaking: false, debtToEquity: 0.2, debtGrowthX: 0.7, pe: 30, mcap: 4_000, ...o });
const base = (o: Partial<MbInput> = {}): MbInput => ({
  row: { market: 'IN', growthPct: 35, growthPeriod: 'FY27', raised: '2026-11-10', raisePct: 20, size: 'SMALL_MID' },
  facts: facts(), decision: { delivery: 'AHEAD', track: { label: 'RELIABLE' }, peg: 0.9 }, sky: { flags: [], checks: [{ id: 'cover', status: 'pass' }] },
  fvUpsidePct: 30, rewarded: false,
  radar: { stage: 6, evidenceTotal: 8, patterns: ['capacity', 'customer', 'margin', 'export'] }, ...o });

test('weights sum to 100 and bands', () => {
  assert.equal(Object.values(MB_WEIGHTS).reduce((a, b) => a + b, 0), 100);
  assert.equal(mbBandOf(75), 'HIGH'); assert.equal(mbBandOf(60), 'GOOD'); assert.equal(mbBandOf(45), 'WATCH'); assert.equal(mbBandOf(44), 'LOW');
});

test('a clean small company in the sweet spot with proof scores high, parts never exceed their max', () => {
  const m = multibaggerScore(base());
  assert.ok(m.score! >= 75, `score ${m.score}`);
  assert.equal(m.band, 'HIGH');
  assert.ok(m.stage.sweet && m.stage.source === 'radar');
  for (const p of m.parts) assert.ok(p.points >= 0 && p.points <= p.max, `${p.id} ${p.points}/${p.max}`);
  assert.equal(m.evidence.items.length, 11);
  assert.equal(m.action, 'Build / add (high conviction)');
});

test('related patterns count once (capacity + utilisation, margin + mix); perception never counts', () => {
  const m = multibaggerScore(base({ radar: { stage: 5, evidenceTotal: 5, patterns: ['capacity', 'utilisation', 'margin', 'mix', 'perception'] }, facts: facts({ opmNow: 14, opmYearAgo: 14, opGrowthFy: 25, debtGrowthX: null }) }));
  assert.equal(m.patterns.count, 2, m.patterns.names.join(','));
});

test('a large company is capped at 55', () => {
  const m = multibaggerScore(base({ facts: facts({ mcap: 80_000 }) }));
  assert.ok(m.score! <= 55); assert.ok(m.caps.some((c) => c.startsWith('large company') && !c.includes('not binding')));
});

test('guidance cut caps at 50; unreliable track record at 60; rewarded at 70', () => {
  assert.ok(multibaggerScore(base({ row: { ...base().row, cutDate: '2026-12-01' } })).score! <= 50);
  assert.ok(multibaggerScore(base({ decision: { delivery: 'AHEAD', track: { label: 'UNRELIABLE' } } })).score! <= 60);
  assert.ok(multibaggerScore(base({ rewarded: true })).score! <= 70);
});

test('a stretched price caps at 65 (valuation FAIL)', () => {
  const m = multibaggerScore(base({ facts: facts({ pe: 150 }), decision: { delivery: 'AHEAD', track: { label: 'RELIABLE' }, peg: 4 }, fvUpsidePct: -40 }));
  assert.equal(m.validation.find((v) => v.key === 'valuation')!.result, 'FAIL');
  assert.ok(m.score! <= 65);
});

test('loss-making without free cash flow caps at 55', () => {
  assert.ok(multibaggerScore(base({ facts: facts({ lossMaking: true, fcf: -10 }) })).score! <= 55);
});

test('no figures and no concall read = not enough data (score null), never a high score from unknowns', () => {
  const m = multibaggerScore({ row: { market: 'US', growthPct: null }, facts: null });
  assert.equal(m.score, null); assert.equal(m.label, 'Not enough data');
  assert.ok(m.evidence.items.filter((x) => x.state === 'yes').length <= 1);
});

test('red flags cost 4 each, at most 12', () => {
  const a = multibaggerScore(base({ rewarded: false })).score!;
  const flags = ['dilution', 'promoter', 'otherIncome', 'receivables', 'deferral'].map((id) => ({ id, label: id }));
  const b = multibaggerScore(base({ sky: { flags, checks: [{ id: 'cover', status: 'pass' }] } })).score!;
  assert.equal(a - b, 12);
});

test('stage from figures: only 6 / 7 / 8, nothing on slow sales', () => {
  assert.equal(stageFromFigures(facts({ salesYoyQ: 38, salesCagr3y: 18, opmNow: 18, opmYearAgo: 14 })).n, 8);
  assert.equal(stageFromFigures(facts({ salesYoyQ: 38, salesCagr3y: 18, opmNow: 14, opmYearAgo: 14 })).n, 7);
  assert.equal(stageFromFigures(facts({ salesYoyQ: 12, salesCagr3y: 18 })).n, 6);
  assert.equal(stageFromFigures(facts({ salesYoyQ: 4 })).n, null);
  assert.equal(stageFromFigures(null).n, null);
});

test('without a concall read, the stage items are unknown (not no) and figures still prove ramp / margin / cash', () => {
  const it = evidenceItems(base({ radar: null }));
  assert.equal(it.find((x) => x.label.startsWith('Capex approved'))!.state, 'unknown');
  assert.equal(it.find((x) => x.label.startsWith('Commercial production'))!.state, 'yes');
  assert.equal(it.find((x) => x.label.startsWith('Margin improvement'))!.state, 'yes');
  assert.equal(it.find((x) => x.label.startsWith('Free cash flow'))!.state, 'yes');
});

test('figure patterns: margin, utilisation, debt', () => {
  assert.deepEqual(figurePatterns(facts()).sort(), ['debt', 'margin', 'utilisation']);
  assert.deepEqual(figurePatterns(null), []);
});

test('stage 9–10 (proven, usually priced) scores less than the sweet spot', () => {
  const sweet = multibaggerScore(base()).parts.find((p) => p.id === 'stage')!.points;
  const late = multibaggerScore(base({ radar: { stage: 10, evidenceTotal: 8, patterns: ['capacity', 'customer', 'margin'] } })).parts.find((p) => p.id === 'stage')!.points;
  assert.ok(late < sweet);
});

test('a cap the score is already under is listed as not binding', () => {
  const m = multibaggerScore(base({ rewarded: true, row: { ...base().row, cutDate: '2026-12-01' } }));
  assert.ok(m.caps.some((c) => c.startsWith('already rewarded') && c.endsWith('not binding')));
});
