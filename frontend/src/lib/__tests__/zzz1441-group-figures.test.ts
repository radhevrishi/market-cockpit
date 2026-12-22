import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { basisVerdict, groupQuarter, PARENT_ONLY_NOTE, quarterHeader, repairBench, repairDay, withGroupFigures } from '../india-basis';
import { regradeIndiaCard } from '../india-regrade';
import { GRADED_CACHE_VERSION } from '../graded-cache-key';
import { quarterOverdue, sameCompanyNewer } from '../screener/in-build';

// the live card of 3 Nov 2026 (parent-only figures) and the group's quarters as screener.in prints them
const card = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'zzz1441-bls-card.json'), 'utf8'));
const ref = { basis: 'consolidated', q: { headers: ['Sep 2025', 'Dec 2025', 'Mar 2026', 'Jun 2026', 'Sep 2026'], rows: {
  sales: [737, 760, 820, 880, 973], 'operating profit': [213, 210, 215, 225, 232], 'net profit': [186, 170, 180, 190, 202], 'eps in rs': [4.26, 3.9, 4.1, 4.3, 4.52] } } };
const refs = new Map([['BLS', ref]]);

test('a card on parent-only figures is found and gets the group figures', () => {
  assert.equal(card.tier, 'BLOCKBUSTER'); assert.equal(card.sales_curr_cr, 87);
  assert.equal(quarterHeader('2026-09-30', 1), 'Sep 2025');
  assert.equal(groupQuarter(ref, '2026-09-30')!.sales, 973);
  assert.equal(basisVerdict(card.grade_input, ref), 'DIFFERENT');
  const f = withGroupFigures(card.grade_input, ref)!;
  assert.equal(f.sales_yoy_pct, 32); assert.equal(f.eps_yoy_pct, 6.1); assert.equal(f.pat_yoy_pct, 8.6);
  assert.equal(withGroupFigures(f, ref), null);
});
test('the stored day and the bench are repaired, other cards stay as they are', () => {
  const other = { ticker: 'XYZ', tier: 'STRONG', composite_score: 70, grade_input: { ...card.grade_input, symbol: 'XYZ' } };
  const r = repairDay({ by_tier: { BLOCKBUSTER: [card], STRONG: [other], MIXED: [], AVOID: [] } }, refs, (c) => regradeIndiaCard(c, GRADED_CACHE_VERSION))!;
  assert.equal(r.changed.length, 1); assert.notEqual(r.changed[0].to, 'BLOCKBUSTER');
  assert.deepEqual(r.payload.by_tier.STRONG.find((x: any) => x.ticker === 'XYZ'), other);
  assert.equal(r.cards[0].sales_curr_cr, 973); assert.equal(r.cards[0].sales_yoy_pct, 32);
  assert.equal(repairDay(r.payload, refs, () => { throw new Error('nothing left'); }), null);
  const b = repairBench([{ ...card, seen_date: '2026-11-03' }, other], r.cards);
  assert.equal(b.replaced + b.removed, 1); assert.ok(b.entries.includes(other));
});
test('before the group quarter is out the year-ago quarter gives it away and the grade is capped', () => {
  const early = { basis: 'consolidated', q: { headers: ref.q.headers.slice(0, 4), rows: Object.fromEntries(Object.entries(ref.q.rows).map(([k, v]) => [k, v.slice(0, 4)])) } };
  assert.equal(basisVerdict(card.grade_input, early), 'YEAR_AGO_DIFFERENT');
  const g = regradeIndiaCard({ ...card, grade_input: { ...card.grade_input, basis_note: PARENT_ONLY_NOTE } }, GRADED_CACHE_VERSION);
  assert.equal(g.tier, 'MIXED'); assert.ok(g.caveat_tags.includes(PARENT_ONLY_NOTE));
});
test('no judgement without group accounts, on rounding, or on a small restatement', () => {
  const row = { latest_quarter_end_iso: '2026-09-30', sales_curr_cr: 960, sales_prev_cr: 700 };
  assert.equal(basisVerdict(row, ref), 'SAME');
  assert.equal(basisVerdict({ ...row, sales_curr_cr: 87 }, { ...ref, basis: 'standalone' }), 'UNKNOWN');
  assert.equal(basisVerdict({ latest_quarter_end_iso: '2028-12-31', sales_curr_cr: 5, sales_prev_cr: 5 }, ref), 'UNKNOWN');
});
test('a group page that stopped gives way to a newer parent page of the same size', () => {
  const now = new Date('2026-12-22T00:00:00Z');
  assert.equal(quarterOverdue('Jun 2026', now), true); assert.equal(quarterOverdue('Sep 2026', now), false);
  const raw = (h: string[], s: number[]) => ({ T: { q: { headers: h, rows: { sales: s } } } }) as any;
  assert.equal(sameCompanyNewer(raw(['Mar 2026', 'Jun 2026'], [306, 361]), raw(['Jun 2026', 'Sep 2026'], [358, 407])), true);
  assert.equal(sameCompanyNewer(raw(['Mar 2026', 'Jun 2026'], [306, 361]), raw(['Jun 2026', 'Sep 2026'], [90, 110])), false);
});
