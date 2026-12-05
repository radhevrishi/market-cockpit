import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDemandBoard } from '../special-sit-demand';
import { evidenceLink, readDemandReviews, saveDemandReview, type DemandReview } from '../special-sit-demand-reviews';
import { applyEvidenceFilter, evidenceOf } from '../../components/special-situations/final-set';
import type { ChokeCandidate, ChokeReport, ChokeTheme } from '../choke-themes/core';
import type { ScreenRow } from '../screener/types';

const NOW = Date.parse('2026-12-05T13:00:00Z');
const TODAY = '2026-12-05T08:00:00Z';

function row(t: string, patch: Partial<ScreenRow> = {}): ScreenRow {
  return {
    t, n: `Synthetic ${t}`, sec: 'Technology', ind: 'Storage', mc: 2000, px: 40,
    avgVol30: 100_000, revQYoY: 32, revAYoY: 12, epsQYoY: 34, opmTTM: 14, fcfmTTM: 7,
    perf3M: 12, perf1Y: 25, perf6M: 25, pe: 21, de: 0.4, q: 'Q3 2026', exch: ['NASDAQ'],
    ...patch,
  } as ScreenRow;
}
function candidate(ticker: string, exposure: ChokeCandidate['exposure'] = 'DIRECT'): ChokeCandidate {
  return {
    ticker, name: ticker, exposure, jstage: 'J2', inflection: 'Initial commercial revenue',
    product: 'Enterprise storage', milestone: 'Disclose next quarter shipments',
    invalidation: 'Utilisation falls two quarters', concern: 'Concentration', scenario: null,
  };
}
function report(candidates: ChokeCandidate[], patch: Partial<ChokeReport> = {}): ChokeReport {
  const theme: ChokeTheme = {
    name: 'Enterprise storage', emoji: '', why: 'Storage demand', necessity: 'Qualified supply',
    constraint: 'Production qualification lead time', tightness: 'Long lead times', supply: 'TIGHT',
    valueCapture: 'More storage per server', breakers: 'Faster expansion', unknowns: '', evidence: null,
    candidates, reference: [],
  };
  return {
    version: 2, generatedAt: TODAY, asOfNews: TODAY, newsUsed: 2, model: null, changes: [],
    regions: [{ region: 'US', themes: [theme], playbook: { strongest: [], confirm: [], milestones: [], disconfirming: [], valuation: [] } }],
    ...patch,
  };
}

test('research priority requires fresh financials and direct or enabling exposure to tight supply', () => {
  const result = buildDemandBoard('US', [
    row('DIRECT'), row('FUNNEL'), row('PROXY'), row('THIN', { avgVol30: 50 }),
    row('APPROX', { approx: ['epsQYoY'] }), row('NOPRICE', { perf3M: null, perf1Y: null, perf6M: undefined }),
  ], TODAY, report(['DIRECT', 'PROXY', 'THIN', 'APPROX', 'NOPRICE'].map(t => candidate(t, t === 'PROXY' ? 'PROXY' : 'DIRECT'))), NOW);
  assert.deepEqual(result.ideas.filter(idea => idea.lane === 'research').map(idea => idea.ticker), ['DIRECT']);
  assert.deepEqual(result.ideas.find(idea => idea.ticker === 'DIRECT')?.peers, { total: 5, accelerating: 5 });
  assert.equal(result.ideas.find(idea => idea.ticker === 'FUNNEL')?.thesis, null);
  assert.match(result.ideas.find(idea => idea.ticker === 'THIN')?.risks.join(' ') ?? '', /liquidity/);
});

test('old quarters, annual margin fallbacks, and unsupported supply claims stay in Needs proof', () => {
  const rows = [row('OLD', { q: 'Q2 2026' }), row('ANNUAL', { opmTTM: null, opmFY: 14 })];
  const board = buildDemandBoard('US', rows, TODAY, report(rows.map(r => candidate(r.t))), NOW);
  assert.equal(board.counts.research, 0);
  assert.match(board.ideas.find(i => i.ticker === 'OLD')?.reasons.join(' ') ?? '', /older or missing reporting period/);
  assert.equal(board.ideas.find(i => i.ticker === 'ANNUAL')?.facts.opm, null);
  const unproven = report([candidate('OLD')]);
  unproven.regions[0].themes[0].tightness = null;
  assert.equal(buildDemandBoard('US', [row('OLD')], TODAY, unproven, NOW).ideas[0].lane, 'watch');
});

