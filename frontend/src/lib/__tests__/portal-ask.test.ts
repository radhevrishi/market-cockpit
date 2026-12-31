import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  questions,
  patterns,
  category,
  validTicker,
  terms,
  shortlist,
} from '../portal-ask';
import type { ScreenRow } from '../screener/types';
test('question catalogue and route suggestions', () => {
  const all = Object.values(questions).flat();
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.length >= 40);
  assert.equal(patterns.length, 15);
  assert.equal(category('/portfolio'), 'Portfolio');
  assert.equal(category('/news'), 'News & filings');
  assert.equal(category('/results'), 'Earnings');
  assert.match(terms(questions.Themes[0]), /nuclear/);
});
test('screen rows stay scoped and indexed evidence ranks first', () => {
  const rows = [
    { t: 'A', n: 'Power' },
    { t: 'B', n: 'Engineering' },
  ] as ScreenRow[];
  assert.deepEqual(
    shortlist(rows, 'nuclear', new Map(), new Set(['B', 'C'])).map((x) => x.t),
    ['B', 'A'],
  );
  assert.equal(rows[0].t, 'A');
  assert.equal(
    shortlist(
      rows,
      questions.Charts[1],
      new Map([
        ['A', 80],
        ['B', 81],
      ]),
      new Set(),
    )[0].t,
    'B',
  );
  assert.equal(
    shortlist(rows, questions.Charts[1], new Map(), new Set()).length,
    0,
  );
});
test('accept valid Indian and US tickers only', () => {
  for (const t of ['M&M', 'BRK.B', 'BAJAJ-AUTO', '3MINDIA'])
    assert.ok(validTicker(t));
  for (const t of ['', null, 'http://a', 'A B', '../x', 'A'.repeat(26)])
    assert.ok(!validTicker(t));
});

import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

