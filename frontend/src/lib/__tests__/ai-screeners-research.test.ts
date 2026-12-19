import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTransformation } from '../transformation-analyzer';
import { buildRadarEvidenceRecord } from '../concall-evidence-ledger';
import { classifyTransformation } from '../radar-transformation';
import { eligible, evaluate, rankCandidates, type Figures, type Filing } from '../ai-screeners/research';

const now = Date.parse('2026-12-16T12:00:00Z');
const company: Figures = {
  t: 'TEST', n: 'Example Industries', ind: 'Industrial machinery', sec: 'Industrials', px: 100, avgVol30: 450000, mc: 1000,
  q: 'Q2 FY27', revQYoY: 32, revTTMYoY: 20, epsQYoY: 44, epsTTMYoY: 35, opmFY: 14, opmTTM: 17,
  roceP: 16, roceFY: 20, roceTTM: 20, pe: 20, nmTTM: 12, de: 0.3, fcfmTTM: 9, fcfmAt: 'Mar 2026',
  fcfmT: 10, fcfmTAt: '2026-09-30',
};
const document = 'We secured our first purchase order worth INR 150 crore from a new customer in Q2 FY27. Our plant was commissioned in July 2026. The customer approval was received for our facility. Our strategy includes export growth and a new facility. The board announced capex approved for a new plant. We see an opportunity in exports. We have increased capacity in our new plant and added capacity in our new facility. Our exports grew sharply with export sales to two regions. The new customer placed a purchase order with us.';
const evidence_items: number[] = [];
const scan = analyzeTransformation(document, evidence_items);
const meta = { symbol: 'TEST', filing_datetime: '2026-12-01', quote_role: 'MANAGEMENT' };
const transformation = classifyTransformation({ ...scan, ...meta }, { salesCr: 500 }, new Date(now));
const file: Filing = {
  ...scan, ...meta, evidence_items, scored_from: 'PDF', source_url: 'https://example.test/filing.pdf',
  evidence_record: buildRadarEvidenceRecord({ ...meta, source_url: 'https://example.test/filing.pdf', attachment_url: null,
    scored_from: 'PDF', attribution: 'MANAGEMENT', evidence_quote: scan.evidence_quote }), insight: { transformation },
};
const proof = (changes: Partial<Filing> = {}, figures: Partial<Figures> = {}) =>
  evaluate('IN', 'PROOF', { ...company, ...figures }, now, { ...file, ...changes })!;
const cash = (changes: Partial<Figures> = {}, market: 'US' | 'IN' = 'IN') =>
  evaluate(market, 'CASH', { ...company, ...changes }, now)!;

test('a synthetic call passes through both real Radar readers, preserving Watch, the next milestone and breadth vs peak', () => {
  assert.ok(scan.evidence_quote.startsWith('We secured'));
  assert.equal(file.evidence_record?.quote_quality, 'USABLE');
  const row = proof();
  assert.equal(row.pass, true, JSON.stringify(row.tests));
  assert.equal(row.filing?.tier, 'WATCH');
  assert.equal(row.filing?.stage, 5);
  assert.equal(row.filing?.next, 'First revenue');
  assert.equal(row.filing?.patterns.length, 3);
  assert.equal(scan.evidence_score, 6);
  assert.equal(row.filing?.total, 5);
  assert.equal(row.filing?.items.length, 5);
  assert.equal(proof({ evidence_items: undefined }).pass, true); // older Radar cache
  assert.equal(proof({ evidence_items: [5, 6] }).pass, false);
  assert.equal(proof({ evidence_breadth: 4, evidence_items: undefined }).pass, false);
});

test('same-family patterns, perception, unknown keys and single mentions cannot create three distinct drivers', () => {
  const patterns = ['capacity', 'utilisation', 'mix', 'margin', 'perception', 'unknown'].map(key => ({ key, hits: 3 }));
  const row = proof({ patterns: [...patterns, { key: 'customer', hits: 1 }] });
  assert.equal(row.filing?.patterns.length, 2);
  assert.equal(row.pass, false);
});