test('already extended or deteriorating companies stay visible in separate groups', () => {
  const result = buildDemandBoard('US', [
    row('FAST', { perf1Y: 350 }),
    row('WEAK', { epsQYoY: -33 }),
    row('CASH', { fcfmTTM: -15 }),
    row('SLOW', { revQYoY: -20, revAYoY: 2 }),
  ], TODAY, report(['FAST', 'WEAK', 'CASH', 'SLOW'].map(t => candidate(t))), NOW);
  assert.equal(result.counts.extended, 1);
  assert.equal(result.counts.risk, 3);
  assert.ok(result.ideas.find(i => i.ticker === 'FAST')?.risks.some(r => r.includes('in a year')));
  assert.equal(result.ideas.filter(idea => idea.lane === 'research').length, 0);
});

test('stale snapshots and carried-forward research cannot promote an idea', () => {
  const ideas = [row('DIRECT')];
  const old = '2026-10-10T00:00:00Z';
  for (const board of [
    buildDemandBoard('US', ideas, old, report([candidate('DIRECT')]), NOW),
    buildDemandBoard('US', ideas, TODAY, report([candidate('DIRECT')], { asOfNews: old }), NOW),
    buildDemandBoard('US', ideas, TODAY, report([candidate('DIRECT')], { keptFromPrevious: ['US'] }), NOW),
  ]) assert.equal(board.ideas[0].lane, 'watch');
});

test('lookup respects the requested market, deduplicates leads, and explains missing evidence', () => {
  const result = buildDemandBoard('IN', [
    row('MEMORY', { exch: ['NSE'], epsQYoY: null }),
    row('MEMORY', { exch: ['BSE'] }),
    row('VALUE', { revQYoY: 1 }),
  ], TODAY, report([candidate('MEMORY')]), NOW, 'VALUE');
  assert.equal(result.covered, 2);
  assert.equal(result.ideas.length, 1);
  assert.equal(result.ideas[0].exchange, 'NSE');
  assert.equal(result.ideas[0].thesis, null);
  assert.equal(result.lookup?.ticker, 'VALUE');
  assert.equal(result.lookup?.lane, 'watch');
});

test('the confirmed event view requires explicit verification or a direct legacy filing', () => {
  const archivedHeadline = { event_id: 'headline', primary_filing: { link: 'https://news.example/market' } };
  const filed = { event_id: 'filed', primary_filing: { link: 'https://www.sec.gov/Archives/edgar/data/2023554/000119312525033383/d847507d8k.htm' } };
  const pending = { ...filed, event_id: 'pending', verification_pending: { reason: 'needs check' } };
  const confirmed = { event_id: 'checked', final: { evidence_state: 'CONFIRMED' } };
  assert.equal(evidenceOf(archivedHeadline), 'PENDING');
  assert.deepEqual(applyEvidenceFilter([archivedHeadline, filed, pending, confirmed], 'CONFIRMED').map(e => e.event_id), ['filed', 'checked']);
});

test('reviews persist independently for the same ticker in different markets', () => {
  const entries = new Map<string, string>();
  const storage = {
    get length() { return entries.size; },
    key: (i: number) => [...entries.keys()][i] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
  };
  const base: DemandReview = {
    market: 'US', ticker: 'MEMORY', company: 'Synthetic Memory', decision: 'shortlist', evidenceUrl: 'https://issuer.example/filing',
    nextCheck: 'Next results', notes: 'Synthetic review', updatedAt: TODAY,
  };
  saveDemandReview(storage, base);
  saveDemandReview(storage, { ...base, market: 'IN', decision: 'reviewed' });
  assert.equal(readDemandReviews(storage).length, 2);
  assert.equal(readDemandReviews(storage).find(review => review.market === 'US')?.decision, 'shortlist');
  assert.equal(evidenceLink('http://issuer.example/filing'), null);
});
