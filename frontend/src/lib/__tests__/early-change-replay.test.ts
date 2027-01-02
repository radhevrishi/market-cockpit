import test from 'node:test';
import assert from 'node:assert/strict';
import probes from './fixtures/early-change-disclosures.json';
import {earlyChange} from '../screener/early-change';
import type {EarlyScan} from '../screener/early-change-server';
import {validEarly,earlyMatches,START} from '../command-center/early-view';

// Hand-checked excerpts and pre-event capitalisations. No post-event
// outcomes or pre-parsed currency amounts are supplied to the engine.
for(const {company,asOf,expected} of probes){
  test(company.n+' · '+asOf+' · '+expected,()=>{
    const [row]=earlyChange([company],asOf);
    assert.equal(row?.status??'none',expected);
    assert.ok(!company.mcAt||company.mcAt<asOf);
    const before=new Date(Date.parse(asOf)-86400000).toISOString().slice(0,10);
    assert.deepEqual(earlyChange([company],before),[]);
    if(asOf==='2024-02-15'){
      assert.deepEqual(row.evidence.map(e=>e.kind),['capacity','order']);
      assert.equal(row.evidence[1].amountCr,undefined); // 55 Cr is the outstanding book.
    }
    if(asOf==='2024-04-18')assert.equal(row.evidence[0].amountCr,80.25);
    if(asOf==='2026-01-23')assert.match(row.risks.join(' '),/Thin trading/);
    if(asOf==='2026-12-30')assert.equal(row.evidence[0].kind,'acquisition');
  });
}

test('the client withholds a stale, duplicate, malformed or future-dated scan and preserves BSE identity',()=>{
  const {company,asOf}=probes.find(x=>x.asOf==='2024-02-15')!;
  const [row]=earlyChange([company],asOf);
  const data={market:'IN',from:'2023-10-01',asOf,builtAt:asOf+'T11:00:00Z',rows:[{...row,exchange:'BSE'}],coverage:{sources:[]},notes:[]} as unknown as EarlyScan;
  assert.ok(validEarly(data,asOf));
  assert.equal(earlyMatches(data,{...START,kind:'order',days:7}).matches[0].t,'517467');
  assert.equal(earlyMatches(data,{...START,cap:250}).signals,0);
  assert.equal(earlyMatches(data,{...START,query:'margin'}).signals,0);
  assert.equal(earlyMatches(data,{...START,status:'watch'}).matches.length,0);
  assert.equal(validEarly(data,'2024-02-16'),false);
  assert.equal(validEarly({...data,rows:data.rows.concat(data.rows)},asOf),false);
  for(const patch of [{date:'2024-02-16'},{mcAt:'2024-01-01'},{mc:0},{mc:5001},{evidence:[]}]){
    assert.equal(validEarly({...data,rows:[{...data.rows[0],...patch}]},asOf),false);
  }
});

test('two changes require separate kinds in the chosen window',()=>{
  const {company,asOf}=probes.find(x=>x.asOf==='2024-02-15')!;
  const [row]=earlyChange([company],asOf);
  const feed={asOf,rows:[row]} as unknown as EarlyScan;
  const f={...START,kind:'combined',days:7,sort:'stack'};
  assert.equal(earlyMatches(feed,f).signals,1);
  row.evidence[1].date='2024-02-08';
  assert.equal(earlyMatches(feed,f).signals,0);
});
