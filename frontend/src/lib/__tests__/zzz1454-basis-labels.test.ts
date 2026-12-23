// zzz1454 — the India basis check found nothing because it looked for 'sales' where the stored pages print 'Sales'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { basisVerdict, countOk, groupQuarter, newCount, PARENT_ONLY_NOTE, repairDay, withGroupFigures } from '../india-basis';
import { regradeIndiaCard } from '../india-regrade';
import { GRADED_CACHE_VERSION } from '../graded-cache-key';
import { rawFromHtml } from '../screener/in-assemble';
import { sameCompanyNewer } from '../screener/in-build';

const fx = (f: string) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const card = JSON.parse(fx('zzz1441-bls-card.json'));
const H = ['Sep 2025', 'Dec 2025', 'Mar 2026', 'Jun 2026', 'Sep 2026'];
const page = (basis: string, sales: number[], n = 5) => ({ basis, q: { headers: H.slice(0, n), rows: Object.fromEntries(Object.entries({ Sales: sales, 'Operating Profit': [213, 210, 215, 225, 232], 'Net Profit': [186, 170, 180, 190, 202], 'EPS in Rs': [4.26, 3.9, 4.1, 4.3, 4.52] }).map(([k, v]) => [k, v.slice(0, n)])) } });
const regrade = (c: any) => regradeIndiaCard(c, GRADED_CACHE_VERSION);
const day = (...c: any[]) => ({ by_tier: { BLOCKBUSTER: c, STRONG: [], MIXED: [], AVOID: [] } });

test('a page boiled down by the real reader gives all four lines', () => {
  const q = rawFromHtml(fx('screener-company-kmew.html'), {}).T.q!; const h = q.headers.at(-1)!;
  assert.ok(Object.keys(q.rows).includes('Sales'));   // the label as printed
  const end = new Date(Date.UTC(+h.slice(4), ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(h.slice(0, 3)) + 1, 0)).toISOString();
  const g = groupQuarter({ q, basis: 'standalone' }, end)!;
  for (const v of [g.sales, g.op, g.pat, g.eps]) assert.equal(typeof v, 'number');
});
test('BLS on its stored page is corrected and counted', () => {
  const n = newCount();
  const r = repairDay(day(card, { ...card, ticker: 'NOPAGE' }, { ...card, ticker: 'OLD', grade_input: undefined }), new Map([['BLS', page('consolidated', [737, 760, 820, 880, 973])]]), regrade, n)!;
  assert.equal(r.cards[0].sales_yoy_pct, 32); assert.notEqual(r.changed[0].to, 'BLOCKBUSTER');
  assert.deepEqual([n.cards, n.fixed, n.noPage, n.noInput, n.failed.length], [3, 1, 1, 1, 0]);
});
test('parent figures while the group quarter is not out: capped once, with a note', () => {
  const refs = new Map([['BLS', page('consolidated', [737, 760, 820, 880, 973], 4)]]);
  const r = repairDay(day(card), refs, regrade)!;
  assert.equal(r.changed[0].to, 'MIXED'); assert.ok(r.cards[0].caveat_tags.includes(PARENT_ONLY_NOTE));
  assert.equal(repairDay(r.payload, refs, regrade), null);
  assert.equal(repairDay(r.payload, new Map([['BLS', page('consolidated', [737, 760, 820, 880, 973])]]), regrade)!.cards[0].sales_curr_cr, 973);
});
test('a half-year graded as a quarter gets the quarter, also from a parent-only page', () => {
  const row = { latest_quarter_end_iso: '2026-09-30', sales_curr_cr: 1853, sales_prev_cr: 1400 };
  const ref = page('standalone', [737, 760, 820, 880, 973]);
  assert.equal(basisVerdict(row, ref), 'HALF_YEAR');
  const f: any = withGroupFigures(row, ref)!; assert.equal(f.sales_curr_cr, 973); assert.equal(f.financials_source, 'screener-stored');
  assert.equal(basisVerdict({ ...row, sales_curr_cr: 1500 }, ref), 'UNKNOWN');
  assert.equal(basisVerdict({ ...row, sales_curr_cr: 973 }, ref), 'UNKNOWN');
});
test('a run that could judge nothing is not a success', () => {
  assert.equal(countOk({ ...newCount(), cards: 3990 }), false);
  assert.equal(countOk({ ...newCount(), cards: 3990, same: 2300, fixed: 40 }), true);
  assert.equal(countOk(newCount()), false);
});
test('the newer parent page is accepted with the labels as printed', () => {
  const raw = (h: string[], s: number[]) => ({ T: { q: { headers: h, rows: { Sales: s } } } }) as any;
  assert.equal(sameCompanyNewer(raw(['Mar 2026', 'Jun 2026'], [306, 361]), raw(['Jun 2026', 'Sep 2026'], [358, 407])), true);
});
