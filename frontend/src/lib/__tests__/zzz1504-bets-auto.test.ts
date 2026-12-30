// zzz1504 — Multibagger Bets runs by itself: prices of the last close, postponed plans, notices, and the daily AI review that never pays twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { riskBlock } from '../bets-risk';
import { atClose, falls } from '../bets';
import { catOf, catsOf, catStand, datePassed, goalOf, newestOf, putOff, type Raw } from '../bets-catalyst';
import { autoDue } from '../bets-overall-server';
import { OVERALL_V } from '../bets-overall';
import { APP_JOBS } from '../app-scheduler';
import { JOB_WORDS } from '../job-words';

const NOW = Date.UTC(2026, 11, 30), raw = (text: string, d: string, src = 'NSE filing'): Raw => ({ text, d, src, url: 'https://x.in/a', own: true });
const one = (r: Raw) => catOf(r, 'IN', 1000, 2000, NOW);

test('the row takes price, market value and multiples of the close the chart was read at', () => {
  const r = atClose({ px: 100, chg: 1, mc: 2000, pe: 40, ps: 2 }, 105, 100);
  assert.deepEqual([r.px, r.chg, r.mc, r.pe, r.ps], [105, 5, 2100, 42, 2.1]);
  // a split is not a price move, and a missing price changes nothing
  assert.equal(atClose({ px: 100, mc: 2000 }, 20, 101).mc, 2000);
  assert.equal(atClose({ px: null, mc: 2000 } as any, 20, 101).mc, 2000);
  assert.equal(atClose({ px: 100, pe: null } as any, 105, 100).pe, null);
});
test('a second five-year figure is only given when it says something else', () => {
  assert.equal(falls({ same: 5.4, stress: 5.3 }, 25.4), false); assert.equal(falls({ same: 5.4, stress: 3.1 }, 43), true); assert.equal(falls({ same: 5, stress: 5 }, 18), false);
  assert.match(riskBlock({ entry: { trigger: 100, stop: 81.2, to: 103 } } as never) ?? '', /18.8% exceeds the 8% limit/); assert.equal(riskBlock({ entry: { trigger: 100, stop: 92, to: 103 } } as never), null);
});
test('a plan that a newer filing puts off is shown as put off, not as still to come', () => {
  const list = [raw("Inauguration of QMPL's NdFeB magnet facility at Vasai rescheduled from Dec 8 to Dec 21, 2026", '2026-12-05'), raw("Quantum Magnetics' NdFeB magnet facility inauguration at Vasai deferred from Dec 21; new date pending", '2026-12-19')];
  const c = catsOf(putOff(list.map(one), list), NOW);
  assert.equal(c.length, 1); assert.equal(catStand(c[0]), 'Put off by the company'); assert.equal(c[0].d, '2026-12-19');
  // without the second filing its own date has passed
  assert.equal(catStand(one(list[0])!), 'Its date has passed, no confirmation found');
  // another project is not touched
  const other = raw('Commissioning of the solar cell line at Jaipur deferred; new date pending', '2026-12-19');
  assert.notEqual(putOff([one(list[0])], [other])[0]!.wait, 'late');
});
test('a date counts as passed only when it is written out and over', () => {
  const x = { d: '2026-11-01', src: 'NSE filing' };
  assert.equal(datePassed('New line to start by December 2026', x, 'IN', NOW), false);
  assert.equal(datePassed('New line to start in Q2 FY27', { ...x, d: '2026-08-01' }, 'IN', NOW), true);
  assert.equal(datePassed('First phase by November 2026, second phase by March 2027', x, 'IN', NOW), false);
  assert.equal(datePassed('New line to start next year', x, 'IN', NOW), false);
});
test('Kwality is nearly finished; an appointment is no new capacity; a started phase is one', () => {
  const k = one(raw('₹140 crore- ₹150 crores capex, which we had planned to do before completing FY27, we are almost through with it', '2026-11-16', 'earnings call'));
  assert.equal(catStand(k!), 'Nearly finished');
  assert.equal(one(raw('Appointment Of An Additional Director In The Capacity Of Non-Executive And Non-Independent Director', '2026-12-11')), null);
  const p = one(raw('The first phase of 10 tonnes of knitting capacity has already started its operation.', '2026-11-01', 'earnings call'));
  assert.equal(p?.k, 'PLANT'); assert.equal(p?.done, true); assert.equal(p?.told, true);
});
test('a goal is shown as the goal of the company and starts at its sentence', () => {
  const g = goalOf([raw('Single-source, major supplier to many OEMs Robust Business Visibility Alkopsegment alone expects revenue of 95 Cr by FY27 (from 40 Cr now) which includes 25-30 crore revenue from 38 parts developed and tested.', '2026-11-01', 'investor presentation')], 'IN');
  assert.match(g!.t, /^Alkopsegment alone expects revenue of 95 Cr by FY27/);
  assert.equal(goalOf([raw('The industry is expected to grow 12% by FY30 in revenue terms across the country.', '2026-11-01', 'investor presentation')], 'IN'), null);
});
test('the newest event with a size is found beside an older and larger one', () => {
  const c = catsOf([one(raw('Received order worth ₹300 crore from a data center customer', '2026-10-20')), one(raw('Received a mandate worth ₹150 crore from an overseas customer', '2026-12-23'))], NOW);
  assert.equal(newestOf(c)?.d, '2026-12-23');
});
test('the daily AI review: once per session, two tries at most, never for the same list', () => {
  const last = { v: OVERALL_V, session: '2026-12-29' };
  assert.equal(autoDue('2026-12-30', last, null), 'run'); assert.equal(autoDue('2026-12-29', last, null), 'done'); assert.equal(autoDue(null, last, null), 'done');
  assert.equal(autoDue('2026-12-30', last, { s: '2026-12-30', n: 1 }), 'run'); assert.equal(autoDue('2026-12-30', last, { s: '2026-12-30', n: 2 }), 'tried'); assert.equal(autoDue('2026-12-31', last, { s: '2026-12-30', n: 2 }), 'run');
  for (const n of ['bets-review-in', 'bets-review-us']) { assert.ok(APP_JOBS.some((j) => j.name === n)); assert.equal(JOB_WORDS[n].ai, true); assert.ok(!JOB_WORDS[n].fixed); }
});
