import test from 'node:test';
import assert from 'node:assert/strict';
import { exposures, stress, paired, capitalTrial, protection, triage, keyForBook } from '../decision-risk';
import { prevTradingDay } from '../exchange-calendar';
import type { ActionRow } from '../action-list';
import type { PortfolioRow } from '@/app/(dashboard)/portfolio/types';
import type { AlertEvent,PriceAlert } from '../alerts/types';
const p=(symbol:string, value:number, sector:string, day?:number)=>({symbol,currentValue:value,quantity:1,cmp:value,sector,dayKnown:day!=null,dayPnl:day} as PortfolioRow);
const book=exposures([p('AAA',500,'Bank',50),p('AAA-BE',100,'Bank',0),p('BBB',400,'Tech'),p('LIQUIDBEES',500,'Cash'),p('CCC',0,'Bank')]);
test('equity denominator excludes missing, cash and groups series, with day return restricted to known exposure',()=>{
 assert.equal(book.total,1000); assert.equal(book.positions.length,2);
 assert.equal(book.effective,1/.52);assert.equal(book.known,1);assert.equal(book.dayReturn,50/550*100);
 assert.equal(book.cash,1);assert.equal(book.excluded,1);assert.equal(keyForBook('BSE:500325'),'BSE:500325');
});
test('cash mitigation, single additional shock, limits, total loss',()=>{
 const t=stress(book,'Sector · Bank',5,10,40)!;
 assert.equal(t.loss,110);assert.equal(t.released,200);assert.equal(t.net,80);assert.equal(t.relief,30);
 assert.equal(t.results[1].contribution,null);assert.equal(stress(book,'Name · AAA',100,0,50)?.recovery,null);
 assert.equal(stress(book,'Name · AAA',90,11,0),null);assert.equal(stress(book,'Deleted',1,1,1),null);
 assert.equal(stress(exposures([]),'',1,1,1),null);
});
test('correlation requires same adjacent dates and prices, latest date, 30 moves and nonconstant returns',()=>{
 const session='2026-12-21';const days=[session];while(days.length<80)days.unshift(prevTradingDay('IN',days[0]));
 const a={key:'A',value:1,closes:new Map(days.map((d,i)=>[d,100+i%7]))};
 const b={key:'B',value:2,closes:new Map(a.closes)};
 assert.equal(paired(a,b,session)?.n,60);
 assert.ok(paired(a,b,session)!.corr>.9999);
 b.closes.delete(session);assert.equal(paired(a,b,session),null);
 b.closes=new Map(days.map(d=>[d,1]));assert.equal(paired(a,b,session),null);
 b.closes=new Map([...a.closes].slice(-30));assert.equal(paired(a,b,session),null);
 b.closes=new Map([...a.closes].slice(-40));b.closes.delete(days[60]);assert.equal(paired(a,b,session)?.n,37);
});
test('capital follows priorities, caps simulated proceeds and refuses unknown sizes',()=>{
 const r=[{act:'SELL',eur:100,amount:150},{act:'BUY',amount:150},{act:'ADD',amount:200},{act:'BUY',amount:null}] as ActionRow[];
 const x=capitalTrial(r,200,25,10,20,true)!;
 assert.equal(x.available,300);assert.equal(x.used,250);assert.equal(x.gap,100);assert.equal(x.missing,1);
 assert.deepEqual(x.adds.map(i=>i.deployed),[150,100,null]);
 assert.equal(x.downside,25);assert.equal(x.upside,50);
 assert.equal(capitalTrial(r,200,25,10,20,false)?.used,200);assert.equal(capitalTrial(r,200,25,0,20,false),null);
});
const now=Date.parse('2027-01-01');
const rule={id:'a',target:{kind:'ticker',id:'IN:AAA'},status:'active',conditions:[{type:'ma_cross_down',ma:'EMA',len:50}]} as PriceAlert;
test('coverage separates AND rules, expired, inactive and cross-listed names, counts duplicate configurations',()=>{
 const compound={...rule,conditions:[...rule.conditions,{type:'rel_volume',value:2}]} as PriceAlert;
 const audit=protection([compound,{...compound,id:'b',conditions:[...compound.conditions].reverse()}, {...rule,status:'paused'},{...rule,expiresAt:'2026-12-31'}, {...rule,target:{kind:'ticker',id:'US:AAA'},expiresAt:'2027-01-02'}],['IN:AAA'],now);
 assert.equal(audit.coverage[0].direct,0); assert.equal(audit.coverage[0].compound,2);assert.equal(audit.duplicates.length,1);assert.equal(audit.expiring.length,1);
 assert.equal(protection([{...rule,target:{kind:'book-in'}}],['IN:AAA'],now).coverage[0].direct,1);
});
test('recurring events do not inflate rule count or merge venues, exclude future and old fires',()=>{
 const event={id:1,mid:'IN:AAA',firedAt:'2026-12-31',read:true,alertId:'a'} as AlertEvent;
 const items=triage([event,event,{...event,id:2},{...event,id:3,mid:'US:AAA',read:false},{...event,id:4,firedAt:'2027-01-02'},{...event,id:5,firedAt:'2026-12-23'}],['IN:AAA'],now);
 assert.equal(items.length,2);assert.equal(items[0].group.length,2);assert.equal(items[0].rules,1);assert.equal(items[0].magnitude,null);
});
import { articleCoverage, growthRead, eventRepeats } from '../alert-review';
test('news marginal reach, repeated message counts and incomplete comparison',()=>{
 assert.deepEqual(articleCoverage([1,2,3],[n=>n===1,n=>n<=2],n=>n>1),{covered:2,overlap:1,added:1,repeated:1});
 assert.deepEqual(eventRepeats([{message:'A'},{message:'A'},{message:'B'}]),[['A',2]]);
 assert.match(growthRead({sales_yoy_pct:10}),/Incomplete/);
 assert.match(growthRead({sales_yoy_pct:2,net_profit_yoy_pct:3,eps_yoy_pct:-3}),/share count/);
});
