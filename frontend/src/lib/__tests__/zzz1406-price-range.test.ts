import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceRangeLabel, dateRangeLabel, sanitizeDrawings, DRAWING_NAMES } from '../chart-math';
import { drawingHotkey } from '../chart-feel';

test('zzz1406 price range label: change, % and ticks', () => {
  assert.equal(priceRangeLabel(100, 112.3), '+12.30 (+12.30%) · 1,230 ticks');
  assert.equal(priceRangeLabel(200, 150), '−50.00 (−25.00%) · 5,000 ticks');
});
test('zzz1406 date range label: bars and calendar span', () => {
  const d = 86_400_000;
  assert.equal(dateRangeLabel(0, 48 * d, 34), '34 bars · 48 days');
  assert.equal(dateRangeLabel(0, d, 1), '1 bar · 1 day');
  assert.equal(dateRangeLabel(0, 400 * d, 280), '280 bars · 1.1 yrs');
});
test('zzz1406 range tools are saved like any drawing', () => {
  assert.ok((DRAWING_NAMES as readonly string[]).includes('mcPriceRange'));
  const out = sanitizeDrawings([{ name: 'mcDatePriceRange', points: [{ t: 1, p: 10 }, { t: 2, p: 12 }] }]);
  assert.equal(out[0].name, 'mcDatePriceRange');
});
test('zzz1406 hotkeys Alt+P / Alt+D / Alt+Shift+D; Alt+R stays reset', () => {
  const k = (code: string, shiftKey = false) => drawingHotkey({ altKey: true, ctrlKey: false, metaKey: false, shiftKey, code });
  assert.equal(k('KeyP'), 'mcPriceRange');
  assert.equal(k('KeyD'), 'mcDateRange');
  assert.equal(k('KeyD', true), 'mcDatePriceRange');
  assert.equal(k('KeyR'), null);
});

test('zzz1406c screener.in concall list, new button-chip markup and old concall-link', async () => {
  const { concallLinks } = await import('../gu-ai-check-server');
  const html = `<h3>Concalls</h3><ul class="list-links"><li><div class="nowrap">Nov 2026</div>
    <a class="button-chip" href="https://nelcast.com/x/AudioT-Q2Y27.pdf" title="Raw Transcript">Transcript</a>
    <a href="https://www.bseindia.com/stockinfo/AnnPdfOpen.aspx?Pname=abc.pdf" class="button-chip">PPT</a>
    <a href="https://x.co/Audio.mp3" class="button-chip">REC</a></li>
    <li><div class="nowrap">Jul 2026</div><a class="concall-link" href="https://a.com/old.pdf">Transcript</a></li></ul>`;
  const l = concallLinks(html);
  assert.deepEqual(l.map((x) => [x.date, x.kind]), [['Nov 2026', 'TRANSCRIPT'], ['Nov 2026', 'PRESENTATION'], ['Jul 2026', 'TRANSCRIPT']]);
});
