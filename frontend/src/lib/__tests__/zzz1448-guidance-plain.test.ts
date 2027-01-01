// zzz1448 — guidance pages show figures without where they came from or how they were obtained, and the forensic score on every list.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { plainGuide, figureReasons } from '../gu-plain-text';
import { shortGuide, COLS_A, COLS_B } from '../../components/guidance-upgrades/GuFocusList';
import { boardCsv } from '../guidance-board/view';

const SRC = join(__dirname, '..', '..');
const GU = join(SRC, 'components', 'guidance-upgrades');
const code = (f: string) => readFileSync(join(GU, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('figures without their origin', () => {
  test('labels go, figures stay', () => {
    assert.equal(plainGuide('Revenue +94% (derived)'), 'Revenue +94%');
    assert.equal(plainGuide('+20% · stated by company'), '+20%');
    assert.equal(plainGuide('+20–25% (worked out)'), '+20–25%');
    assert.equal(plainGuide('₹1,200 Cr → ₹1,500 Cr'), '₹1,200 Cr → ₹1,500 Cr');
    assert.doesNotMatch(shortGuide('₹150 Cr (growth not established: no actual)'), /worked out|established/);
    assert.match(shortGuide('₹150 Cr (growth not established: no actual)'), /₹150 Cr/);
    assert.ok(Array.isArray(figureReasons([])));
  });
  test('no origin label in any guidance component', () => {
    const banned = /worked out by us|stated by company|company stated|Source verified|Derived from company|Model estimate|fixed shares|Model fair value|Read the source|added by AI check|Last verified/i;
    for (const f of readdirSync(GU).filter((x) => x.endsWith('.tsx'))) assert.doesNotMatch(code(f), banned, f);
  });
  test('compact lists omit source clutter while board exports and research include attribution', () => {
    assert.ok(!COLS_A.includes('source') && !COLS_B.includes('source'));
    assert.match(code('GuFocusList.tsx'), /href=\{r.growthSourceUrl\}/);
    assert.match(code('GuFocusList.tsx'), /href=\{b.src.u\}/);
    for (const f of ['GuBoardDetail.tsx', 'GuUniverseList.tsx', 'GuHighGrowthList.tsx', 'GuCompanyDetail.tsx']) assert.doesNotMatch(code(f), /'Source'|>Source<|href=\{[^}]*[sS]ourceUrl|\{[^}]*sourceName\}/, f);
    assert.match(boardCsv([], {} as never), /Source URL/);
    assert.match(code('GbResearch.tsx'), /href=\{validLink\}/);
  });
});

test('the forensic score is on every list', () => {
  for (const f of ['GuFocusList.tsx', 'GuBoard.tsx', 'GuHighGrowthList.tsx', 'GuUniverseList.tsx', 'GuCard.tsx']) assert.match(code(f), /<GuForensicChip/, f);
  for (const f of ['GuBoardDetail.tsx', 'GuCompanyDetail.tsx', 'GuDetail.tsx']) assert.match(code(f), /<GuForensicPanel/, f);
});

test('zzz1448: the reason line says when guidance was raised, not in which document', async () => {
  const { plainWhy } = await import('../gu-plain-text');
  const s = plainWhy('Jabil raised guidance. Why now: guidance raised on 2026-12-16 in Company earnings release (SEC 8-K exhibit); driver not stated in the release');
  assert.match(s, /raised on 2026-12-16; no reason given/); assert.ok(!/8-K|release|stated/.test(s), s);
});
