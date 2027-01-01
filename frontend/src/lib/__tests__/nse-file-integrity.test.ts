import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeNseFile, fetchNseDay, parseBhav } from '../screener/in-build';

const date = '2026-12-17';
const header = 'SYMBOL,SERIES,DATE1,PREV_CLOSE,OPEN_PRICE,HIGH_PRICE,LOW_PRICE,LAST_PRICE,CLOSE_PRICE,AVG_PRICE,TTL_TRD_QNTY,TURNOVER_LACS,NO_OF_TRADES,DELIV_QTY,DELIV_PER';
const tickers = [...Array.from({ length: 950 }, (_, i) => 'A' + i), 'LATE', 'Z1', 'Z2', 'Z3'];
const csv = (names: string[]) => [header,...names.map(t => t + ',EQ,17-Dec-2026,98,97,102,96,98,100,98,1000,1,50,400,40.00')].join('\n');
const full = csv(tickers), partial = csv(tickers.slice(0,945));

test('a cached alphabetical prefix can have delivery values and clear the old 500-name floor but is incomplete', () => {
  const part = parseBhav(partial);
  assert.equal(part.A100[6],40);
  assert.equal(Object.keys(part).length,945);
  assert.equal(completeNseFile(Object.keys(part),960),false);
  assert.equal(completeNseFile(tickers,960),true);
  assert.equal(completeNseFile(tickers,1500),false);
});

test('retry a cut response at the other source and accept the complete dated prices', async () => {
  const day = await fetchNseDay(date,960,async (url, accept) => {
    assert.ok(url.endsWith('17122026.csv'));
    assert.equal(accept!(partial),false);
    assert.equal(accept!(full),true);
    return { status:200, text:full };
  });
  assert.equal(day.missing,false);
  assert.equal(day.px?.LATE[0],100);
  assert.equal(day.px?.Z3[6],40);
});

test('a broken final row, date-less response or failed retry does not imply a market holiday', async () => {
  for (const invalid of [partial,full.slice(0,-15),full.replaceAll('17-Dec-2026','unknown')]) {
    const day = await fetchNseDay(date,960,async (_, accept) => {
      assert.equal(accept!(invalid),false);
      return { status:404, text:null };
    });
    assert.equal(day.px,undefined);
    assert.equal(day.missing,false);
  }
  const old = await fetchNseDay(date,960,async (_,accept) => {
    const prior = full.replaceAll('17-Dec-2026','16-Dec-2026');
    accept!(prior);
    return {status:200,text:prior};
  });
  assert.equal(old.px,undefined);
  assert.equal(old.missing,true);
});
