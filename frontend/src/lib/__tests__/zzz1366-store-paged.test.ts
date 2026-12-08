import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aiCheckDailyCapUsd } from '../gu-ai-check-server';

test('zzz1366 guidance AI check: default daily cap is $0.40, env still wins', () => {
  assert.equal(aiCheckDailyCapUsd({}), 0.4);
  assert.equal(aiCheckDailyCapUsd({ GU_AI_CHECK_DAILY_USD: '0.1' }), 0.1);
});

test('zzz1366 screener store reads are paged, not one big SELECT', () => {
  const src = readFileSync(new URL('../screener/store-paged.ts', import.meta.url), 'utf8');
  assert.match(src, /ticker > \$3 ORDER BY ticker LIMIT \$4/);
  for (const f of ['../screener/tech-fetch.ts', '../screener/in-build.ts', '../screener/screenerin-server.ts']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(s.includes('pagedStoreRows'), f);
    assert.ok(!/FROM screener_store WHERE market = (\$1|'IN') AND kind = '(tech|fund)'`/.test(s), f);
  }
});
