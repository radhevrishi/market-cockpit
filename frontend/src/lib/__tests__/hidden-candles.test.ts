import test from 'node:test';
import assert from 'node:assert/strict';
import { readHiddenCandles, type HiddenSource } from '../screener/hidden-candles';
import type { NseDay } from '../screener/tech';

const asOf='2027-01-01', now=new Date('2027-01-01T10:01:00Z');
const bar=(c=100,p=100,v=1000):NseDay=>[c,p,v,c-1,c+2,c-2];
const base=Object.fromEntries(Array.from({length:510},(_,i)=>['Z'+i,bar()]));
function fake() {
  const absent=new Set<string>(), missingIndex=new Set<string>();
  const requested:string[][]=[],batches:string[][]=[],repairs:string[][]=[];
  const files=new Map<string,Record<string,NseDay>>();
  const reader:HiddenSource={
    async inventory(dates) {
      requested.push(dates);
      return dates.map((d,i)=>({d,close:missingIndex.has(d)?null:20000-i,hasFile:!absent.has(d)})).reverse();
    },
    async files(dates) {
      batches.push(dates);
      return new Map(dates.map(d=>[d,files.get(d)??{...base,AAA:bar()}]));
    },
    async repair(items) { repairs.push(items.map(x=>x.kind+':'+x.d)); },
  };
  return {reader,files,absent,missingIndex,requested,batches,repairs};
}
test('only the exact completed India cash session can initiate archive work',async()=>{
  const f=fake();
  for(const [d,at] of [[asOf,'2027-01-01T10:00:00Z'],['2026-12-31',now.toISOString()],['2027-01-02',now.toISOString()],['2027-02-31',now.toISOString()]]){
    const r=await readHiddenCandles(['AAA'],d,5,f.reader,new Date(at));
    assert.equal(r.sessions,0);
  }
  assert.equal(f.requested.length,0);
});
test('cash sessions stay chronological over holidays and include extraordinary Sunday trading',async()=>{
  const f=fake();
  const r=await readHiddenCandles(['AAA','aaa','ETF'],asOf,130,f.reader,now);
  assert.equal(r.sessions,130); assert.equal(r.stocks.size,1);
  assert.equal(r.index.at(-1)?.d,asOf);
  assert.deepEqual(r.index.map(i=>i.d),r.stocks.get('AAA')?.map(b=>b.d));
  assert.ok(r.index.some(x=>x.d==='2026-11-08'));
  assert.ok(!r.index.some(x=>x.d==='2026-12-25'));
  assert.ok(f.batches.every(b=>b.length<=8));
  assert.equal(f.repairs.length,0);
});
test('a missing index day truncates the common window, never substitutes an ETF or carries a price',async()=>{
  const f=fake();
  f.missingIndex.add('2026-12-30');
  const r=await readHiddenCandles(['AAA'],asOf,20,f.reader,now);
  assert.equal(r.sessions,2);assert.equal(r.stocks.get('AAA')?.length,2);
  assert.deepEqual(f.repairs,[['index:2026-12-30']]);
  assert.match(r.notes.join(' '),/Nifty Smallcap 250 close/);
  assert.deepEqual(f.batches,[['2027-01-01','2026-12-31']]);
});
test('bounded catch-up prioritises the newest common dates even for a large request',async()=>{
  const f=fake();
  f.reader.inventory=async dates=>dates.map(d=>({d,close:null,hasFile:false}));
  const r=await readHiddenCandles(Object.keys(base),asOf,999,f.reader,now);
  assert.equal(f.repairs[0].length,8);
  assert.deepEqual(f.repairs[0].slice(0,2),['index:2027-01-01','stocks:2027-01-01']);
  assert.equal(r.sessions,0);assert.equal(f.batches.length,0);
  const old=fake();
  old.reader.inventory=async dates=>dates.map((d,i)=>({d,close:30000,hasFile:i<125}));
  assert.equal((await readHiddenCandles(['AAA'],asOf,202,old.reader,now)).sessions,125);
  assert.equal(old.repairs[0].length,3);
});
test('NSE previous-close adjustment preserves splits, overnight price moves and reported volume',async()=>{
  const f=fake();
  f.files.set(asOf,{...base,AAA:bar(55,50,1234)});
  const r=await readHiddenCandles(['AAA'],asOf,3,f.reader,now);
  const bars=r.stocks.get('AAA')!;
  assert.deepEqual(bars.map(x=>x.c),[50,50,55]);
  assert.deepEqual(bars.map(x=>x.v),[1000,1000,1234]);
  assert.equal(bars[0].o,49.5);assert.equal(bars[0].h,51);assert.equal(bars[0].l,49);
  assert.equal(bars[2].o,54);
});
test('partial files, broken candles, stale or missing trading and zero volumes do not become evidence',async()=>{
  const f=fake();
  f.files.set(asOf,{...base,AAA:bar(),BAD:bar(10,10,0),INVALID:[10,10,10,10,9,8], SHORT:[10,10,10]});
  f.files.set('2026-12-31',{...base,AAA:bar(),BAD:bar(),INVALID:bar(),SHORT:bar(),STALE:bar()});
  f.files.set('2026-12-30',{AAA:bar()});
  const r=await readHiddenCandles(['AAA','BAD','INVALID','SHORT','STALE'],asOf,20,f.reader,now);
  assert.deepEqual([...r.stocks.keys()],['AAA']);assert.equal(r.sessions,2);
  assert.match(r.notes.join(' '),/NSE prices on 2026-12-30/);
});
test('one archived batch exposes every legacy price-only file while preserving the newest contiguous suffix',async()=>{
  const f=fake();
  const old:Record<string,NseDay>=Object.fromEntries(Object.keys(base).map(t=>[t,[100,99,1500] as NseDay]));
  for(const d of ['2026-12-30','2026-12-28'])f.files.set(d,old);
  f.files.set('2026-12-29',{AAA:bar()});
  const result=await readHiddenCandles(['AAA'],asOf,30,f.reader,now);
  assert.equal(result.sessions,2);
  assert.deepEqual(result.index.map(b=>b.d),['2026-12-31',asOf]);
  assert.deepEqual(f.repairs,[['stocks:2026-12-30','stocks:2026-12-29','stocks:2026-12-28']]);
  assert.equal(f.batches.length,1);
});
test('a malformed batch does not trigger a second exchange repair budget in the same scan',async()=>{
  const f=fake();
  f.absent.add('2026-12-28');
  f.files.set('2026-12-30',{AAA:bar()});
  const result=await readHiddenCandles(['AAA'],asOf,20,f.reader,now);
  assert.equal(result.sessions,2);
  assert.deepEqual(f.repairs,[['stocks:2026-12-28']]);
});
