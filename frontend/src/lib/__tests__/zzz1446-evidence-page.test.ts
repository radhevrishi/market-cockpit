import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countLine, gradeOf, indiaQuarterEnd, kindsOf, newerResult, nextResults, scoresOf, type EvCompany, type EvFacts, type EvLive } from '../evidence-page';
import { classifyNse } from '../command-center/event-feed';

const co = (x: Partial<EvCompany> = {}): EvCompany => ({ n: 'Test Ltd', ind: 'Industrial', mc: 2000, px: 100, chg: 1, asOf: '2026-12-22', q: 'Sep 2026', earnD: null, revQ: 30, epsQ: 40, revT: 20, epsT: 25, opm: 15, roce: 20, de: 0.2, pe: 30, ps: 3, p3m: 5, p1y: 20, st: 2, wk: 6, health: 2, v50: 4, v200: 20, vHi: -3, adr: 3, adv: 10, acc: 'B', accS: 70, ...x });
const fr = (score: number | null, band: any) => ({ score, band, at: 'Mar 2026', checked: '12/12', warnings: [], notes: [], unread: [], note: score == null ? 'Banks and lenders are not scored.' : 'ok', ...(score == null ? { why: 'bank / lender' } : {}) }) as unknown as EvFacts['forensic'];
const facts = (x: Partial<EvFacts> = {}): EvFacts => ({ ok: true, market: 'IN', ticker: 'TEST', at: '2026-12-22T20:00:00Z', dataAt: null, co: co(), rs: 80, forensic: fr(85, 'STRONG'), buy: null, ai: null, mb: { at: null, grade: null, score: null }, rot: null, lists: [], board: [], grade: { tier: 'STRONG', q: 'Q2 FY27', fd: '2026-11-03', fig: true }, tg: null, pat: null, proof: { results: null, tg: null }, failed: [], ...x });
const done: EvLive = { events: [], guide: { lines: [], gap: null, now: 20 }, exit: null, lab: null };
const by = (f: EvFacts, l: EvLive = done) => Object.fromEntries(kindsOf(f, l).map((k) => [k.id, k]));

