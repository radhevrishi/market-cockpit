import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CALC_GROUPS, groupOf, subFromQuery } from '../../app/(dashboard)/valuation-calc/groups';

const page = readFileSync(join(__dirname, '../../app/(dashboard)/valuation-calc/page.tsx'), 'utf8');

test('every sub-tab is rendered by the page exactly once, and ids are unique', () => {
  const ids = CALC_GROUPS.flatMap((g) => g.subs.map((s) => s.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(page, new RegExp(`sub === '${id}' &&`), `page renders ${id}`);
});

test('the old flat tabs all still exist (nothing lost in the regroup)', () => {
  for (const old of ['FAIR_VALUE', 'PE', 'PS', 'EV_EBITDA', 'REVERSE_DCF', 'ANALYTICS', 'LEARN']) assert.ok(groupOf(old as any).subs.some((s) => s.id === old));
  for (const more of ['DCF', 'PEG', 'PB', 'FCF_YIELD', 'SOTP', 'DDM']) assert.ok(groupOf(more as any));
});

test('address → sub-tab: lower case, dashes, the old MORE tab, junk ignored', () => {
  assert.equal(subFromQuery('?view=calc&calc=pe'), 'PE');
  assert.equal(subFromQuery('?calc=reverse-dcf'), 'REVERSE_DCF');
  assert.equal(subFromQuery('?calc=more'), 'DCF');
  assert.equal(subFromQuery('?calc=nope'), null);
  assert.equal(subFromQuery('?view=calc'), null);
  assert.equal(groupOf('GRID').id, 'decide');
});
