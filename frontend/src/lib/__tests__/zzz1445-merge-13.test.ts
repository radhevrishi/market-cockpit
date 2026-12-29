// zzz1445 — 19 tabs became 13: old links open the same function, every filter has its reason line, unknown never passes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergedTarget } from '../page-merges';
import { MAIN_TABS } from '../nav-hubs';
import { passesMomentum, momentumDetail, type AiCols, type AiColumns } from '../use-ai-columns';
import { columnsOf } from '../ai-screeners/server';

test('old addresses open the same function', () => {
  assert.equal(mergedTarget('/transformational-gainers', ''), '/business-change?view=companies');
  assert.equal(mergedTarget('/inflection-radar', '?market=US'), '/business-change?view=industry&market=US');
  assert.equal(mergedTarget('/rs-scanner', ''), '/screeners?view=strength');
  assert.equal(mergedTarget('/warrants', ''), '/special-situations?tab=warrants');
  assert.equal(mergedTarget('/ai-screeners', '?view=SD&market=US'), '/screeners?view=ai&market=US&ai=SD');
  assert.equal(mergedTarget('/ai-screeners', ''), '/screeners?view=ai');
});
test('fourteen main tabs in five groups (thirteen + Multibagger Bets, asked for on 29 Dec 2026)', () => {
  assert.equal(MAIN_TABS.length, 5);
  assert.equal(MAIN_TABS.reduce((n, g) => n + g.tabs.length, 0), 14);
});
test('a company that is not scored never passes the momentum filter and says why', () => {
  const c = (p: boolean): AiCols => { const x = { s: 70, p, h: 'line' }; return { eps: x, hb: x, em: x }; };
  assert.equal(passesMomentum(null), false); assert.equal(passesMomentum(c(false)), false); assert.equal(passesMomentum(c(true)), true);
  const ai: AiColumns = { state: 'ready', of: (t) => (t === 'A' ? c(true) : null) };
  assert.match(momentumDetail(ai, 'B'), /not scored/); assert.match(momentumDetail(ai, 'A'), /70 of 100/);
});
test('not applicable is null, never a zero', () => {
  const r = (v: string) => ({ verdict: v, score: 0, pass: false, headline: 'x' });
  const o = columnsOf([{ t: 'NSE:ABC', res: { EPS: r('NA'), HB: r('WATCH'), EM: r('WATCH') } } as any]);
  assert.equal(o.ABC.eps.s, null); assert.equal(o.ABC.hb.s, 0);
});
test('each list with the filter also explains it', () => {
  for (const f of ['earnings-opportunities/page.tsx', 'us-earnings-opportunities/page.tsx', 'watchlists/ConvictionBeatsPanel.tsx']) {
    const s = readFileSync(new URL(`../../app/(dashboard)/${f}`, import.meta.url), 'utf8');
    assert.match(s, /passesMomentum\(/); assert.match(s, /momentumDetail\(/);
  }
});
