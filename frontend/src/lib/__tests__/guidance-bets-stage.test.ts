import {test} from 'node:test';
import assert from 'node:assert/strict';
import {guidanceTrends} from '../guidance-stage';
import {matchesTrend} from '../guidance-trend-scope';
import {boardQuery,parseBoard,startView} from '../guidance-board/view';
import {above200,stageBets,type BetsAnswer} from '../bets';
import {stageSymbol} from '../screener/stage-two';
import {trendListing} from '../change-investigation';

type M='IN'|'US';
const price={active:true,loading:false,failed:[] as string[],pass:(_m:M,t:string)=>t==='SAME',explain:()=> 'Close above 200 EMA'};
const stage={enabled:true,loading:false,unavailable:'',state:(t:string,m:M):'pass'|'other'|'unknown'=>{
  const ticker=stageSymbol(t,m);
  if(!['SAME','OTHER'].includes(ticker))return 'unknown';
  return m==='IN'||ticker==='OTHER'?'pass':'other';
}};
test('Guidance applies weekly stage independently from EMA or IPO VWAP across markets',()=>{
 const weekly=stage;
 const both=guidanceTrends(price,weekly);
 assert(both.pass('IN','SAME.NS'));
 assert(!both.pass('IN','SAME.BO'));
 assert(!both.pass('US','SAME'));
 assert(!both.pass('IN','OTHER'));
 assert.match(both.explain('US','SAME'),/Outside Stage 2/);
 assert.match(both.explain('IN','NOTFOUND'),/Weekly stage unavailable/);
 const independent=guidanceTrends({...price,active:false},weekly);
 assert(independent.pass('IN','OTHER'));assert(independent.pass('US','OTHER'));
 assert(!independent.pass('US','SAME'));
 assert(!matchesTrend({ticker:'SAME'},independent));
 assert(!matchesTrend({market:'IN',ticker:'NOTFOUND'},independent));
 assert(guidanceTrends(price,{...weekly,enabled:false}).pass('US','SAME'));
 assert(!guidanceTrends({...price,active:false},{...weekly,enabled:false}).active);
 assert(!guidanceTrends(price,{...weekly,loading:true}).pass('IN','SAME'));
 const failed=guidanceTrends({...price,active:false},{...weekly,unavailable:'IN'});
 assert(!failed.pass('IN','OTHER'));assert(failed.pass('US','OTHER'));
 assert.deepEqual(guidanceTrends({...price,failed:['IN']},{...weekly,unavailable:'US, IN'}).failed,['IN','US']);
});
test('Saved Guidance screens and share URLs keep price and stage settings separate',()=>{
 for(const levels of [true,false])for(const stage2 of [true,false]){
  const query=boardQuery({...startView,f:{...startView.f,levels,stage2}});
  const actual=parseBoard(new URLSearchParams(query));
  assert.equal(actual.f.levels,levels);assert.equal(actual.f.stage2,stage2);
 }
 assert.equal(parseBoard(new URLSearchParams('levels=true')).f.stage2,undefined);
 assert.equal(parseBoard(new URLSearchParams('stage2=on')).f.stage2,undefined);
});
test('Bets uses weekly price stage, independent of the business ladder and EMA. Coverage counts match the eligible rows.',()=>{
 const full={market:'US',bets:[{t:'SAME',stage:2,ch:{c:12,ema200:10}},{t:'OTHER',stage:4,ch:{c:8,ema200:10}}],
   checked:[{t:'SAME',state:'listed'},{t:'OTHER',state:'listed'},{t:'THIN',state:'thin'},{t:'FAIL',state:'fail'}],scored:4,thin:1} as unknown as BetsAnswer;
 const gate={enabled:true,pass:(t:string,m:M)=>m==='US'&&['OTHER','THIN'].includes(t)};
 const result=stageBets(full,gate);
 assert.deepEqual(result.bets.map(b=>b.t),['OTHER']);assert.equal(result.bets.filter(above200).length,0);
 assert.equal(result.scored,2);assert.equal(result.thin,1);assert.equal(result.checked?.length,2);
 assert.equal(stageBets({...full,market:'IN'},gate).bets.length,0);
 assert.equal(stageBets({...full,checked:undefined},gate).scored,1);
 assert.equal(stageBets({...full,checked:[]},gate).scored,1);
 assert.equal(stageBets(full,{...gate,enabled:false}),full);
 assert.equal(full.scored,4);assert.equal(full.bets.length,2);
});
test('Business Change preserves listing identity when linked from Command Center',()=>{
 const venues=new Map([['SAME','BSE' as const],['OTHER','NSE' as const]]);
 assert.equal(stage.state(trendListing('SAME',venues,true),'IN'),'unknown');
 assert.equal(trendListing('SAME',venues,false),'SAME');
 assert.equal(stage.state(trendListing('OTHER',venues,true),'IN'),'pass');
});