test('Indian quarter names are put on one calendar', () => {
  assert.equal(indiaQuarterEnd('Q2 FY27'), '2026-09'); assert.equal(indiaQuarterEnd('Q4 FY26'), '2026-03'); assert.equal(indiaQuarterEnd('Q3 FY2027'), '2026-12'); assert.equal(indiaQuarterEnd('Jun 2026'), '2026-06'); assert.equal(indiaQuarterEnd('Jun-26'), '2026-06'); assert.equal(indiaQuarterEnd(null), null);
});
test('a graded quarter that our figures do not have yet is said, the same quarter is not', () => {
  assert.match(newerResult(facts({ co: co({ q: 'Jun 2026' }) }))!, /end with Jun 2026.*Q2 FY27 was filed on 3 Nov 2026/); assert.equal(newerResult(facts()), null);
  assert.ok(newerResult(facts({ grade: null, co: co({ q: 'Jun 2026' }) }), { events: [{ id: '1', date: '2026-11-03', kind: 'RESULTS', title: 'x', source: 'NSE', grade: 'STRONG · Q2 FY27', importance: 3 }] }));
});
test('six kinds of evidence, each once, and the count adds up', () => {
  const k = kindsOf(facts(), done); assert.deepEqual(k.map((x) => x.id), ['results', 'guidance', 'event', 'price', 'health', 'value']);
  assert.equal(countLine(k), '3 of 6 kinds of evidence speak for it, 0 against, 1 mixed, 2 not known.');
  assert.equal(countLine(kindsOf(facts(), {})), 'Still reading some sources.');
});
test('missing is never good or bad', () => {
  const k = by(facts({ co: null, rs: null, grade: null, forensic: fr(null, null) }));
  for (const x of Object.values(k)) assert.equal(x.state, 'unknown', x.id);
  const broken = by(facts(), { events: null, guide: null }); assert.equal(broken.guidance.state, 'unknown'); assert.match(broken.guidance.text, /could not be read/); assert.match(broken.event.text, /could not be read/);
});
test('guidance: the board decides first; a figure with a warning is not used; pace decides without a move', () => {
  const row = { d: '2026-11-05', kind: 'CUT', word: 'Cut', change: 'Sales FY27: +20% → +12%', score: 40, react: -6, text: null, url: null, src: 'x' };
  assert.equal(by(facts({ board: [row] })).guidance.state, 'against'); assert.equal(by(facts({ board: [{ ...row, d: '2026-05-01' }] })).guidance.state, 'unknown');
  const l = { metric: 'REVENUE', period: 'FY27', text: '+80%', move: 'MAINTAINED', date: '2026-09-21', check: null as string | null };
  assert.equal(by(facts(), { ...done, guide: { lines: [l], gap: 26, now: 54 } }).guidance.state, 'for'); assert.equal(by(facts(), { ...done, guide: { lines: [{ ...l, check: 'one segment' }], gap: null, now: 54 } }).guidance.state, 'unknown');
});
test('events: results and guidance do not count twice, old ones not at all, good and bad together are mixed', () => {
  const e = (kind: string, tone: string | null, date = '2026-12-01') => ({ id: kind + date + tone, date, kind, title: kind, source: 'NSE', tone, importance: 2 });
  assert.equal(by(facts(), { ...done, events: [e('RESULTS', 'pos'), e('GUIDANCE', 'pos')] }).event.state, 'unknown'); assert.equal(by(facts(), { ...done, events: [e('ORDER', 'pos', '2026-01-10')] }).event.state, 'unknown');
  assert.equal(by(facts(), { ...done, events: [e('ORDER', 'pos')] }).event.state, 'for'); assert.equal(by(facts(), { ...done, events: [e('ORDER', 'pos'), e('LEGAL', 'neg')] }).event.state, 'mixed');
});
test('price, health and what is already paid for', () => {
  assert.equal(by(facts({ co: co({ st: 4 }) })).price.state, 'against'); assert.equal(by(facts({ rs: 50 })).price.state, 'mixed'); assert.equal(by(facts({ co: co({ health: 0 }) })).price.state, 'mixed');
  assert.equal(by(facts({ forensic: fr(30, 'DANGER') })).health.state, 'against'); assert.equal(by(facts({ forensic: fr(72, 'OK') })).health.state, 'mixed', 'some warning signs');
  assert.equal(by(facts({ co: co({ pe: 170 }) })).value.state, 'against'); assert.equal(by(facts()).value.state, 'mixed', 'a normal valuation is never called good');
});
test('US grade comes from the filing feed; the newer of two wins', () => {
  const ev = [{ id: '1', date: '2026-11-06', kind: 'RESULTS', title: 'x', source: 'SEC', grade: 'AVOID · Q3 FY26', importance: 3 }];
  assert.deepEqual(gradeOf(facts({ market: 'US', grade: null }), { events: ev }), { tier: 'AVOID', q: 'Q3 FY26', fd: '2026-11-06' }); assert.equal(gradeOf(facts(), {})!.tier, 'STRONG');
});
test('scores: each says if it helped, none is called proven without a test, a missing grade is explained', () => {
  const s = scoresOf(facts({ buy: { score: 80, grade: 'A', verdict: 'Good', plus: [], minus: [], cap: null, entry: '' }, mb: { at: '2026-12-22', grade: null, score: null }, proof: { results: { n: 4377, from: null, to: null, by: { STRONG: -1.8 } }, tg: null } }), done), m = Object.fromEntries(s.map((x) => [x.id, x]));
  assert.equal(m.result.proof, 'no'); assert.match(m.result.proofText, /−1\.8 points.*4,377/); assert.equal(m.buy.proof, 'yes'); assert.equal(m.mb.value, 'Not on the list'); assert.match(m.mb.detail!, /None of the screens/);
  assert.equal(scoresOf(facts({ market: 'US', buy: { score: 80, grade: 'A', verdict: '', plus: [], minus: [], cap: null, entry: '' } }), done).find((x) => x.id === 'buy')!.proof, 'no');
  for (const x of s) assert.ok(x.proofText.length > 10 && x.href.startsWith('/'), x.id);
});
test('the next results date is an estimate and only when it is near', () => {
  assert.deepEqual(nextResults('2026-11-03', '2026-12-22'), { date: '2027-02-02', days: 42 }); assert.equal(nextResults('2026-05-03', '2026-12-22'), null); assert.equal(nextResults(null, '2026-12-22'), null);
});
test('the company page shows the evidence first and keeps the old checklist', () => {
  const p = readFileSync('src/app/(dashboard)/stock-sheet/page.tsx', 'utf8'); assert.ok(p.indexOf('<EvidencePage') > 0 && p.indexOf('<EvidencePage') < p.indexOf('SECTIONS.map')); assert.match(p, /DECISION MEMO/); assert.match(p, /handleSave/);
});

test('a change the Raise board cannot confirm is not stated as raised or lowered', () => {
  const l = { metric: 'REVENUE', period: 'FY26-30', text: '+22.1% a year', move: 'LOWERED', date: '2026-10-27', check: null, before: '₹18,000–19,000 Cr' };
  const row = (kind: string) => ({ d: '2026-10-27', kind, word: kind === 'CUT' ? 'Cut' : 'To check', change: 'Sales FY30: a → b', score: null, react: null, text: null, url: null, src: 'call' });
  const live = { ...done, guide: { lines: [l], gap: null, now: null } };
  const g = by(facts({ board: [row('UNSURE')] }), live).guidance; assert.equal(g.state, 'mixed'); assert.match(g.text, /not certain/); assert.doesNotMatch(g.text, /Lowered/);
  assert.equal(by(facts({ board: [row('CUT')] }), live).guidance.state, 'against'); assert.equal(by(facts(), live).guidance.state, 'against');
});
test('buying shares of its own subsidiary is not a fund raise', () => {
  const k = (t: string) => classifyNse('General Updates', t);
  assert.equal(k('approved an investment in the equity shares of its wholly-owned subsidiary, namely, M/s Star Private Limited, by way of rights issue').title, 'Money put into its own subsidiary');
  assert.equal(k('approved the following: A. Investment in Sky Souk Jewellery Trading L.L.C., Wholly Owned Subsidiary B. Subscription to').kind, 'DEAL');
  assert.equal(k('regarding the proposed investment by the Company in the equity shares of M/s Prithvi Private Limited (formerly known as Purvi (India) Private Limited) ( Prithvi ), wholly owned subsidiary of the Company, for an amoun').kind, 'DEAL');
  assert.match(readFileSync('src/lib/command-center/filing-archive.ts', 'utf8'), /FUNDRAISE' && .\^Money put into its own subsidiary/);
  assert.equal(k('approved the rights issue of equity shares of the Company').kind, 'FUNDRAISE'); assert.equal(k('approved a QIP to fund investment in its wholly owned subsidiary').kind, 'FUNDRAISE');
});
