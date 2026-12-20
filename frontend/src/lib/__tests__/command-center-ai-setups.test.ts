import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCREENS, type AsRow } from '../ai-screeners/core';
import { bookAiSetupHits, coreAiSetupHits, indexAiSetups, researchAiSetupHits } from '../command-center/ai-setups';
import type { Research } from '../ai-screeners/research';

test('collects all passing AI presets and adds convergence only for multiple independent screen matches', () => {
  const result = (t: string, passes: string[]) => ({
    t, res: Object.fromEntries(SCREENS.map(s => [s.id, { pass: passes.includes(s.id), score: 80, verdict: 'BUILD' }])),
  } as AsRow);
  const hits = coreAiSetupHits([result('AAA', ['TI', 'EPS', 'SD']), result('BBB', ['EM']), result('CCC', [])]);
  assert.deepEqual(hits.map(h => `${h.ticker}:${h.source}`), ['AAA:TI', 'AAA:EPS', 'AAA:CV', 'BBB:EM']);
});

test('one ticker retains each source; source filtering and duplicate ranking are stable', () => {
  const research = researchAiSetupHits({ view: 'CASH', matches: [{ ticker: 'NSE:ABC', passed: 2, tests: [{}, {}] }] } as Research);
  const book = bookAiSetupHits([{ t: 'ABC', found: false, res: null }]);
  const hits = [...research, ...book, { ticker: 'ABC.NS', source: 'CASH', detail: 'duplicate', score: 0 },
    { ticker: 'ABC', source: 'PUTS', detail: 'Watch put', score: 0 }];
  assert.deepEqual([...indexAiSetups(hits, '').keys()], ['ABC']);
  assert.deepEqual(indexAiSetups(hits, '').get('ABC')?.map(h => h.detail), ['Pass', 'Watch put']);
  assert.deepEqual(indexAiSetups(hits, 'PUTS').get('ABC')?.map(h => h.source), ['PUTS']);
});
