import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { compactCard, excerptResponse } from '../bench-excerpts';
import { syncUsConvictionMap } from '../conviction-beats-us';
import { guideLine } from '../us-guide-line';
import { customerSite, speedBand, loginStarted, setTiming, timingCsv } from '../owner-access';
import { recordScan, scanHealth } from '../scan-health';

const row = { ticker: 'DEMO', company: 'Synthetic', tier: 'STRONG', filing_date: '2026-12-10', fiscal_year: 2026,
  quarter: 'Q3', composite_score: 83, guidance: 'RAISED', guidance_score: 0.8, sales_yoy_pct: 33,
  guidance_snippets: ['We raised our full-year guidance. ' + 'Synthetic excerpt. '.repeat(400)] };

test('summary removes long quotes while preserving identification, grade and management guidance', () => {
  const full = Array.from({length:80}, (_,i) => ({...row,ticker:'DEMO'+i}));
  const cards = JSON.parse(JSON.stringify(full.map(compactCard)));
  const bytes = (x: unknown) => Buffer.byteLength(JSON.stringify(x));
  console.log('80 synthetic cards, uncompressed bytes', bytes(full), bytes(cards));
  assert.ok(bytes(cards) < bytes(full)/2);
  assert.equal(new Set(cards.map((r:any)=>r.guidance_ref)).size,80);
  for (const [i,r] of full.entries()) {
    assert.equal(cards[i].guidance_snippets,undefined);
    assert.deepEqual(cards[i].guide_line.text,guideLine(r).text);
    for (const k of ['ticker','filing_date','tier','composite_score','guidance_score','sales_yoy_pct'] as const)
      assert.equal(cards[i][k],r[k]);
  }
  assert.equal(row.guidance_snippets.length,1);
});
test('expanded card returns only the matching edition and uses the warm cache', async () => {
  const ref = compactCard(row).guidance_ref;
  assert.notEqual(ref,compactCard({...row,guidance_snippets:['revised']}).guidance_ref);
  assert.notEqual(ref,compactCard({...row,filing_date:'2026-12-11'}).guidance_ref);
  const res = await excerptResponse(ref, async()=>{ throw new Error('unexpected read'); });
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{ref,snippets:row.guidance_snippets});
});
test('a cold server recovers exact excerpts, handles expired references and shares reads', async () => {
  const cold={...row,ticker:'COLD'};
  const ref=createHash('sha256').update(JSON.stringify([cold.ticker,cold.filing_date,null,cold.guidance_snippets])).digest('hex');
  let reads=0;
  const load=async()=>{reads++;return [cold];};
  const res=await Promise.all([excerptResponse(ref,load),excerptResponse('0'.repeat(64),load)]);
  assert.equal(reads,1);
  assert.equal(res[0].status,200);
  assert.equal(res[1].status,404);
  assert.equal((await excerptResponse('invalid',load)).status,400);
  assert.equal(reads,1);
  assert.equal((await excerptResponse('a'.repeat(64),async()=>{throw Error()})).status,503);
});
test('same filing replaces a legacy cached quote in both directions', () => {
  const inline=syncUsConvictionMap({},[row as any]).map;
  const next=syncUsConvictionMap(inline,[compactCard(row) as any]).map;
  assert.equal(next.DEMO.guidance_snippets,null);
  assert.equal(next.DEMO.guidance_ref,compactCard(row).guidance_ref);
  assert.equal(next.DEMO.guide_line?.text,guideLine(row).text);
  const fresh=syncUsConvictionMap(next,[row as any]).map;
  assert.equal(fresh.DEMO.guidance_ref,null);
  assert.deepEqual(fresh.DEMO.guidance_snippets,row.guidance_snippets);
});
test('customer link requires an explicit external HTTPS address without credentials or tracking', () => {
  const origin='https://owner.example';
  for(const s of [undefined,'','/login',origin+'/home','https://user@other.example','http://other.example','https://other.example/?x=1'])
    assert.equal(customerSite(s,origin),null);
  assert.equal(customerSite('https://portal.example/login',origin),'https://portal.example/login');
});
test('sign-in timing is off by default, counts once per start, exports only totals and can be erased', () => {
  const map=new Map<string,string>();
  const store={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)} as unknown as Storage;
  loginStarted(900,()=>store)();
  assert.equal(map.size,0);
  assert.deepEqual([999,1000,3000,5000].map(speedBand),['under_1s','1_to_3s','3_to_5s','5s_or_more']);
  setTiming(store,true);
  const complete=loginStarted(950,()=>store);
  loginStarted(300,()=>store);
  complete();complete();
  assert.match(timingCsv(store),/under_1s,2,1/);
  const interrupted=loginStarted(5200,()=>store);
  setTiming(store,false);interrupted();
  assert.equal(map.size,0);
  assert.doesNotThrow(()=>loginStarted(10,()=>{throw Error('disabled')})());
});
test('a successful scan with no matches is healthy and can never mask an unavailable scan', () => {
  const now=60000*100;
  assert.equal(scanHealth(now),null);
  assert.equal(recordScan(0,0,false,now),'empty');
  assert.equal(recordScan(10,10,false,now),'completed');
  assert.equal(scanHealth(now)?.status,'ok');
  assert.equal(recordScan(10,0,true,now),'failed');
  assert.equal(recordScan(10,0,false,now),'noData');
  assert.equal(recordScan(10,4,false,now),'partial');
  assert.equal(scanHealth(now)?.status,'warn');
  assert.match(scanHealth(now)!.details,/1 failed · 1 without data · 1 partial · 1 complete · 1 empty/);
  assert.equal(scanHealth(now+15*60000),null);
  recordScan(1,0,true,now+15*60000);
  assert.equal(scanHealth(now+15*60000)?.status,'fail');
});
