import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIpoCross, recoverIpoCross, ipoHistoryDays } from '../screener/ipo-cross-build';
import { ipoCrossScan, previousIpoSession } from '../screener/ipo-cross';
const d = ['2026-06-10', '2026-06-11', '2026-06-12', '2026-06-15'];
const c = [100, 90, 90, 120],
  v = [10, 10, 0, 10];
const bars = { d, c, v, o: c, h: c, l: c };
const raw = (patch: object = {}) => ({
  chart: {
    result: [
      {
        meta: { dataGranularity: '1d' },
        timestamp: d.map((x) => Date.parse(x + 'T14:00Z') / 1000),
        indicators: {
          quote: [{ open: c, close: c, high: c, low: c, volume: v, ...patch }],
        },
      },
    ],
  },
});
const check = (data: unknown, b = bars) =>
  recoverIpoCross(b, 'US', d[3], d[0], undefined, true, data).ipoCross!;
test('only real trades contribute to VWAP and supply the last close', () => {
  const r = check(raw());
  assert.equal(r.hit?.previous, d[1]);
  assert.equal(r.hit?.previousVwap, 95);
  assert.equal(r.hit?.vwap, 310 / 3);
  assert.equal(r.hit?.idleSessions, 1);
  const now = new Date('2026-06-15T23:00Z');
  const scan = () => ipoCrossScan([{ t: 'TEST', ipoCross: r }], 'US', now);
  assert.equal(scan().matched.length, 1);
  r.hit!.idleSessions = 0;
  assert.equal(scan().incomplete, 1);
  assert.equal(recoverIpoCross(bars, 'IN', d[3], d[0], undefined, true, raw()).ipoCross?.state, 'incomplete');
});
test('reject null, adjusted, missing, changed, nonflat and stale zero-turnover bars', () => {
  for (const data of [
    null,
    raw({ volume: [10, 10, null, 10] }),
    raw({ volume: [10, 10, 10, 10] }),
    raw({ high: [100, 90, 91, 120] }),
  ])
    assert.equal(check(data).state, 'incomplete');
  assert.equal(check(raw(), { ...bars, d: [d[0], d[1], '2026-06-13', d[3]] }).state, 'incomplete');
  assert.equal(check(raw(), { ...bars, v: [10, 10, 0, 0] }).state, 'incomplete');
  const move = [100, 90, 91, 120];
  assert.equal(
    check(raw({ open: move, close: move, high: move, low: move }), {
      ...bars,
      o: move,
      h: move,
      l: move,
      c: move,
    }).state,
    'incomplete',
  );
});
test('a listing indication alone is never the prior traded close', () => {
  const flat = [0, 0, 0, 10],
    price = [90, 90, 90, 120];
  const r = check(raw({ volume: flat, open: price, close: price, high: price, low: price }), {
    ...bars,
    v: flat,
    c: price,
    h: price,
    l: price,
    o: price,
  });
  assert.equal(r.state, 'checked');
  assert.equal(r.hit, undefined);
});
test('historical exchange closures and retry on pre-recovery cache only', () => {
  assert.equal(previousIpoSession('US', '2012-10-31'), '2012-10-26');
  assert.equal(previousIpoSession('US', '2001-09-17'), '2001-09-10');
  const anchor = '1999-02-01',
    cached = buildIpoCross(bars, 'IN', d[3], anchor, undefined, true);
  assert.equal(ipoHistoryDays('IN', d[3], 3650, { ...cached, ipoD: null }, anchor), 3650);
  delete cached.ipoCross!.reason;
  assert.ok(ipoHistoryDays('IN', d[3], 3650, { ...cached, ipoD: null }, anchor) > 3650);
});
test('a long historical freeze needs every unchanged session, missing turnover is not a zero', () => {
  const dates = ['2026-06-15'];
  while (dates[0] > '2026-03-02') dates.unshift(previousIpoSession('US', dates[0]));
  const prices = dates.map(() => 90);
  const volume: number[] = dates.map((_, i) => (i > 0 && i < 35 ? 0 : 10));
  const data = {
    d: dates,
    o: prices,
    h: prices,
    l: prices,
    c: prices,
    v: volume,
  };
  const source = {
    chart: {
      result: [
        {
          meta: { dataGranularity: '1d' },
          timestamp: dates.map((x) => Date.parse(x + 'T14:00Z') / 1000),
          indicators: {
            quote: [
              {
                open: prices,
                high: prices,
                low: prices,
                close: prices,
                volume: [...volume],
              },
            ],
          },
        },
      ],
    },
  };
  const replay = () => recoverIpoCross(data, 'US', d[3], dates[0], undefined, true, source).ipoCross!;
  assert.equal(replay().state, 'checked');
  assert.equal(replay().hit, undefined);
  source.chart.result[0].indicators.quote[0].volume[22] = 1;
  assert.equal(replay().state, 'incomplete');
});
test('a duplicate date cannot prove a no-trade session', () => {
  const source = raw();
  const dates = source.chart.result[0].timestamp;
  dates.push(dates[2]);
  assert.equal(check(source).state, 'incomplete');
});
