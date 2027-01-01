import {test} from 'node:test';
import assert from 'node:assert/strict';
import {refreshState,allowRecovery} from '../guidance-board/refresh';
import {boardOverflow} from '../guidance-board/overflow';
import {APP_JOBS,type JobCtx} from '../app-scheduler';
import type {GuReviewItem} from '../guidance-upgrades-types';

const H=3600000;
test('hourly timing checks both clocks through 2047, including leap day and New Year',()=>{
  for(let year=2027;year<=2047;year++){
    for(const now of [Date.UTC(year,0,1),Date.UTC(year,2,1)]){
      const builtAt=new Date(now-H).toISOString(),old=new Date(now-3*H).toISOString();
      const p={builtAt,sourceAt:builtAt};
      assert.equal(refreshState(p,now).warning,null);
      assert.equal(allowRecovery(false,p,undefined,now),false);
      assert.equal(refreshState({...p,sourceAt:old},now).source,true);
      assert.equal(refreshState({...p,builtAt:old},now).board,true);
      for(const date of ['invalid',new Date(now+H).toISOString()]){
        assert.ok(refreshState({builtAt,sourceAt:date},now).warning);
      }
    }
  }
});
test('cold starts and missed updates retry with backoff, passive screens never trigger builds',()=>{
  const now=Date.now(),date=new Date(now-6*H).toISOString(),old={sourceAt:date,builtAt:date};
  for(const p of [old,null]){
    assert.equal(allowRecovery(true,p,undefined,now),false);
    assert.equal(allowRecovery(false,p,undefined,now),true);
    assert.equal(allowRecovery(false,p,now-59000,now),false);
    assert.equal(allowRecovery(false,p,now-H/2,now),true);
  }
  assert.equal(allowRecovery(false,old,now-120000,now),false);
  assert.equal(allowRecovery(false,null,now-120000,now),true);
});
test('first guidance beyond the 600-row UI cap survives without including claims or duplicating the first page',()=>{
  const items=Array.from({length:604},(_,i):GuReviewItem=>({
    market:'IN',id:String(i),company:'Issuer',ticker:'TEST'+i,status:'first_guidance',figures:['Revenue growth 15%'],
    firstPoints:[{period:'FY47',metric:'REVENUE_GROWTH',low:15,high:15,midpoint:15,raw:'We expect FY47 revenue growth of 15%',isGrowthRate:true,unit:'%'}],
    sources:[],primarySourceUrl:'https://exchange.example/'+i,primarySourceState:'read_numbers_found',
    taxonomy:'first_guidance',reason:'',announcement_date:'2046-10-15'}));
  items[601].figures=[];
  items[602].announcement_date='2048-01-01';
  items[603].status='awaiting_numbers' as GuReviewItem['status'];
  const date='2046-10-20T00:00:00Z';
  const extra=boardOverflow([],items,{events:[],reviewQueue:items.slice(0,600)},date);
  assert.deepEqual(extra?.firsts.map(r=>[r.id,r.k]),[['600','INITIATE']]);
  assert.equal(boardOverflow([],items,{events:[],reviewQueue:items},date),undefined);
});
async function run(name:string,reply:(path:string)=>unknown){
  const paths:string[]=[];
  const ctx:JobCtx={slot:new Date(),deadline:Date.now()+1000,log:()=>{},sleep:async()=>{},
    call:async path=>{paths.push(path);return {status:200,ok:true,json:reply(path),text:'',error:null,ms:1};}};
  const result=await APP_JOBS.find(j=>j.name===name)!.run(ctx);
  return {paths,result};
}
test('scheduler rejects a saved copy or a stale source even on HTTP 200, still runs other market',async()=>{
  const stale=new Date(Date.now()-4*H).toISOString(),fresh=new Date().toISOString();
  const a=await run('refresh-guidance-upgrades',path=>path.includes('120D')?{servedFromSaved:true}:{ok:true});
  assert.equal(a.result.ok,false);
  assert.equal(a.paths.filter(p=>p.includes('force=1&brief=1')).length,2);
  const b=await run('guidance-board',path=>({sourceAt:path.includes('market=us')?stale:fresh,builtAt:fresh}));
  assert.equal(b.paths.length,2);
  assert.match(b.result.error??'',/Disclosure refresh overdue/);
  assert.ok((await run('guidance-board',()=>({builtAt:fresh,sourceAt:fresh}))).result.ok);
  assert.ok((await run('refresh-guidance-upgrades',()=>({ok:true}))).result.ok);
});
