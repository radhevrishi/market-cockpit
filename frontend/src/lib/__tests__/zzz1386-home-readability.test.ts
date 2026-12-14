import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanFilingLine } from '../filing-text';
import { pickFiledRunway, isProceduralFiling } from '../home-long-runway';
import { cleanCatLine } from '../home-catalysts';
import { exitHomeLine } from '../exit-home';

test('filing boilerplate stripped: exchange intro, press-release wrapper, letter opening', () => {
  assert.equal(cleanFilingLine('HFCL Limited has informed the Exchange regarding a press release dated December 09, 2026, titled "HFCL Board Approves Demerger of EPC'), 'HFCL Board Approves Demerger of EPC');
  assert.equal(cleanFilingLine('As filed: “Clearance for Capacity Expansion Dear Sir/Madam, Pursuant to Regulation 30 of the SEBI (Listing Obligations and Disclosure Requirements) Regulations, 2015, we hereby inform you that the company has received environmental clearance'),
    'Clearance for Capacity Expansion — the company has received environmental clearance');
  assert.equal(cleanFilingLine('Talbros reported Q2 FY27 revenue up 23%'), 'Talbros reported Q2 FY27 revenue up 23%');
  assert.match(cleanCatLine('As filed: “Permanent Magnet Manufacturing Facility Dear Sir/Madam, Pursuant to Regulation 30 of the SEBI (LODR) Regulations, 2015, we wish to inform that the plant started'), /^Permanent Magnet Manufacturing Facility/);
  assert.doesNotMatch(cleanCatLine('As filed: “Permanent Magnet Manufacturing Facility Dear Sir/Madam, Pursuant to Regulation 30 of the SEBI (LODR) Regulations, 2015, x'), /Dear Sir|Pursuant/);
});

test('procedural filing loses to a substantive one of the same company, and is marked when alone', () => {
  const rows = [
    { symbol: 'AAA', at: '2026-12-10', kind: 'DEAL', title: 'Merger / scheme', text: 'Record Date for the Scheme of Amalgamation', url: null, importance: 2 },
    { symbol: 'AAA', at: '2026-11-01', kind: 'CAPACITY', title: 'Capacity / plant update', text: 'Commissioned new 40,000 TPA line', url: null, importance: 2 },
    { symbol: 'BBB', at: '2026-12-11', kind: 'DEAL', title: 'Demerger', text: 'Effective date of the demerger', url: null, importance: 2 },
  ];
  assert.ok(isProceduralFiling(rows[0]));
  const { rows: out } = pickFiledRunway(rows as any, () => 1000, () => null, new Set());
  const a = out.find((r) => r.ticker === 'AAA')!, b = out.find((r) => r.ticker === 'BBB')!;
  assert.equal(a.procedural, false); assert.match(a.event, /Commissioned/);
  assert.equal(b.procedural, true); assert.match(b.why, /Procedural step/);
  assert.equal(out[0].ticker, 'AAA');   // substantive ranks first
});

test('sell-rule line is short; the why is separate', () => {
  const r: any = { status: 'EXIT', ref: 'EMA200', refValue: 22, refPct: -27, level: 24, count: 3, exit: { date: '2026-10-12', level: 24 }, touchedAt: null,
    ema50: 18, ema200: 22, close: 16, at: '2026-12-11', extThresholdPct: 23.85, extended: false, young: false, live: null, liveAt: null };
  const x = exitHomeLine(r, (v) => (v == null ? '—' : `$${Math.round(v)}`));
  assert.ok(x.sub.length < 110, x.sub); assert.doesNotMatch(x.sub, /Rule line/); assert.match(x.why, /200-day/); assert.equal(x.whyNotable, false);
});
