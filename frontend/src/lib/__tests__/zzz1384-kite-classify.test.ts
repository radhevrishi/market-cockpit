import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classifyKiteHoldings,readKiteData} from '../zerodha-holdings';
import {planAutoSnapshot} from '../zerodha-auto-plan';
const now=Date.parse('2026-12-14T07:00:00Z');
const h={tradingsymbol:'AAA',exchange:'NSE',product:'CNC',quantity:10,realised_quantity:10,t1_quantity:0,used_quantity:0,collateral_quantity:0,discrepancy:false,average_price:100};

test('one unusual holding no longer fails the whole account',()=>{
 const r=classifyKiteHoldings([h,{...h,tradingsymbol:'BSEONLY',exchange:'BSE'},{...h,tradingsymbol:'PLEDGED',collateral_quantity:5},{...h,tradingsymbol:'ZEROCOST',average_price:0}],now);
 assert.equal(r.written,1);
 assert.match(r.csv!,/AAA,NSE,10,100,/);
 assert.deepEqual(r.kept.map(k=>k.symbol).sort(),['BSEONLY','PLEDGED','ZEROCOST']);
});
test('T1 shares count as owned; shares sold today come off; sold out = absent',()=>{
 const r=classifyKiteHoldings([{...h,quantity:0,t1_quantity:7,realised_quantity:0},{...h,tradingsymbol:'BBB',quantity:10,used_quantity:4},{...h,tradingsymbol:'CCC',quantity:5,used_quantity:5}],now);
 assert.match(r.csv!,/AAA,NSE,7,/);assert.match(r.csv!,/BBB,NSE,6,/);assert.doesNotMatch(r.csv!,/CCC/);
 assert.equal(r.kept.length,0);
});
test('a symbol listed twice is kept as is, never guessed',()=>{
 const r=classifyKiteHoldings([h,h,{...h,tradingsymbol:'DDD'}],now);
 assert.deepEqual(r.kept,[{symbol:'AAA',reason:'listed twice by the broker'}]);
 assert.doesNotMatch(r.csv!,/AAA/);
});
test('kept holdings are never counted absent or removed',()=>{
 const base={holdings:[{symbol:'AAA',quantity:10,entryPrice:100,weight:0,addedAt:'x'},{symbol:'BSEONLY',quantity:3,entryPrice:50,weight:0,addedAt:'x'}],version:4,
  autoScope:{accountHash:'h',alias:'Z',revision:4,managed:['AAA','BSEONLY'],missing:{BSEONLY:now-3600_000},lastSync:new Date(now-3600_000).toISOString()}};
 const r=classifyKiteHoldings([h,{...h,tradingsymbol:'BSEONLY',exchange:'BSE'}],now);
 const p=planAutoSnapshot(base,r.csv!,'h','Z',now,false,new Set(r.kept.map(k=>k.symbol)));
 assert.equal(p.removed,0);
 assert.ok(p.holdings.some(x=>x.symbol==='BSEONLY'&&x.quantity===3));
});
test('read-only: no order, funds or GTT path can be reached',async()=>{
 const creds={apiKey:'k',accessToken:'t',expectedUserId:'U'};
 await assert.rejects(readKiteData(creds,'/orders/regular' as never,async()=>Response.json({})),/not allowed/);
 for(const f of ['zerodha-holdings.ts','zerodha-auto-sync.ts','zerodha-web-flow.ts']){
  const src=readFileSync(new URL('../'+f,import.meta.url),'utf8');
  assert.doesNotMatch(src,/\/orders|\/gtt|\/funds|\/margins|transaction_type:\s*'/,f);
 }
});
