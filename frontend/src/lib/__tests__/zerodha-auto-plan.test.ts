import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planAutoSnapshot,nextKiteExpiry,nextBerlinSync,MIN_ABSENCE_MS,type AutoBase} from '../zerodha-auto-plan';
import {normalizeKiteDayTrades} from '../zerodha-auto-sync';
import {tradeIdentity,parseTradebookRows} from '../tradebook/core';
const now=Date.parse('2026-12-04T10:00:00Z');
const at=(t:number)=>new Date(t).toISOString().replace('.000Z','Z');
const csv=(symbols:string[],t=now)=>['symbol,exchange,quantity,average_price,as_of',...symbols.map(s=>s+',NSE,10,100,'+at(t))].join('\n');
const h=(symbol:string)=>({symbol,quantity:8,entryPrice:90,weight:0,addedAt:at(now),notes:'retain'});
const base:AutoBase={version:0,holdings:[h('AAA'),h('BBB'),h('CCC'),h('DDD'),h('UNVERIFIED')]};
function saved(p:ReturnType<typeof planAutoSnapshot>):AutoBase{return {holdings:p.holdings,version:p.scope.revision,autoScope:p.scope,snapshotCursor:p.cursor};}
test('automatic enrollment updates settled holdings and never deletes unverified pre-existing positions',()=>{
 const p=planAutoSnapshot(base,csv(['AAA','BBB','CCC','DDD','NEW']),'account','alias',now);
 assert.equal(p.added,1);assert.equal(p.changed,4);assert.equal(p.removed,0);
 assert.equal(p.holdings.find(x=>x.symbol==='AAA')?.notes,'retain');
 assert.equal(p.holdings.find(x=>x.symbol==='AAA')?.quantity,10);
 assert.ok(p.holdings.some(x=>x.symbol==='UNVERIFIED'));
 assert.ok(!p.scope.managed.includes('UNVERIFIED'));
});
test('only two complete separated snapshots remove a previously verified absent holding',()=>{
 let b=saved(planAutoSnapshot(base,csv(['AAA','BBB','CCC','DDD']),'account','alias',now));
 let t=now+MIN_ABSENCE_MS;
 const first=planAutoSnapshot(b,csv(['AAA','CCC','DDD'],t),'account','alias',t);
 assert.equal(first.removed,0);assert.equal(first.pending,1);b=saved(first);
 const early=planAutoSnapshot(b,csv(['AAA','CCC','DDD'],t+1000),'account','alias',t+1000);
 assert.equal(early.removed,0);
 t+=MIN_ABSENCE_MS;
 assert.throws(()=>planAutoSnapshot(b,csv(['AAA','CCC','DDD'],t-MIN_ABSENCE_MS),'account','alias',t),/freshly observed/);
 const second=planAutoSnapshot(b,csv(['AAA','CCC','DDD'],t),'account','alias',t);
 assert.equal(second.removed,1);assert.ok(!second.holdings.some(h=>h.symbol==='BBB'));
 assert.ok(second.holdings.some(h=>h.symbol==='UNVERIFIED'));
});
test('empty, invalid, account changes, revision conflicts and large disappearances fail closed',()=>{
 const b=saved(planAutoSnapshot(base,csv(['AAA','BBB','CCC','DDD']),'account','alias',now));
 const t=now+MIN_ABSENCE_MS;
 assert.throws(()=>planAutoSnapshot(b,csv([],t),'account','alias',t));
 assert.throws(()=>planAutoSnapshot(b,csv(['AAA'],t),'other','alias',t),/Different broker/);
 assert.throws(()=>planAutoSnapshot({...b,version:b.version+1},csv(['AAA'],t),'account','alias',t),/edited outside/);
 const reviewed=planAutoSnapshot({...b,version:b.version+1},csv(['AAA'],t),'account','alias',t,true);
 assert.equal(reviewed.removed,0);assert.equal(reviewed.pending,0);
 const p=planAutoSnapshot(b,csv(['AAA'],t),'account','alias',t);
 assert.throws(()=>planAutoSnapshot(saved(p),csv(['AAA'],t+MIN_ABSENCE_MS),'account','alias',t+MIN_ABSENCE_MS),/Large holdings/);
});
test('daily token expires just before next 6AM IST, never more than 24h',()=>{
 assert.equal(new Date(nextKiteExpiry(now)).toISOString(),'2026-12-05T00:29:00.000Z');
 assert.equal(new Date(nextKiteExpiry(Date.parse('2026-12-04T00:00:00Z'))).toISOString(),'2026-12-04T00:29:00.000Z');
});
test('daily trades use the exact same execution identity as Console imports',()=>{
 const t={trade_id:'12345',order_id:'123456789012345',exchange:'NSE',tradingsymbol:'SYNTH',product:'CNC',transaction_type:'BUY',quantity:2,average_price:100.25,fill_timestamp:'2026-12-04 10:11:12'};
 const rows=normalizeKiteDayTrades([t],now);
 assert.equal(rows.length,1);assert.equal(rows[0].key,tradeIdentity(rows[0]));
 const consoleRows=parseTradebookRows([['Symbol','ISIN','Trade Date','Exchange','Segment','Trade Type','Quantity','Price','Trade ID','Order ID','Order Execution Time'],['SYNTH','INE000A01001','2026-12-04','NSE','EQ','buy',2,100.25,'12345','123456789012345','2026-12-04 10:11:12']]);
 assert.equal(consoleRows.trades[0].key,rows[0].key);
 assert.equal(normalizeKiteDayTrades([{...t,quantity:undefined,filled:2}],now)[0].qty,2);
 assert.throws(()=>normalizeKiteDayTrades([{...t,filled:3}],now),/Inconsistent/);
 assert.throws(()=>normalizeKiteDayTrades([t,t],now),/Duplicate/);
 assert.throws(()=>normalizeKiteDayTrades([{...t,quantity:0}],now),/Invalid/);
 assert.throws(()=>normalizeKiteDayTrades([{...t,fill_timestamp:'2026-12-03 10:11:12'}],now),/Invalid/);
 assert.deepEqual(normalizeKiteDayTrades([{...t,exchange:'NFO'}],now),[]);
});

