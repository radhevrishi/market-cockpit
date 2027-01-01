import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeVerdicts, verdictFigures, verdictHref } from '../home-verdicts';
import type { RecentVerdict } from '../recent-verdicts';

const row = (ticker: string, patch: Partial<RecentVerdict> = {}): RecentVerdict => ({
  ticker, company: ticker + ' Ltd', filing_date: '2027-01-01', filing_iso: null,
  tier: null, quarter: null, sales_yoy_pct: null, net_profit_yoy_pct: null, eps_yoy_pct: null,
  composite_score: null, turn: null, conviction: null, ...patch,
});

test('keeps the newest filing visible and ranks held and watched names within each date without screening by grade', () => {
  const rows = [row('FIRST'), row('USONLY', { tier: 'BLOCKBUSTER' }), row('WATCH', { tier: 'STRONG' }),
    row('OTHER', { tier: 'MIXED' }), row('OWN', { tier: 'AVOID' }), row('OLDER', { filing_date: '2026-12-31' })];
  const held = new Set(['US:USONLY', 'IN:OWN', 'IN:OLDER']);
  assert.deepEqual(homeVerdicts(rows, '', held, t => t === 'WATCH').map(r => r.ticker),
    ['FIRST', 'OWN', 'WATCH', 'USONLY', 'OTHER', 'OLDER']);
  assert.equal(rows[1].ticker, 'USONLY');
});

test('matches HEG and HEGAM distinctly and opens the original result for a revision', () => {
  const rows = [row('HEGAM', { revised: true, grade_date: '2026-11-03', tier: 'MIXED' }), row('HEG')];
  const match = (q: string) => homeVerdicts(rows, q, new Set(), () => false)[0];
  assert.equal(match('HEG').ticker, 'HEG');
  assert.equal(match('heg am').ticker, 'HEGAM');
  assert.equal(verdictHref(match('heg am')), '/earnings-opportunities?ticker=HEGAM&d=2026-11-03');
  assert.equal(verdictHref(match('HEG')), '/stock-sheet?market=IN&ticker=HEG');
});

test('preserves zero, distinguishes loss transitions, and leaves absent figures blank', () => {
  assert.equal(verdictFigures(row('NEW')), '');
  assert.equal(verdictFigures(row('LOSS', { net_profit_yoy_pct: 95, turn: 'toloss' })), 'Profit → loss');
  assert.equal(verdictFigures(row('FLAT', { sales_yoy_pct: 0, eps_yoy_pct: -12.4 })), 'Sales 0% · EPS -12.4% YoY');
});
