import test from 'node:test';
import assert from 'node:assert/strict';
import { shareSeries } from '../capex/auto-rows';
import { bestHeadline, backsKind, isGarbled, stripFilingBoilerplate } from '../transformational/core';

  const ax = ['2022-03-31', '2023-03-31', '2024-03-31', '2025-03-31'];
test('bonus issue (equity up, reserves down by as much) is not dilution', () => {
    const s = shareSeries(ax, [10, 12, 14, 16], [1, 1.2, 0.7, 0.8], [10, 10, 20, 20], [100, 120, 110, 130]);
    assert.ok(Math.abs(s[3]! - 20) < 1e-6);
    assert.ok(Math.abs(s[0]! - 20) < 1e-6);   // same count all along
  });
test('a real share issue shows as dilution', () => {
    const s = shareSeries(ax, [10, 12, 14, 16], [1, 1, 1, 1], [10, 10, 15, 15], [100, 120, 200, 220]);
    assert.ok(Math.abs((s[3]! / s[0]! - 1) * 100 - 50) < 1e-6);
  });
test('no EPS → no series', () => { assert.ok(shareSeries(ax, [1, 1, 1, 1], [null, null, null, null], [1, 1, 1, 1], [1, 1, 1, 1]).every((v) => v == null)); });

test('a results headline gives way to the order in the quote', () => {
    const h = bestHeadline({ kind: 'ORDERS', headline: 'Talbros reports Q2 FY27 consolidated revenue INR 267 crore, EBITDA INR 47 crore, PAT INR 33 crore', whatChanged: null, quote: 'Talbros reported Q2 FY27 revenue up 23% and secured new orders worth over ₹1,000 crore.', signals: [] } as any);
    assert.match(h, /secured new orders/);
  });
test('planned capacity does not back "commissioned"', () => {
    assert.equal(backsKind('commissioning expected by August 2027 at Vile Bhagad', 'CAPACITY'), false);
    assert.equal(backsKind('Inauguration of NdFeB Permanent Magnet Manufacturing Facility', 'CAPACITY'), true);
  });
test('OCR noise is garbled; scrip-code prefix stripped', () => {
    assert.equal(isGarbled('Date of receipt of eliFection OF order, inch:ieling any ael inteFin i OF inteFiFl'), true);
    assert.equal(stripFilingBoilerplate('Script Code: WANBURY Sub.: Wanbury Limited received approval'), 'Wanbury Limited received approval');
  });

test('our own "also in the window" note is not evidence', () => {
  assert.equal(backsKind('As filed: “progressing as planned, with commissioning expected by August 2027”; also in the window: capacity commissioned / production started (filed, 2026-11-03)', 'CAPACITY'), false);
});
