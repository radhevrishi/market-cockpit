import test from 'node:test';
import assert from 'node:assert/strict';
import { focusException } from '../gu-focus-audit';

test('only specific historical multi-year claims are held for review', () => {
  for (const [ticker, date, metric, period, rate] of [
    ['SKYGOLD','2026-10-27','PAT','FY26-30',35.3],
    ['STLTECH','2026-10-27','REVENUE','FY26–FY29',40.9],
    ['INDSWFTLAB','2026-08-20','PAT','FY2026 to FY2030',46.9],
    ['TIERAMET','2026-12-11','REVENUE','FY26-FY30',49.5],
  ] as const) {
    const e = focusException('IN',ticker,date,metric,period,rate);
    assert.ok(e?.reason && e.url.startsWith('https://'));
    assert.deepEqual(focusException('IN',ticker,date+'T16:20:00.000Z',metric,period,rate),e);
    assert.equal(focusException('US',ticker,date,metric,period,rate),null);
    assert.equal(focusException('IN',ticker,'2027-01-03',metric,period,rate),null);
    assert.equal(focusException('IN',ticker,date,metric,'FY27',rate),null);
    assert.equal(focusException('IN',ticker,date,'EPS',period,rate),null);
    assert.equal(focusException('IN',ticker,date,metric,period,rate+0.1),null);
    assert.equal(focusException('IN',ticker,date,metric,period,NaN),null);
  }
});
test('leave verified ranges and corrected calculations eligible for the usual checks',()=>{
  assert.equal(focusException('IN','LOTUSDEV','2026-10-19','PAT','FY27',57.5),null);
  assert.equal(focusException('IN','SUNRAKSHAK','2026-11-19','REVENUE','FY25-FY29',32.5),null);
  assert.equal(focusException('IN','TIERAMET','2026-12-11','REVENUE','FY26-30',20.5),null);
  assert.equal(focusException('IN','STLTECH','2026-10-27','REVENUE','FY26-29',61.5),null);
});

test('exact Sky Gold AI end-year alias, no spillover into later guidance',()=>{
  assert.ok(focusException('IN','SKYGOLD','2026-10-27','PAT','FY2030',35.3));
  assert.equal(focusException('IN','SKYGOLD','2027-01-03','PAT','FY2030',35.3),null);
  assert.equal(focusException('IN','STLTECH','2026-10-27','REVENUE','FY29',61.5),null);
});
