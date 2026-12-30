// zzz1503c — points left after the review of Multibagger Bets on 30 Dec 2026
import test from 'node:test';
import assert from 'node:assert/strict';
import { signalOn, type DayBar } from '../bets-chart';
import { catOf } from '../bets-catalyst';

const bars = (last: Partial<DayBar>): DayBar[] => {
  const out: DayBar[] = []; let day = Date.parse('2026-06-01');
  while (out.length < 120) { const x = new Date(day); day += 86_400_000; if (x.getUTCDay() % 6 === 0) continue; const c = 100 + out.length * 0.2; out.push({ d: x.toISOString().slice(0, 10), o: c - 0.3, h: c + 1, l: c - 1, c, v: 1000 }); }
  out[119] = { ...out[119], ...last }; return out;
};
test('a retest day on thin volume with a weak close is no confirmation', () => {
  const s = signalOn(bars({ o: 123, h: 126, l: 122, c: 123, v: 400 }), 119, 'US', false);
  assert.equal(s.ok, false);
  assert.ok(s.miss.some((x) => /0\.4 times average/.test(x)) && s.miss.some((x) => /lower half/.test(x)));
});
test('a retest day with average volume and a firm close has neither fault', () => {
  const s = signalOn(bars({ o: 123, h: 126, l: 122, c: 125.5, v: 1200 }), 119, 'US', false);
  assert.ok(!s.miss.some((x) => /times average|lower half/.test(x)));
});
test('land for a proposed plant and nearly finished spending are catalysts still to come', () => {
  const at = Date.parse('2026-12-30'), of = (text: string) => catOf({ text, d: '2026-11-16', src: 'company papers', url: null, own: true }, 'IN', 620, 3683, at);
  const land = of('We have also taken a significant step towards our next phase of growth with the acquisition of four acres of land for our proposed Unit 7 manufacturing facility.');
  const capex = of('As of now, INR140 crore- INR150 crores capex, which we had planned to do before completing FY27, we are almost through with it.');
  assert.equal(land?.k, 'PLANT'); assert.equal(land?.done, false);
  assert.equal(capex?.k, 'PLANT'); assert.equal(capex?.done, false);
});
test('a bracket glued to the next word gets its space', () => {
  const c = catOf({ text: 'Received Brazilian GMP (ANVISA)certification at Bhayla plant OSD & Hormone in Oct-26', d: '2026-11-01', src: 'investor presentation', url: null, own: true }, 'IN', null, null, Date.parse('2026-12-30'));
  assert.match(c!.t, /\(ANVISA\) certification/);
});
