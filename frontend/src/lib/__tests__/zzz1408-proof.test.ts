import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenTI, screenSD, runAll, figs, guardResult, screenEPS, type AsInput } from '../ai-screeners/core';
import { catSize, catTypeOf } from '../home-catalysts';
import { classifyNse } from '../command-center/event-feed';
import { catTone, isCatalystLine } from '../command-center/company-brief';
import { isProtectedApi } from '../site-auth';

const base: AsInput = { m: 'IN', t: 'X', n: 'X', ind: 'Castings', rs: 90, held: false, rejected: false, evidence: [], r: { t: 'X', mc: 3000, px: 100, avgVol30: 500_000, revQYoY: 12, revAYoY: 11, opmTTM: 10, opmFY: 10, roceFY: 20, roceTTM: 20, roceP: 26 } };
const ti = (...lines: string[]) => screenTI({ ...base, evidence: lines.map((line) => ({ family: 'RADAR', tool: 'Concall / presentation', line, date: '2026-11-01' })) });
const tr = (r: ReturnType<typeof ti>) => r.checks.find((c) => c.id === 'tr')!.why;

test('sentences that fooled the old ladder no longer prove a stage', () => {
  assert.ok((ti('In FY26, exports were impacted by slowdown in the U.S.').stage ?? 0) < 3);
  assert.doesNotMatch(tr(ti('In FY26, exports were impacted by slowdown in the U.S.')), /Export/);
  assert.ok((ti('The Securities and Exchange Commission declared the registration effective.').stage ?? 0) < 3);
  assert.ok((ti('Our sensors acquire, store and transmit data.').stage ?? 0) < 2);
  assert.ok((ti('Acquisition-related costs were $3 million.').stage ?? 0) < 2);
  assert.ok((ti('Capacity expansion will support growth in the coming years.').stage ?? 0) < 3);
  assert.ok((ti('India would need double the capacity required today.').stage ?? 0) < 3);
  assert.ok((ti('The new plant should be ramped up by March 2029.').stage ?? 0) < 3);
  assert.doesNotMatch(tr(ti('We have a diversified business model.')), /TAM/);
  assert.doesNotMatch(tr(ti('Benefits of the product mix are yet to translate into margins.')), /mix/);
  assert.equal(tr(ti()), 'none found');   // RS 90 alone is no longer "Consolidation winner"
});
test('real statements still count', () => {
  assert.equal(ti('We have commissioned our newly built foil facility at Pune.').stage, 3);
  assert.ok(tr(ti('We have doubled our capacity or plan to add more.')).includes('Capacity'));
  assert.equal(ti('Commercial production has commenced at the new line.').stage, 6);
  assert.equal(ti('We received USFDA approval for the injectable.').stage, 4);
  const inox = ti('We won a contract worth ₹300 Cr for LNG tanks.', 'We have secured repeat orders from the same customer.');
  assert.equal(inox.stage, 9);
  assert.match(tr(ti('Export revenue grew 40% in the quarter.')), /Export/);
  assert.match(tr(ti('The company acquired 100% of ABC Ltd, a business which makes valves.')), /Acquisition/);
  assert.match(tr(ti('We continue gaining market share in the segment.')), /Consolidation/);
});
test('live follow-ups: U.S. is not a sentence end; production of a named part counts', () => {
  assert.equal(ti('We secured repeat orders from the U.S. customer.', 'We won orders worth ₹50 crore.').stage, 9);
  assert.equal(ti('Commercial production of our extruded axle beam has commenced.').stage, 6);
  assert.ok((ti('These initiatives are aimed at new plant commissioned capacity.').stage ?? 0) < 3);
});
test('stage 10 needs a first round before it', () => {
  assert.equal(ti('We expanded our capacity to 40,000 tonnes.').stage, 3);
  assert.equal(ti('The first plant was commissioned in 2024.', 'Orders worth ₹200 Cr were received.', 'We doubled our capacity in October.').stage, 10);
});
test('India ROCE is compared with the year before, so a fall is seen', () => {
  assert.equal(figs(base).roceF, 26);
  const sd = screenSD({ ...base, r: { ...base.r, revAYoY: 4, revTTMYoY: 3 } });
  assert.match(sd.headline, /^SELL/);
  assert.equal(figs({ ...base, r: { ...base.r, roceP: null } }).roceF, null);
});
test('downtrend and near-zero-base names are never a pass', () => {
  const r = { ...base.r, twSt: 4 };
  const g = guardResult({ ...base, r }, { ...screenEPS({ ...base, r }), verdict: 'BUILD', pass: true, score: 90 });
  assert.equal(g.pass, false); assert.equal(g.verdict, 'WATCH'); assert.ok(g.score <= 55);
  const row = runAll({ ...base, r: { ...base.r, revQYoY: 8426 } })!;
  assert.equal(row.passes.length, 0);
});
test('guidance raise in points is not the old rate; board approval of results is not an approval', () => {
  assert.equal(catSize('GUIDANCE', { family: 'GUIDANCE', line: 'FY27 revenue growth guidance raised 25% → 30% (+5.0 pts)' })!.text, 'raise of +5 pts');
  assert.equal(catSize('GUIDANCE', { family: 'GUIDANCE', line: 'Revenue guidance raised (+12%)' })!.text, 'raise of +12%');
  assert.equal(catTypeOf({ family: 'EVENT', line: 'Board approved the audited financial results' }), null);
  assert.equal(catTypeOf({ family: 'EVENT', line: 'USFDA approval received for tablets' }), 'APPROVAL');
  assert.equal(catTypeOf({ family: 'RADAR', tool: 'Next PGEL', line: 'Next PGEL score 62' }), null);
});
test('exchange query and results press release are classified right', () => {
  assert.notEqual(classifyNse('Clarification - Financial Results', 'The Exchange has sought clarification with respect to financial results').kind, 'RESULTS');
  assert.equal(classifyNse('Press Release', 'Talbros reports Q2 FY27 revenue up 23% and EBITDA of ₹45 crore; orders worth ₹400 crore').kind, 'RESULTS');
  assert.equal(classifyNse('', 'The Exchange has sought clarification from Nelcast Limited for the quarter ended 30-Sep-2026 with respect to Regulation 33 of the SEBI rules').importance, 0);
  assert.equal(classifyNse('Press Release', 'Azad bags order worth ₹400 crore').kind, 'ORDER');
  assert.equal(classifyNse('Outcome of Board Meeting', 'submitted unaudited financial results for the quarter').kind, 'RESULTS');
});
test('brief colour and catalyst lines', () => {
  const e = (x: any) => ({ id: '1', date: '2026-12-01', title: 't', source: 'NSE', importance: 2, ...x });
  assert.equal(catTone([e({ kind: 'RESULTS', grade: 'MIXED · Q2' })]), undefined);
  assert.equal(catTone([e({ kind: 'RESULTS', grade: 'AVOID · Q2' })]), 'neg');
  assert.equal(catTone([e({ kind: 'FUNDRAISE', tone: 'pos' })]), undefined);
  assert.equal(isCatalystLine('Expect tractor demand to slow down which is off set by strong exports', 'RADAR'), false);
  assert.equal(isCatalystLine('So -- but overall we have completed the work', 'RADAR'), false);
  assert.equal(isCatalystLine('We have commissioned the Gudur moulding line.', 'RADAR'), true);
});
test('AI screeners API needs a login', () => { assert.ok(isProtectedApi('/api/v1/ai-screeners')); assert.ok(isProtectedApi('/api/v1/ai-screeners/research')); });

