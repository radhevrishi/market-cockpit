// zzz1473 — the Multibagger test with failed companies: a grade is called better or worse only when the whole likely range says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { headline, signed, stateOf, winners, type MpFile, type MpStat } from '../multibagger-proof';

const s = (o: Partial<MpStat>): MpStat => ({ n: 500, co: 300, bk: 1, half: 10, dbl: 10, x3: 3, x5: 1, med: 5, ex: 1, beat: 52, yrs: [5, 9], lo: -1, hi: 3, ...o });
const file: MpFile = JSON.parse(readFileSync(new URL('../../data/multibagger-proof.json', import.meta.url), 'utf8'));

test('a result counts only when the whole range is on one side of zero', () => {
  assert.equal(stateOf(s({ lo: 0.5, hi: 6 })), 'BETTER');
  assert.equal(stateOf(s({ lo: -8, hi: -0.5 })), 'WORSE');
  assert.equal(stateOf(s({ lo: -1, hi: 6 })), 'NONE');
  assert.equal(stateOf(s({ n: 60, lo: 2, hi: 9 })), 'FEW');
  assert.equal(stateOf(null), 'FEW');
  assert.equal(signed(-3.14), '−3.1');
});

test('the headline never praises the top grades without proof', () => {
  const f = structuredClone(file);
  f.us.h['3'].grades = { ...f.us.h['3'].grades, A: s({ lo: -2, hi: 9 }), 'B+': s({ lo: -1, hi: 2 }), B: s({ lo: -1, hi: 2 }), D: s({ lo: -9, hi: -4 }) };
  assert.match(headline(f), /useful warning\. No good grade proved/);
  f.us.h['3'].grades.D = s({ lo: -9, hi: 1 });
  assert.match(headline(f), /not a proven warning/);
  f.us.h['3'].grades['B+'] = s({ lo: 2, hi: 9 });
  assert.match(headline(f), /B\+ did better than the middle company, A\+ \/ A and B did not prove it/);
  assert.match(winners({ all: s({ x3: 6 }), A: s({ x3: 7 }), D: s({ lo: -9, hi: -2 }) }), /helps to avoid losers\. It does not find multibaggers/);
  assert.match(winners({ all: s({ x3: 6 }), A: s({ x3: 12 }) }), /held more companies that tripled/);
});

test('the stored result holds failed companies and is consistent', () => {
  const u = file.us;
  assert.ok(u.bankrupt > 100 && u.listed < u.companies);
  for (const h of ['1', '3', '5'] as const) {
    const all = u.h[h].grades.all!, sum = ['A', 'B+', 'B', 'C', 'D'].reduce((n, g) => n + (u.h[h].grades[g]?.n ?? 0), 0);
    assert.equal(sum, all.n);
    assert.ok(all.med < u.h[h].listed.all!.med, 'the middle result is lower once failed companies count');
    for (const g of Object.values(u.h[h].grades)) if (g?.lo != null) assert.ok(g.lo <= g.ex + 1e-9 && g.ex <= g.hi! + 1e-9);
  }
});

test('India: disappeared companies make the middle result lower', () => {
  for (const h of ['1', '3', '5'] as const) { const d = file.in!.h[h]; assert.ok(d.all.n > d.listed.n && d.all.med < d.listed.med && d.all.half > d.listed.half); }
});

test('zzz1480: the India grades hold companies that disappeared and add up', () => {
  const g = file.in!.g!;
  assert.ok(g.left > 50 && g.left < g.companies && g.agree.n > 100 && g.agree.near >= g.agree.same);
  for (const h of ['1', '3', '5'] as const) {
    const b = g.h[h], all = b.grades.all!;
    assert.equal(['A', 'B+', 'B', 'C', 'D'].reduce((n, k) => n + (b.grades[k]?.n ?? 0), 0), all.n);
    assert.ok(all.half > b.listed.all!.half, 'more large losses once the lost companies count');
  }
  const f = structuredClone(file), none = s({ lo: -9, hi: 1 }), y = f.in!.g!.h['3'];
  y.grades = { all: s({}), A: none, 'B+': none, B: none, C: none, D: none };
  y.loss = { good: 5.1, d: 10.3, lo: -8, hi: -2.6 };
  assert.match(headline(f, 'IN'), /no India grade proved better or worse results\. But B and better halved in value less often than D \(5% against 10%\)/);
  y.loss.hi = 1;
  assert.doesNotMatch(headline(f, 'IN'), /less often/);
  y.grades.D = s({ lo: -9, hi: -2 });
  assert.match(headline(f, 'IN'), /useful warning/);
  assert.doesNotMatch(winners({ all: s({ x3: 6 }), A: s({ x3: 6 }), D: none }), /avoid losers/);
});