test('twice daily Berlin slots use CET and CEST including clock-change days',()=>{
 const next=(v:string)=>new Date(nextBerlinSync(Date.parse(v))).toISOString();
 assert.equal(next('2026-12-04T06:59:59Z'),'2026-12-04T07:00:00.000Z');
 assert.equal(next('2026-12-04T07:00:00Z'),'2026-12-04T11:00:00.000Z');
 assert.equal(next('2026-12-04T11:00:00Z'),'2026-12-05T07:00:00.000Z');
 assert.equal(next('2026-07-01T05:59:59Z'),'2026-07-01T06:00:00.000Z');
 assert.equal(next('2026-07-01T06:00:00Z'),'2026-07-01T10:00:00.000Z');
 assert.equal(next('2026-03-28T11:00:00Z'),'2026-03-29T06:00:00.000Z');
 assert.equal(next('2026-10-24T10:00:00Z'),'2026-10-25T07:00:00.000Z');
 assert.throws(()=>nextBerlinSync(NaN),/Invalid sync clock/);
});

test('automatic replay cannot overwrite manual edits or advance absence evidence',()=>{
 const first=saved(planAutoSnapshot(base,csv(['AAA','BBB','CCC','DDD']),'account','alias',now));
 assert.throws(()=>planAutoSnapshot(first,csv(['AAA','BBB','CCC','DDD']),'account','alias',now+1000),/already accepted/);
 const edited={...first,version:first.version+1,holdings:first.holdings.map(h=>h.symbol==='AAA'?{...h,quantity:25}:h)};
 assert.throws(()=>planAutoSnapshot(edited,csv(['AAA','BBB','CCC','DDD']),'account','alias',now+1000,true),/already accepted/);
 assert.equal(edited.holdings.find(h=>h.symbol==='AAA')?.quantity,25);
 const next=planAutoSnapshot(edited,csv(['AAA','BBB','CCC','DDD'],now+2000),'account','alias',now+2000,true);
 assert.equal(next.removed,0);
 assert.equal(next.scope.revision,edited.version+1);
});