test('review cases: plans are not done, finished orders are kept, regulator trouble is not a pass', () => {
  for (const l of ['Plant to be commissioned in Q1 FY28.', 'New plant commissioned by FY28.', 'Commercial production is expected to start in Q2.', 'Supply agreement expected to be signed soon.', 'USFDA issued a warning letter for the unit.', 'USFDA audit is pending.', 'Received Form 483 with 5 observations from USFDA.', 'Received approval of shareholders for reappointment.', 'Received in-principle approval from BSE for listing.'])
    assert.ok((ti(l).stage ?? 0) < 3, l);
  for (const l of ['Received order worth Rs 450 crore, to be executed by March 2028.', 'The company has bagged orders worth ₹120 crore which will be executed by FY28.', 'We secured a contract worth ₹90 crore expected to be delivered in two years.']) assert.equal(ti(l).stage, 5, l);
  assert.equal(ti('Despite weak demand, we commissioned the new line.').stage, 3);
  assert.equal(ti('Received USFDA approval for metoprolol tablets.').stage, 4);
  assert.equal(ti('The facility received an EIR from USFDA with zero observations.').stage, 4);
  assert.match(tr(ti('Net debt declined and the company is now debt free.')), /Debt/);
  assert.equal(catSize('GUIDANCE', { family: 'GUIDANCE', line: 'EBITDA margin 18% to 20%' }), null);
});
test('review cases: filings that quote a quarter are not results', () => {
  assert.equal(classifyNse('Bagging/Receiving of orders/contracts', 'Receipt of order worth Rs 300 crore; to be executed in Q4 FY28, about 20% of annual sales').kind, 'ORDER');
  assert.notEqual(classifyNse('Credit Rating', 'CRISIL has upgraded the rating; Q2 FY27 revenue up 20%').kind, 'RESULTS');
  assert.notEqual(classifyNse('Acquisition', 'acquired 60% of ABC, which had revenue of Rs 120 crore in the quarter').kind, 'RESULTS');
  assert.notEqual(classifyNse('Press Release', 'New plant commissioned in Q3, to add revenue of Rs 200 crore').kind, 'RESULTS');
});
