// zzz1375 — Home "Long-runway special situations" + "Best transformational gainers", and the Transformation Radar framework
// read (10-stage ladder, Story → Evidence total + action band, changes at once, validation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stageRead, evidenceRead, evidenceBandOf, simultaneousOf, validationOf, frameworkOf, PATTERN_META, EVIDENCE_BANDS, LADDER } from '../transformation-framework';
import { TRANSFORM_PATTERNS } from '../transformation-analyzer';
import { isLongRunway, pickLongRunway, runwayMix } from '../home-long-runway';
import { pickTgBest, inDefaultBoard, summarizeTracked, tgTrackingDay } from '../transformational/board-filters';
import { AI_READ_VERSION, chanceOf } from '../transformational/core';
import { buildRadar, buildRadarAsync } from '../multibagger-radar';

const root = join(__dirname, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

test('the 15 patterns match the analyzer keys one to one, in the owner order', () => {
  assert.equal(PATTERN_META.length, 15);
  assert.deepEqual(PATTERN_META.map((p) => p.n), Array.from({ length: 15 }, (_, i) => i + 1));
  assert.deepEqual(new Set(PATTERN_META.map((p) => p.key)), new Set(TRANSFORM_PATTERNS.map((p) => p.key)));
  assert.equal(LADDER.length, 11);
});

test('ladder: sweet spot 3–7, phases and risk from the at-a-glance table', () => {
  assert.equal(stageRead(2).sweet, false);
  assert.equal(stageRead(3).sweet, true);
  assert.equal(stageRead(7).sweet, true);
  assert.equal(stageRead(8).sweet, false);
  assert.equal(stageRead(2).phase, 'Build & prepare');
  assert.equal(stageRead(5).phase, 'Go-to-market & validation');
  assert.equal(stageRead(8).risk, 'Medium');
  assert.equal(stageRead(10).reward, 'Compounding');
  assert.equal(stageRead(0).phase, 'Story only');
  assert.equal(stageRead(99).stage, 10);
  assert.equal(stageRead(null).stage, 0);
});

test('Story → Evidence: bands follow the scoring guide', () => {
  assert.equal(evidenceBandOf(11), 'HIGH_CONVICTION');
  assert.equal(evidenceBandOf(9), 'HIGH_CONVICTION');
  assert.equal(evidenceBandOf(8), 'ON_TRACK');
  assert.equal(evidenceBandOf(6), 'EARLY_TRACTION');
  assert.equal(evidenceBandOf(4), 'IDEA');
  assert.equal(evidenceBandOf(2), 'VERY_EARLY');
  assert.equal(EVIDENCE_BANDS.HIGH_CONVICTION.action, 'Build / add');
  assert.equal(EVIDENCE_BANDS.VERY_EARLY.action, 'Avoid for now');
});

test('Story → Evidence: the radar checks can only hold the action back, never raise it', () => {
  const clean = evidenceRead({ breadth: 9, peak: 11, radarState: 'EARNINGS_POWER', tier: 'CONFIRMED' });
  assert.equal(clean.shown, 'HIGH_CONVICTION');
  assert.equal(clean.heldBack, null);
  assert.equal(evidenceRead({ breadth: 9, peak: 11, radarState: 'COMMERCIAL', tier: 'WATCH' }).shown, 'ON_TRACK');
  assert.equal(evidenceRead({ breadth: 9, peak: 11, radarState: 'ROUTINE', tier: 'WATCH' }).shown, 'IDEA');
  assert.equal(evidenceRead({ breadth: 9, peak: 11, caution: 2 }).shown, 'VERY_EARLY');
  assert.equal(evidenceRead({ breadth: 7, peak: 9, failedGate: true }).shown, 'EARLY_TRACTION');
  // a low total is never raised
  const low = evidenceRead({ breadth: 2, peak: 6, radarState: 'EARNINGS_POWER', tier: 'CONFIRMED' });
  assert.equal(low.shown, 'VERY_EARLY');
  assert.equal(low.heldBack, null);
  // a peak with zero breadth (older payload) counts as one item
  assert.equal(evidenceRead({ breadth: 0, peak: 6 }).total, 1);
});

test('changes at once: repeated mentions only, related patterns once, perception never', () => {
  const s = simultaneousOf([{ key: 'capacity', hits: 14 }, { key: 'utilisation', hits: 8 }, { key: 'acqui', hits: 4 }, { key: 'debt', hits: 2 }, { key: 'margin', hits: 1 }, { key: 'perception', hits: 9 }]);
  assert.equal(s.count, 3);
  assert.deepEqual(s.keys, ['capacity', 'acqui', 'debt']);
  assert.deepEqual(s.passing, ['margin']);
  assert.equal(s.band, 'MULTI');
  assert.equal(simultaneousOf([{ key: 'margin', hits: 5 }, { key: 'mix', hits: 5 }]).count, 1);
  assert.equal(simultaneousOf([]).band, 'NONE');
  assert.equal(simultaneousOf(null).count, 0);
});

test('validation: missing figures are unknown, never a pass', () => {
  const v = validationOf({ revQ: 25, opm: 18, opmFY: 15, fcfm: 6, roce: 22, roceP: 17, pe: 28 });
  assert.equal(v.pass, 5);
  assert.equal(v.known, 5);
  const u = validationOf({});
  assert.equal(u.pass, 0);
  assert.equal(u.known, 0);
  assert.ok(u.checks.every((c) => c.result === 'UNKNOWN'));
  const f = validationOf({ revQ: 5, opm: 8, fcfm: -3, roce: 10, roceP: 14, pe: 80 });
  assert.equal(f.pass, 0);
  assert.equal(f.known, 5);
});

test('frameworkOf reads a radar entry shape', () => {
  const f = frameworkOf({ stage: 5, evidence_score: 6, evidence_breadth: 5, patterns: [{ key: 'export', hits: 3 }], facts: { revQ: 30 }, insight: { transformation: { state: 'COMMERCIAL', tier: 'WATCH', gates: [{ result: 'PASS' }] } } });
  assert.equal(f.stage.sweet, true);
  assert.equal(f.evidence.shown, 'EARLY_TRACTION');
  assert.equal(f.simultaneous.count, 1);
  assert.equal(f.validation.pass, 1);
});

const item = (o: any) => ({ ticker: 'ABC', company: 'Abc Ltd', region: 'IN', bucket: 'MULTIBAGGER', kind: 'CAPACITY_INFLECTION', priority: 'HIGH', lowSignal: false,
  duration: { code: 4, label: '', basis: 'stated', evidence: 'ten-year supply contract' }, evidence: { status: 'CONFIRMED' }, event: 'x', priorityReason: 'y',
  whyItMatters: 'z', breakConditions: [], proof: { what: 'first shipments', when: 'Q3' }, publishedAt: null, sourceUrl: null, feedEventId: 'e1', ...o });

test('long runway: only what the radar itself calls multi-year', () => {
  assert.equal(isLongRunway(item({}) as any), true);
  assert.equal(isLongRunway(item({ bucket: 'EARNINGS_INFLECTION', duration: { code: 2, basis: 'stated' } }) as any), false);
  // zzz1376: a stated 4–8 quarter term on confirmed evidence counts (after multi-year names); a past-results read does not
  assert.equal(isLongRunway(item({ bucket: 'EARNINGS_INFLECTION', duration: { code: 3, basis: 'stated' }, evidence: { status: 'CONFIRMED' } }) as any), true);
  assert.equal(isLongRunway(item({ bucket: 'EARNINGS_INFLECTION', kind: 'CONTRACT_ORDER', duration: { code: 3, basis: 'type' }, evidence: { status: 'CONFIRMED' } }) as any), false);  // zzz1385: kind not a lasting one
  assert.equal(isLongRunway(item({ bucket: 'EARNINGS_INFLECTION', duration: { code: 3, basis: 'stated' }, evidence: { status: 'DEVELOPING' } }) as any), false);
  assert.equal(isLongRunway(item({ bucket: 'BOTTLENECK', duration: { code: null }, evidence: { status: 'STRONG' } }) as any), true);
  assert.equal(isLongRunway(item({ bucket: 'SPECIAL_SITUATION', duration: { code: 5 } }) as any), true);
  assert.equal(isLongRunway(item({ priority: 'EXCLUDE' }) as any), false);
  assert.equal(isLongRunway(item({ lowSignal: true }) as any), false);
  assert.equal(isLongRunway(item({ ticker: null }) as any), false);
  assert.equal(isLongRunway(item({ evidence: { status: 'DISPROVED' } }) as any), false);
  assert.equal(isLongRunway(item({ bucket: 'NOISE', duration: { code: 5 } }) as any), false);
  assert.equal(isLongRunway(item({ durationOverstated: true }) as any), false);
});

test('long runway: small & mid only, one row per company, radar order kept', () => {
  const items = [item({ ticker: 'BIG', region: 'IN' }), item({ ticker: 'ABC' }), item({ ticker: 'ABC', event: 'second' }), item({ ticker: 'USX', region: 'US' }), item({ ticker: 'UNK' })];
  const caps: Record<string, number> = { 'IN:BIG': 80_000, 'IN:ABC': 2_000, 'US:USX': 3_000 };
  const r = pickLongRunway(items as any, (t, m) => caps[`${m}:${t}`] ?? null);
  assert.deepEqual(r.rows.map((x) => x.ticker), ['ABC', 'USX', 'UNK']);
  assert.equal(r.largeLeftOut, 1);
  assert.equal(r.rows[2].mcap, null);
  assert.equal(r.rows[0].next, 'first shipments (Q3)');
});

const tg = (o: any) => ({ id: Math.random().toString(36), market: 'IN', ticker: 'AAA', company: 'Aaa', theme: 'T', strength: 'TRANSFORMATIONAL', marketCap: 5_000, sessionDate: '2026-12-01',
  mb: { score: 70, label: 'HIGH', minus: [] }, ai: null, headline: 'h', kind: 'ORDER', ...o });

test('best transformational gainers: the board default filters and order', () => {
  assert.equal(inDefaultBoard(tg({}) as any), true);
  assert.equal(inDefaultBoard(tg({ marketCap: 40_000 }) as any), false);
  assert.equal(inDefaultBoard(tg({ marketCap: null }) as any), true);
  assert.equal(inDefaultBoard(tg({ strength: 'NOTABLE', mb: { score: 50, label: 'MEDIUM', minus: [] } }) as any), false);
  assert.equal(inDefaultBoard(tg({ market: 'US', usGate: { fails: ['price under $5'], missing: [] } }) as any), false);
  const r = pickTgBest([
    tg({ ticker: 'LOW', mb: { score: 66, label: 'HIGH', minus: [] }, sessionDate: '2026-12-10' }),
    tg({ ticker: 'TOP', mb: { score: 90, label: 'HIGH', minus: [] }, sessionDate: '2026-11-20' }),
    tg({ ticker: 'TOP', mb: { score: 60, label: 'MEDIUM', minus: [] }, sessionDate: '2026-12-05' }),
  ] as any, { cupid: { 'IN:TOP': { score: 70 } } });
  assert.deepEqual(r.rows.map((x) => x.ticker), ['TOP', 'LOW']);
  assert.equal(r.rows[0].events, 2);
  assert.equal(r.rows[0].firstSession, '2026-11-20');
  assert.equal(r.rows[0].latestSession, '2026-12-05');
  assert.equal(r.rows[0].cupid, 70);
  assert.equal(r.companies, 2);
});

test('the Home shortlist preserves first, latest event and latest gainer dates and ranks stretched shares lower', () => {
  const stretched = tg({ ticker: 'STRETCHED', sessionDate: '2026-12-01', lastSession: '2026-12-12',
    firstSeenAt: '2026-12-02T18:00:00Z', mb: { score: 100, label: 'HIGH', minus: [] },
    ai: { label: 'HIGH', v: AI_READ_VERSION }, chain: { stages: [{ id: 'price', state: 'missing' }] } });
  const ready = tg({ ticker: 'READY', mb: { score: 60, label: 'MEDIUM', minus: [] } });
  assert.equal(chanceOf(stretched as any).label, 'MEDIUM');
  const { rows } = pickTgBest([stretched, ready] as any);
  assert.deepEqual(rows.map(x => x.ticker), ['READY', 'STRETCHED']);
  assert.equal(rows[1].firstSession, '2026-12-01');
  assert.equal(rows[1].latestEventSession, '2026-12-01');
  assert.equal(rows[1].latestSession, '2026-12-12');
  assert.equal(rows[1].trackingDay, '2026-12-02');
  assert.equal(rows[1].priceStretched, true);
});

test('tracking starts on the exchange date or later verification date and reports the true median', () => {
  const x = { market: 'US' as const, firstSeenAt: '2026-12-02T02:00:00Z' };
  assert.equal(tgTrackingDay(x), '2026-12-01');
  assert.equal(tgTrackingDay({ ...x, verify: { verdict: 'ACCEPTED', at: '2026-12-04' } }), '2026-12-04');
  assert.equal(tgTrackingDay({ market: 'IN' }), null);
  assert.deepEqual(summarizeTracked([-10, -2, 4, 20]), { n: 4, up: 2, median: 1 });
});

test('buildRadarAsync gives the same result as buildRadar', async () => {
  const inputs: any[] = [
    { id: 'a', title: 'Abc Ltd commissions new plant doubling capacity under 10-year supply contract', company: 'Abc Ltd', ticker: 'ABC', region: 'IN', publishedAt: '2026-12-01T00:00:00Z', sourceLabel: 'NSE', url: 'https://www.nseindia.com/x.pdf', primarySource: true },
    { id: 'b', title: 'Xyz Inc announces spin-off of its industrial unit', company: 'Xyz Inc', ticker: 'XYZ', region: 'US', publishedAt: '2026-12-02T00:00:00Z', sourceLabel: 'SEC', url: 'https://www.sec.gov/x', primarySource: true },
  ];
  const now = Date.parse('2026-12-14T00:00:00Z');
  const a = buildRadar(inputs, { now });
  const b = await buildRadarAsync(inputs, { now });
  assert.deepEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
});

test('Home wires both cards; Radar cards show the framework read; the board page uses the shared filters', () => {
  const brief = read('src/app/(dashboard)/_home/MorningBrief.tsx');
  assert.match(brief, /<LongRunwayCard /);
  assert.match(brief, /<TgBestCard /);
  const feeds = read('src/app/(dashboard)/_home/BriefFeeds.tsx');
  assert.match(feeds, /\/api\/v1\/home\/long-runway/);
  assert.match(feeds, /\/api\/v1\/home\/tg-best/);
  assert.doesNotMatch(feeds, /special-situations\/feed/);   // never the 10 MB feed on Home
  assert.match(read('src/app/(dashboard)/concall-intel/radar-card.tsx'), /<FrameworkStrip e=\{e\} \/>/);
  const page = read('src/app/(dashboard)/transformational-gainers/page.tsx');
  assert.match(page, /from '@\/lib\/transformational\/board-filters'/);
  assert.doesNotMatch(page, /const isStrong =/);
});

test('zzz1376 long runway: multi-year names first, then 1–2 year ones, mix counted', () => {
  const items = [item({ ticker: 'ONE', bucket: 'EARNINGS_INFLECTION', duration: { code: 3, basis: 'stated' } }), item({ ticker: 'MULTI' })];
  const r = pickLongRunway(items as any, () => 1_000);
  assert.deepEqual(r.rows.map((x) => [x.ticker, x.tier]), [['MULTI', 'MULTI_YEAR'], ['ONE', 'YEAR_PLUS']]);
  const m = runwayMix(items as any);
  assert.equal(m.buckets.MULTIBAGGER, 1);
  assert.equal(m.durations['3'], 1);
});

// zzz1385 — lasting kinds with no stated term make their own tier; short kinds and weak reads do not
test('zzz1385: a confirmed high-priority demerger with no stated term is a LASTING_KIND runway', async () => {
  const { runwayTierOf } = await import('../home-long-runway');
  const base: any = { ticker: 'ABC', bucket: 'SPECIAL_SITUATION', priority: 'HIGH', lowSignal: false, evidence: { status: 'CONFIRMED' }, duration: { code: null, basis: 'none' }, kind: 'SPECIAL_SITUATION', subKind: 'SPIN_DEMERGER' };
  assert.equal(runwayTierOf(base), 'LASTING_KIND');
  assert.equal(runwayTierOf({ ...base, subKind: 'TENDER_OFFER' }), null, 'open offer is short-dated');
  assert.equal(runwayTierOf({ ...base, subKind: 'BUYBACK' }), null);
  assert.equal(runwayTierOf({ ...base, priority: 'MEDIUM' }), null, 'needs high research priority');
  assert.equal(runwayTierOf({ ...base, evidence: { status: 'DEVELOPING' } }), null, 'needs confirmed / strong evidence');
  assert.equal(runwayTierOf({ ...base, duration: { code: 1, basis: 'stated' } }), null, 'a stated short term wins');
  assert.equal(runwayTierOf({ ...base, kind: 'CAPACITY_INFLECTION', subKind: null, bucket: 'EARNINGS_INFLECTION' }), 'LASTING_KIND');
  assert.equal(runwayTierOf({ ...base, bucket: 'CORPORATE_ACTION' }), null);
  assert.equal(runwayTierOf({ ...base, duration: { code: 4, basis: 'stated' } }), 'MULTI_YEAR', 'a stated multi-year term still ranks first');
});

test('zzz1385b: filed lasting events — demerger first, routine / large / MoU left out, one row per company', async () => {
  const { pickFiledRunway, filedLastingKind } = await import('../home-long-runway');
  const f = (symbol: string, title: string, kind: string, at: string, importance = 2) => ({ symbol, title, kind, at, importance, text: `${symbol} ${title}`, url: null });
  assert.equal(filedLastingKind(f('A', 'MoU / tie-up (not an order)', 'DEAL', '2026-12-01', 1)), null);
  assert.equal(filedLastingKind(f('A', 'Shares / securities issued', 'FUNDRAISE', '2026-12-01')), null, 'NCDs / plain allotments are not lasting');
  const rows = [
    f('CAPCO', 'Capacity / plant update', 'CAPACITY', '2026-12-10'),
    f('SPLIT', 'Demerger', 'DEAL', '2026-12-02'),
    f('SPLIT', 'Acquisition / investment', 'DEAL', '2026-12-05'),
    f('BIGCO', 'Merger / scheme', 'DEAL', '2026-12-09'),
    f('WARR', 'Warrants / preferential issue', 'FUNDRAISE', '2026-12-11'),
    f('DIV', 'Dividend', 'CORP_ACTION', '2026-12-11'),
  ];
  const caps: Record<string, number> = { CAPCO: 1200, SPLIT: 900, BIGCO: 80_000, WARR: 300 };
  const r = pickFiledRunway(rows as any, (t) => caps[t] ?? null, (t) => `${t} Ltd`, new Set(['IN:WARR']));
  assert.deepEqual(r.rows.map((x) => x.ticker), ['SPLIT', 'CAPCO'], 'demerger with a second filing first; WARR already shown by the radar; BIGCO large');
  assert.equal(r.largeLeftOut, 1);
  assert.equal(r.rows[0].kind, 'Demerger');
  assert.match(r.rows[0].why, /2 lasting filings.*also: Acquisition/);
  assert.equal(r.rows[0].tier, 'FILED');
});