test('bad sources, a later setback, stale, undated or prospective evidence and incomplete checks never pass', () => {
  for (const change of [
    { scored_from: 'SUBJECT' }, { source_url: 'javascript:void(0)' }, { source_url: 'https://foo@example.test' },
    { evidence_record: { attribution: 'ANALYST', quote_quality: 'USABLE' } }, { evidence_record: undefined },
    { filing_datetime: '2026-06-01' }, { filing_datetime: '' }, { filing_datetime: '2027-01-01' },
    { evidence_quote: 'We expect to win the first order.' }, { evidence_quote: 'We did not receive any order.' },
    { more_docs: [{ filing_datetime: '2026-12-14', evidence_quote: 'The order was cancelled.' }] },
    { caution_level: 1 }, { insight: undefined }, { insight: { transformation: { ...transformation, gates: transformation.gates.slice(1) } } },
  ]) assert.equal(proof(change).pass, false, JSON.stringify(change));
  assert.equal(proof({ source_url: 'javascript:void(0)' }).filing?.url, null);
  assert.equal(proof({ attachment_url: 'javascript:void(0)' }).filing?.url, file.source_url);
  assert.equal(evaluate('US', 'PROOF', company, now, file), null);
  assert.equal(evaluate('IN', 'PROOF', company, now, { ...file, symbol: 'OTHER' }), null);
  assert.equal(evaluate('IN', 'PROOF', company, now), null);
});

test('stage follows the completed milestone, independent of a peak hit for margin or FCF', () => {
  function stage(proofStage: typeof transformation.proofStage, quote: string, revQYoY = 32) {
    return proof({ evidence_score: 10, stage: 9, evidence_quote: quote, insight: { transformation: {
      ...transformation, proofStage, evidence: { ...transformation.evidence, quote },
    } } }, { revQYoY }).filing?.stage;
  }
  assert.equal(stage('Production', 'Commercial production started at the new plant.'), 3);
  assert.equal(stage('Qualification', 'We qualified with the customer for a new business line in Q2 FY27.'), 4);
  assert.equal(stage('Revenue', 'Revenue is visible in the order book.'), null);
  assert.equal(stage('Revenue', 'We expect first revenue soon.'), null);
  assert.equal(stage('Revenue', 'We recorded first revenue from this new business in Q2 FY27.', 24), 6);
  assert.equal(stage('Revenue', 'We recorded first revenue from this new business in Q2 FY27.', 25), 7);
  assert.equal(stage('FCF', 'Operating cash flow improved.'), null);
});

test('both markets use their own dated cash measure and never fall back to the other', () => {
  assert.equal(cash().pass, true);
  assert.equal(cash({}, 'US').pass, true);
  assert.equal(cash({ fcfmTTM: -1 }).pass, false);
  assert.equal(cash({ fcfmT: -1 }, 'US').pass, false);
  assert.equal(cash({ fcfmT: null }, 'US').pass, false);
  for (const date of [undefined, 'bad', 'Mar 2024', 'Mar 2027']) assert.equal(cash({ fcfmAt: date }).pass, false);
  for (const date of [undefined, 'bad', '2026-03-31', '2027-03-31']) assert.equal(cash({ fcfmTAt: date }, 'US').pass, false);
  assert.equal(cash({ roceP: 22, roceTTM: 20, roceFY: 20 }).pass, false);
  assert.equal(proof({}, { roceP: 22 }).pass, false);
});

test('missing numbers are unknown and each cash rule can block a name', () => {
  for (const field of ['revQYoY', 'revTTMYoY', 'epsQYoY', 'epsTTMYoY', 'opmFY', 'opmTTM', 'roceFY', 'roceP', 'pe', 'nmTTM', 'de', 'fcfmTTM']) {
    const row = cash({ [field]: null });
    assert.equal(row.pass, false, field);
    assert.ok(row.tests.some(t => t.ok === null), field);
  }
  for (const changes of [{ revQYoY: 24.9 }, { revTTMYoY: 14 }, { epsQYoY: 19 }, { nmTTM: -1 }, { de: -1 },
    { de: 0.81 }, { opmFY: 18 }, { pe: 41 }, { pe: 3 }, { epsTTMYoY: 9 }, { epsTTMYoY: -10 }, { roceFY: 11 }]) {
    assert.equal(cash(changes).pass, false, JSON.stringify(changes));
  }
  assert.equal(cash({ revQYoY: 25, epsQYoY: 20, pe: 40, epsTTMYoY: 20, de: 0.8 }).pass, true);
});

