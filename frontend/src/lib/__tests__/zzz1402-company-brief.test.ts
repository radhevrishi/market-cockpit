import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyBrief, shortAbout } from '../command-center/company-brief';

const ti: any = { id: 'TI', score: 62, pass: true, verdict: 'ADD', stage: 5, missing: ['FCF positive'], headline: '',
  checks: [{ id: 'stage', label: '', state: 'pass', why: 'stage 5 · Capacity being used' }, { id: 'tr', label: '', state: 'pass', why: 'New product line, Mix shift, Export growth' },
    { id: 'evid', label: '', state: 'pass', why: '7 of 11 — orders; margins' }, { id: 'v-rev', label: '', state: 'pass', why: '' }, { id: 'v-cash', label: '', state: 'fail', why: '' }] };

test('shortAbout keeps the first sentences within the limit', () => {
  const s = shortAbout('Acme makes valves for refineries. It sells in 40 countries. It was founded in 1950 in Pune and has many plants across India and abroad.', 80)!;
  assert.ok(s.length <= 80); assert.ok(s.startsWith('Acme makes valves'));
});

test('five lines: about, catalysts (routine left out), ladder, transformations, score', () => {
  const lines = companyBrief({ name: 'Acme', industry: 'Industrial valves', about: 'Acme makes valves for refineries.', today: '2026-12-21', passes: ['TI', 'EM'], evidence: [], ti,
    events: [
      { id: '1', date: '2026-12-10', kind: 'ORDER', title: 'Order worth ₹120 Cr from BHEL', source: 'NSE', importance: 3, tone: 'pos' },
      { id: '2', date: '2026-12-12', kind: 'MEETING', title: 'Analyst meet', source: 'NSE', importance: 2 },
      { id: '3', date: '2025-01-01', kind: 'DEAL', title: 'Old deal', source: 'NSE', importance: 3 },
    ] });
  assert.equal(lines.length, 5);
  assert.match(lines[1].text, /Order 10 Dec: Order worth ₹120 Cr from BHEL/);
  assert.doesNotMatch(lines[1].text, /Analyst meet|Old deal/);
  assert.match(lines[2].text, /stage 5 .* sweet spot/);
  assert.match(lines[3].text, /3 showing: New product line, Mix shift, Export growth/);
  assert.match(lines[4].text, /Score 62\/100 · good proof · evidence 7 of 11 · numbers 1\/5 pass · also passes: Earnings momentum/);
});

test('no screener read: says so instead of guessing', () => {
  const lines = companyBrief({ name: 'Bank X', industry: 'Private Sector Bank', about: null, today: '2026-12-21', events: [], ti: null, passes: [], evidence: [], lender: true });
  assert.equal(lines.length, 3);
  assert.match(lines[0].text, /no business description/);
  assert.match(lines[2].text, /not scored for lenders/);
});

test('clip cuts at a word end', async () => {
  const { clip } = await import('../command-center/company-brief');
  assert.equal(clip('Talbros reported revenue up 23% and secured orders (more text here)', 50), 'Talbros reported revenue up 23% and secured orders…');
  assert.equal(clip('short', 50), 'short');
});

test('zzz1405 briefEvidence: business-change text becomes TI evidence; routine filings do not', async () => {
  const { briefEvidence } = await import('../command-center/company-brief');
  const ev = briefEvidence([
    { id: 'a', date: '2026-11-12', kind: 'RESULTS', title: 'Results graded', grade: 'STRONG · Q2 FY27', importance: 3, tone: null, source: 'graded' } as any,
    { id: 'b', date: '2026-10-01', kind: 'ORDER', title: 'Order received from railways', importance: 2, tone: 'pos', source: 'nse' } as any,
  ], { radar: ['We commissioned the new 20,000 tonne foundry line and utilisation is now 78%'], filings: ['Closure of trading window', 'Commissioning of new moulding line at Gudur plant'],
    orders: 1, guides: [{ date: '2026-11-13', line: 'REVENUE FY27: 15% growth' }], raised: null, cut: null, capex: [], headlines: [] }, '2026-12-21');
  const fam = ev.map((e) => e.family);
  assert.ok(fam.includes('EARNINGS') && fam.includes('RADAR') && fam.includes('GUIDANCE') && fam.includes('EVENT'));
  assert.ok(!ev.some((e) => /trading window/i.test(e.line)));
});
