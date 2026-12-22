// zzz1414 — the two-year replay of the strong-close rule must read the same rule as Home's list, with no look-ahead
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUND_TRIP_COST, shVerdict, strongHistory, strongSummary, STRONG_HISTORY_VERSION, type StrongHistory } from '../screener/strong-history';
import { passesStrongClose, strongCloseFigures } from '../screener/strong-close';
import { techEntry, rowTvFields } from '../screener/pine';
import type { DailyBars } from '../screener/tech';
import { benchWeekly } from '../stage-analysis';
import { isTradingDay } from '../exchange-calendar';

/** A noisy uptrend, deterministic. */
function series(seed: number, n = 900): DailyBars {
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const b: DailyBars = { d: [], o: [], h: [], l: [], c: [], v: [] };
  let p = 50;
  for (let t = Date.UTC(2023, 4, 1); b.d.length < n; t += 864e5) {
    const iso = new Date(t).toISOString().slice(0, 10);
    if (!isTradingDay('US', iso)) continue;
    const o = p * (1 + (rnd() - 0.5) * 0.01), c = p * (1 + (rnd() - 0.47) * 0.08);
    b.d.push(iso); b.o.push(o); b.c.push(c); b.h.push(Math.max(o, c) * (1 + rnd() * 0.006)); b.l.push(Math.min(o, c) * (1 - rnd() * 0.02)); b.v.push(4e6 + rnd() * 1e6);
    p = c;
  }
  return b;
}
const cut = (b: DailyBars, n: number): DailyBars => ({ d: b.d.slice(0, n), o: b.o.slice(0, n), h: b.h.slice(0, n), l: b.l.slice(0, n), c: b.c.slice(0, n), v: b.v.slice(0, n) });
const day = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 864e5);

test('zzz1414 every case is a day the live rule would have listed, reading only data up to that day', () => {
  let seen = 0;
  for (const seed of [7, 21, 99, 1234]) {
    const b = series(seed);
    const idx = new Map(b.d.map((d, i) => [d, 100 + i * 0.05]));
    const wk = benchWeekly(b.d, b.d.map((d) => idx.get(d) as number));
    const got = strongHistory(b, 'US', idx, wk);
    for (const e of got.shE || []) {
      const i = b.d.findIndex((d) => day(d) === e[0]);
      const past = cut(b, i + 1);
      const entry = techEntry(past, null, false, wk, { market: 'US', now: new Date(`${b.d[i]}T23:30:00Z`) } as any);
      const row = { ...rowTvFields(entry as any, 'US'), ...strongCloseFigures(past, 'US'), sma50: entry.sma50 } as any;
      assert.ok(passesStrongClose(row, 'US'), `${seed} ${b.d[i]} ${JSON.stringify({ tw: row.twSt, p: row.ma30P, s: row.ma30S, adv: row['adv$'], dcr: row.dcr, chg: row.sesChg })}`);
      assert.equal(e[1] === 2, row.twSt === 2);
      seen++;
    }
    // no look-ahead: with the later bars cut off, the earlier cases are the same
    const early = strongHistory(cut(b, 800), 'US', idx, wk);
    const last = day(b.d[799]), first = day(b.d[900 - 504 + 25]);
    const keys = (h: StrongHistory) => (h.shB || []).map((c) => c[0]).filter((d) => d >= first && d <= last);
    assert.deepEqual(keys(early).filter((d) => keys(got).includes(d)), keys(got));
  }
  assert.ok(seen >= 10, `only ${seen} cases in the made-up series`);
});
test('zzz1414 result = next open to the close h sessions later, minus the index, minus costs; unfinished = null', () => {
  const b = series(7), idx = new Map(b.d.map((d, i) => [d, 100 * 1.0005 ** i]));
  const got = strongHistory(b, 'US', idx, null);
  for (const e of got.shE || []) {
    const i = b.d.findIndex((d) => day(d) === e[0]);
    [5, 20, 60].forEach((h, k) => {
      const v = e[2 + k];
      if (i + h >= b.c.length) { assert.equal(v, null); return; }
      const want = (b.c[i + h] / b.o[i + 1] - 1) * 100 - (1.0005 ** h - 1) * 100 - ROUND_TRIP_COST.US;
      assert.ok(Math.abs((v as number) - want) < 0.051, `${v} ${want}`);
    });
  }
  const days = (got.shE || []).map((e) => b.d.findIndex((d) => day(d) === e[0]));
  for (let k = 1; k < days.length; k++) assert.ok(days[k] - days[k - 1] > 20);
});
test('zzz1414 summary and wording never call a small or unstable gap a success', () => {
  const c = (n: number, median: number) => ({ n, days: 90, median, mean: median, beat: 50 });
  const h = (a: number, b: number) => [{ from: '', to: '', strong: c(200, a), ordinary: c(200, 0) }, { from: '', to: '', strong: c(200, b), ordinary: c(200, 0) }];
  assert.match(shVerdict(c(400, 3), c(400, 0), h(3, 3)), /did better/);
  assert.match(shVerdict(c(400, 3), c(400, 0), h(7, -1)), /did not lead/);
  assert.match(shVerdict(c(400, 1), c(400, 0), h(1, 1)), /did not lead/);
  assert.match(shVerdict(c(400, -4), c(400, 0), h(-4, -4)), /WORSE.*not as a reason to buy/);
  assert.match(shVerdict(c(50, 9), c(400, 0), []), /Too few/);
  const s = strongSummary('US', [{ shV: STRONG_HISTORY_VERSION, shE: [[20000, 2, 1, 2, null]], shB: [[20010, 1, 0, 0, 0]] }, { shV: 0, shE: [[1, 2, 9, 9, 9]] }], 2, 'x')!;
  assert.equal(s.read, 1); assert.equal(s.strong['20'].median, 2); assert.equal(s.strong['60'].n, 0);
  assert.equal(strongSummary('US', [], 0, 'x'), null);
});
