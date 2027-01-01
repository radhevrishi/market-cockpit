import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSinceReader, sinceKey, fetchSince } from '../transformational/home-since';
import { createSinceLookup } from '../transformational/since-added';

const a = 'IN:DEMO:2026-11-02', b = 'IN:DEMO:2026-11-03', c = 'US:DEMO:2026-11-02';
const bars = [100, 110, 121].map((price,i) => ({
  t: Date.UTC(2026, 10, i+2), o:price, h:price, l:price, c:price, v:1,
}));

test('multiple Home cards and reordered rows share the same request and adjusted series by market', async () => {
  const requested:string[][] = [], charts:string[] = [];
  const server = createSinceLookup(async (m,t) => { charts.push(m+':'+t); return bars; });
  const read = makeSinceReader(async keys => { requested.push(keys); return server(keys); }, 1);
  assert.equal(sinceKey([a,b]),sinceKey([b,a,b]));
  const [x,y] = await Promise.all([read([a,b]),read([a,c])]);
  assert.deepEqual(requested,[[a,b,c]]);
  assert.deepEqual(charts,['IN:DEMO','US:DEMO']);
  assert.equal(x[a]?.pct,21);
  assert.equal(x[b]?.pct,10);
  assert.equal(y[c]?.pct,21);
  await read([a,b,c]);
  assert.equal(requested.length,1);
});

test('overlapping server reads share a chart and invalid names never reach the provider', async () => {
  let calls=0;
  const server=createSinceLookup(async()=>{calls++;return bars});
  const [x,y]=await Promise.all([server([a]),server([b,'wrong'])]);
  assert.equal(calls,1);
  assert.deepEqual(Object.keys(y),[b]);
  assert.equal(x[a]?.pct,21);
  assert.equal(y[b]?.pct,10);
});

test('bounded retry for temporary faults and no automatic retry after timeout or rate limit', async () => {
  for (const status of [429,503,502,504,400]){
    let calls=0;
    await fetchSince([a],async()=>{calls++; return new Response(null,{status})},0);
    assert.equal(calls,status>=500?2:1);
  }
  let calls=0;
  const read=makeSinceReader(async()=>{calls++;throw Error('timeout')},0);
  assert.equal((await read([a]))[a],null);
  assert.equal((await read([a]))[a],null);
  assert.equal(calls,1);
});

test('large combined reads retain dates beyond the 400-key route limit',async()=>{
  const counts:number[]=[];
  const read=makeSinceReader(async keys=>{counts.push(keys.length);return {}},0);
  const moves=await read(Array.from({length:412},(_,i)=>'IN:T'+i+':2026-11-02'));
  assert.equal(Object.keys(moves).length,412);
  assert.deepEqual(counts,[400,12]);
});