test('route rejects cross-site calls, never widens scope, and caches identical research', async () => {
  const source = readFileSync('src/app/api/v1/portal-ask/route.ts', 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const local = createRequire(join(process.cwd(), 'package.json'));
  const cache = new Map<string, unknown>();
  const prompts: string[] = [];
  const fake: Record<string, unknown> = {
    '@/lib/site-session': { hasSiteSession: async () => true },
    '@/lib/rateLimit': { checkRateLimit: () => ({ allowed: true }) },
    '@/lib/kv': {
      kvGet: async (k: string) => cache.get(k),
      kvSet: async (k: string, v: unknown) => cache.set(k, v),
    },
    '@/lib/anthropic-meter': {
      activeModel: () => 'mock',
      modelConfigured: () => true,
      webResearch: async (_: string, _system: string, p: string) => {
        prompts.push(p);
        return { ok: true, text: '[ISGEC] supplier', urls: [] };
      },
    },
    '@/lib/doc-search/store': {
      searchDocs: async () => ({
        ok: true,
        results: [{ market: 'IN', ticker: 'OTHER', text: 'unrelated company' }],
      }),
    },
    '@/lib/screener/snapshot-cache': {
      getSnapshot: async () => ({
        builtAt: '2026-02-01',
        rows: [
          { t: 'ISGEC', n: 'Engineering' },
          { t: 'OTHER', n: 'unrelated company' },
        ],
      }),
    },
  };
  const api = {} as { POST: (request: Request) => Promise<Response> };
  new Function('require', 'exports', js)(
    (id: string) => fake[id] ?? local(id.replace('@/', './src/')),
    api,
  );
  const call = (symbols: string[], site = 'same-origin', theme = 'discover') =>
    api.POST(
      new Request('https://example.test/api/v1/portal-ask', {
        method: 'POST',
        headers: { 'sec-fetch-site': site, 'content-type': 'application/json' },
        body: JSON.stringify({ market: 'IN', q: 'nuclear', theme, symbols }),
      }),
    );
  assert.equal((await call(['ISGEC'], 'cross-site')).status, 403);
  assert.equal((await call([])).status, 400);
  assert.equal((await call(['MISSING'])).status, 400);
  assert.equal((await call(['ISGEC'], 'same-origin', 'auto')).status, 400);
  assert.equal((await call(['ISGEC'], 'same-origin', 'DEFENSE')).status, 400);
  assert.equal(prompts.length, 0);
  const first = await (await call(['ISGEC'])).json();
  assert.equal(first.matched, 1);
  assert.equal(first.sources.length, 0);
  assert.ok(!prompts[0].includes('unrelated company'));
  assert.equal((await (await call(['ISGEC'])).json()).cached, true);
  assert.equal(prompts.length, 1);
});

import { blocks, emaStatus, sourceName } from '../ask-report';
import { askScreens } from '../ask-screens';
import { CC_SCREENS } from '../command-center/screens';
test('EMA badges compare each real level independently, never use an SMA', () => {
  assert.equal(emaStatus(110, 100)?.side, 'Above');
  assert.equal(emaStatus(110, 200)?.side, 'Below');
  assert.equal(emaStatus(110, 110)?.side, 'At');
  assert.equal(emaStatus(110, 100)?.gap, 10);
  for (const bad of [null, undefined, 0, NaN])
    assert.equal(emaStatus(110, bad), null);
});
test('numbered prose and copied Markdown produce company cards and separate coverage', () => {
  const lines = blocks(
    '**Yes**\n1. [UNIMECH] **Direct**\n**Watch:** Timing\n2. [[SAMBHV]](https://example.com/chart) **Planned**\n**Coverage limits:** [OTHER]',
    ['UNIMECH', 'SAMBHV', 'OTHER'].map((t) => ({ t, n: t })),
  );
  assert.deepEqual(
    lines.map((x) => x.ticker),
    [undefined, 'UNIMECH', 'SAMBHV', undefined],
  );
  assert.deepEqual(lines[1].lines, ['Direct', 'Watch: Timing']);
  assert.equal(sourceName('javascript:void(0)'), '');
  assert.equal(
    sourceName('https://www.example.org/x#page=5'),
    'example.org · p. 5',
  );
});
test('all basic Command Center screens execute, preserve multiple matches and deduplicate tickers', () => {
  const row = {
    t: 'TEST',
    n: 'Test',
    px: 100,
    chg: 12,
    ema50: 95,
    ema200: 90,
    sma50: 95,
    sma200: 90,
    perf3M: 20,
    perf6M: 30,
    perf1Y: 50,
    hi52: 102,
    rsR: 97,
    mc: 3000,
    adv$: 80,
    ipoD: 20700,
  } as ScreenRow;
  const { names, coverage } = askScreens(
    [row, row],
    'IN',
    '2026-12-30T12:00:00Z',
    [],
  );
  for (const s of CC_SCREENS)
    assert.ok(coverage.some((c) => c.name === s.name));
  assert.equal(names.size, 1);
  assert.ok(names.get('TEST')!.length > 1);
  assert.ok(coverage.every((c) => c.count <= 1));
});

import { themeFor, validPicks } from '../ask-themes';
test('Live basket membership is market specific and discovery is explicit', () => {
  assert.deepEqual(themeFor('nuclear suppliers', 'US', 'NUCLEAR')?.members, [
    'CCJ',
    'UEC',
    'NNE',
    'SMR',
    'CEG',
  ]);
  assert.deepEqual(themeFor('nuclear suppliers', 'IN')?.members, []);
  assert.equal(themeFor('nuclear proxy', 'IN', 'discover'), null);
  assert.ok(
    themeFor('compare these', 'IN', 'DEFENSE')?.members.includes('HAL'),
  );
  assert.equal(themeFor('earnings acceleration', 'US'), null);
  assert.deepEqual(
    themeFor('nuclear', 'IN', 'custom:x', [
      { id: 'custom:x', name: 'Custom', members: ['ABC'] },
    ])?.members,
    ['ABC'],
  );
  assert.equal(
    validPicks('1. [OTHER] direct supplier', new Set(['CCJ'])),
    false,
  );
  assert.equal(validPicks('1. [CCJ] supplier [D1]', new Set(['CCJ'])), true);
});

import { rotationBaskets, rotationSymbols } from '../ask-themes';
import {
  themesForRegion,
  drillSymbolsFor,
  subThemesFor,
} from '../theme-universe';
test('every Rotation theme and subtheme follows the declared drill list in each market', () => {
  for (const m of ['IN', 'US'] as const) {
    const choices = rotationBaskets(m);
    assert.equal(new Set(choices.map((t) => t.id)).size, choices.length);
    for (const t of themesForRegion(m === 'IN' ? 'india' : 'us')) {
      const bare = (x: string) => x.replace(/\.(NS|BO)$/, '');
      assert.deepEqual(
        themeFor('rank', m, 'rotation:' + t.id)?.members,
        drillSymbolsFor(t).map(bare),
      );
      for (const sub of subThemesFor(t.id) || [])
        assert.deepEqual(
          themeFor('rank', m, 'rotation:' + t.id + ':' + sub.name)?.members,
          sub.members.map(bare),
        );
    }
    assert.equal(
      themeFor('Where is cash generation lagging reported profits?', m),
      null,
    );
  }
  assert.deepEqual(rotationSymbols('IN', ['us-nuclear']), []);
  assert.deepEqual(
    rotationSymbols('IN', ['in-defence', 'in-defence']),
    rotationSymbols('IN', ['in-defence']),
  );
});
test('Auto uses Rotation first, with narrower subthemes and no library fallback', () => {
  assert.deepEqual(themeFor('nuclear power generation', 'IN')?.members, []);
  assert.equal(themeFor('nuclear stocks', 'US')?.members.length, 9);
  assert.deepEqual(themeFor('nuclear services', 'US')?.members, ['BWXT']);
  assert.equal(themeFor('nuclear energy', 'IN')?.members.length, 0);
  assert.equal(themeFor('AI data centres', 'IN')?.id, 'rotation:in-datacenter');
  assert.equal(themeFor('defense suppliers', 'IN')?.id, 'rotation:in-defence');
  assert.equal(
    themeFor('Which companies supply semiconductor manufacturing?', 'IN')
      ?.members.length,
    0,
  );
});