test('exclude unknown liquidity, thin names, financial firms and wrong size', () => {
  for (const changes of [{ avgVol30: null }, { avgVol30: 4000 }, { mc: 299 }, { mc: 30001 }, { sec: 'Financials' },
    { ind: 'Housing Finance' }, { ind: null, sec: null }]) assert.equal(eligible('IN', { ...company, ...changes }), false);
  assert.equal(eligible('US', { ...company, mc: 10001 }), false);
});

test('ranking is deterministic, all passes survive and near misses have their own bounded list', () => {
  const rows = Array.from({ length: 72 }, (_, i) => ({ ...cash(), ticker: String(i) }));
  const others = rows.map(r => ({ ...r, pass: false, passed: 7 }));
  const ranked = rankCandidates([...others, ...rows, cash({ de: 1, pe: 0, revQYoY: 0 })]);
  assert.equal(ranked.matches.length, 72);
  assert.equal(ranked.review.length, 50);
  assert.equal(ranked.omitted, 23);
  assert.deepEqual(ranked.matches, rankCandidates(rows.reverse()).matches);
});

test('an empty screen reports the most common gap across all evaluated rows', () => {
  const weak = cash({ de: 1.2, revQYoY: 0, epsQYoY: 0, pe: 0 });
  const ranked = rankCandidates([cash({ de: 1.2 }), cash({ de: null }), weak]);
  assert.equal(ranked.matches.length, 0);
  assert.equal(ranked.review.length, 2);
  assert.deepEqual(ranked.topGap, { label: 'Debt / equity from 0 to 0.8', count: 3 });
  assert.equal(rankCandidates([cash(), weak]).topGap, undefined);
});
test('GET rejects invalid markets and stale snapshots, then returns fresh US financial results without a Radar call', async () => {
  const { NextRequest } = await import('next/server');
  const { GET } = await import('../../app/api/v1/ai-screeners/research/route');
  const { _setSnapshotReaderForTests } = await import('../screener/snapshot-cache');
  const request = (args: string) => GET(new NextRequest('https://example.test/api/v1/ai-screeners/research?' + args));
  assert.equal((await request('market=US&view=PROOF')).status, 400);
  assert.equal((await request('market=IN&view=UNKNOWN')).status, 400);
  assert.equal((await request('market=UK&view=CASH')).status, 400);
  const recent = new Date(Date.now() - 86400000).toISOString();
  try {
    for (const builtAt of ['invalid', new Date(Date.now() - 9 * 86400000).toISOString(), recent]) {
      _setSnapshotReaderForTests({ builtAt: async () => builtAt, full: async market => ({
        market, builtAt, meta: {}, rows: [{ ...company, fcfmTAt: recent } as import('../screener/types').ScreenRow],
      }) });
      const response = await request('market=US&view=CASH');
      assert.equal(response.status, builtAt === recent ? 200 : 503);
      if (response.ok) {
        const payload = await response.json();
        assert.equal(payload.matches[0].ticker, 'TEST');
        assert.equal(payload.radar, null);
        assert.equal(payload.evaluated, 1);
      }
    }
  } finally { _setSnapshotReaderForTests(null); }
});

test('first quarter of revenue is recognised, but unsized growth stays in Review', () => {
  const quote = 'We reported revenue of Rs 80 crore in Q2 FY27, our first quarter of commercial revenue from our Battery Chemicals business.';
  const report = analyzeTransformation(quote);
  const tr = classifyTransformation({ ...report, ...meta }, { salesCr: 500 }, new Date(now));
  const result = proof({ evidence_quote: report.evidence_quote, insight: { transformation: tr } });
  assert.equal(result.filing?.stage, 7);
  assert.equal(result.pass, false);
  assert.ok(result.tests.some(c => c.value.includes('Size unknown')));
});

test('a different milestone sentence must be traceable to company text or parsed management turns', () => {
  const change = { evidence_quote: 'Our EBITDA margin improved significantly in Q2 FY27.', change_lines: [scan.evidence_quote] };
  assert.equal(proof(change).pass, false);
  assert.equal(proof({ ...change, speakers_parsed: true }).pass, true);
  assert.equal(proof({ ...change, speakers_parsed: true, change_lines: [] }).pass, false);
});
