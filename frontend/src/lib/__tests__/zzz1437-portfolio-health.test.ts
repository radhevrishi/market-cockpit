import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lineText, needs, openRisk, readOf, sizeOf, sizeOfUs, stageText, type HoldingRead } from '../portfolio-health';

const read = (p: Partial<HoldingRead>): HoldingRead => ({ mc: null, stage: null, health: null, weeks: null, rs: null, exit: null, ...p });
const exit = (p: object = {}) => ({ status: 'HOLD', ref: 'EMA200', line: 90, vsLinePct: 11, exitDate: null, at: '2026-12-21', count: 0, ...p });
const row = (symbol: string, currentValue = 100, cmp = 100, weight = 5) => ({ symbol, cmp, currentValue, weight });

test('size comes from the market value, not from an index list', () => {
  assert.match(sizeOf(16_000), /mid/i);
  assert.match(sizeOf(150_000), /large/i);
  assert.match(sizeOf(600), /micro/i);
  assert.equal(sizeOf(null), '');
  assert.deepEqual([12_000, 3_000, 900, 100, null].map(sizeOfUs), ['Large', 'Mid', 'Small', 'Micro', '']);
});

test('stage and line say when nothing is known', () => {
  assert.deepEqual(stageText(null), { text: '—', tone: 'none' });
  assert.deepEqual(lineText(null), { text: '—', tone: 'none' });
  assert.equal(stageText(read({ stage: 2, health: 0, weeks: 9 })).text, 'Stage 2 weakening · 9 wk');
  assert.equal(lineText(exit({ status: 'EXIT', vsLinePct: -6 })).tone, 'bad');
  assert.equal(lineText(exit({ vsLinePct: -1 })).tone, 'warn');
  assert.equal(lineText(exit()).tone, 'good');
});

test('needs: sell signal first, then missing price, then decline, bigger money first', () => {
  const reads = new Map([['A', read({ stage: 4 })], ['B', read({ exit: exit({ status: 'EXIT', exitDate: '2026-12-18' }) })], ['D', read({ stage: 4 })], ['E', read({ stage: 2, health: 2, exit: exit() })]]);
  assert.deepEqual(needs([row('A', 50), row('B', 10), row('C', 0, 0), row('D', 80), row('E')], reads).map((x) => x.symbol), ['B', 'C', 'D', 'A']);
});

test('prices not loaded: no name is blamed, a sell signal still shows', () => {
  const reads = new Map([['B', read({ exit: exit({ status: 'EXIT' }) })]]);
  assert.deepEqual(needs([row('A', 0, 0), row('B', 0, 0)], reads).map((x) => x.symbol), ['B']);
});

test('open risk leaves unknown lines out and names them', () => {
  const r = openRisk([row('A', 1000, 100), row('B', 500), row('C', 1000, 80)], new Map([['A', read({ exit: exit() })], ['C', read({ exit: exit() })]]))!;
  assert.equal(Math.round(r.amount), 100);      // A falls 10%; C is already under its line: 0
  assert.equal(r.pct.toFixed(1), '5.0');
  assert.deepEqual(r.unknown, ['B']);
  assert.equal(openRisk([row('B')], new Map()), null);
});

test('the book is counted once on the page and no trend is made up', () => {
  const s = readFileSync('src/app/(dashboard)/portfolio/page.tsx', 'utf8');
  assert.doesNotMatch(s, /<CockpitHero|<ReturnVsIndexCard|positionTone|intradayTone/);
});

test('a series suffix still finds the company; a cash fund is never a problem', () => {
  const reads = new Map([['MTARTECH', read({ stage: 2 })], ['LIQUIDCASE', read({ stage: 4 })]]);
  assert.equal(readOf(reads, 'MTARTECH-BE')?.stage, 2);
  assert.deepEqual(needs([row('LIQUIDCASE', 100, 100, 60)], reads), []);
});
