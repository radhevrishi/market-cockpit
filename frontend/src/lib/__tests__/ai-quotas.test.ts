import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reserveBudget,settleBudget,type BudgetEval} from '../ai-budget';
import {quotaRules,budgetSummary,type Quotas} from '../ai-quotas';
import {runScript,scriptKind} from '../kv-pg';

const day='2027-01-01';
const quota=(env:Record<string,string>={},when=day,feature='sample')=>quotaRules(when,feature,0.2,100,60,env as NodeJS.ProcessEnv);
const input=(quotas:Quotas)=>({spentKey:'spent',reservedKey:'held',spentFloor:0,cap:60,ttl:3600,month:'2027-01',estimate:0.2,quotas});

// Execute the real Postgres reservation/settlement branches with a serialized
// transaction boundary and rollback on failure, without any configured DB.
function memory(){
  let store=new Map<string,string>(),lock=Promise.resolve();
  const evaluate:BudgetEval=(script,keys,args)=>{
    const task=lock.then(async()=>{
      const tx=new Map(store),kind=scriptKind(script);
      assert.ok(kind);
      const result=await runScript(kind,{
        get:async k=>tx.get(k)??null,set:async(k,v)=>{tx.set(k,v);},
      },keys,args);
      store=tx;
      return result;
    });
    lock=task.then(()=>{},()=>{});
    return task;
  };
  return {evaluate,raw:()=>store,counters:()=>JSON.parse(store.get(quota().key)??'{}') as Record<string,number>};
}

test('simultaneous work cannot overspend any gate, rejected requests leave no partial writes',async()=>{
  for(const [key,value] of Object.entries({
    AI_DAILY_REQUESTS:'2',AI_MONTHLY_REQUESTS:'2',AI_DAILY_TOKENS:'200',AI_MONTHLY_TOKENS:'200',
    AI_DAILY_CAP_USD:'0.4',AI_FEATURE_DAILY_CAP_USD:'0.4',
  })){
    const m=memory(),p=input(quota({[key]:value}));
    const admissions=await Promise.all(Array.from({length:50},()=>reserveBudget(p,m.evaluate)));
    assert.equal(admissions.filter(x=>x.allowed).length,2,key);
    assert.ok(admissions.filter(x=>!x.allowed).every(x=>x.reason==='cap'&&x.quota));
    assert.equal(m.raw().get('held'),'0.4');
    assert.equal(m.counters().requests,2);assert.equal(m.counters().tokens,200);
    assert.equal(m.raw().size,5);
  }
});
test('settlement exchanges reserved dollars and tokens once and retains request usage even on a refusal',async()=>{
  const m=memory(),p=input(quota()),r=(await reserveBudget(p,m.evaluate)).reservation!;
  r.quotas!.actualTokens=15;
  const duplicate=structuredClone(r);
  assert.equal(await settleBudget(r,0.03,3600,m.evaluate),true);
  assert.equal(await settleBudget(duplicate,0.03,3600,m.evaluate),true);
  const c=m.counters();
  assert.equal(c.tokens,15);assert.equal(c[day+':tokens'],15);assert.equal(c.requests,1);
  assert.ok(Math.abs(c[day+':usd']-0.03)<1e-8);
  assert.ok(Math.abs(c[day+':feature:sample']-0.03)<1e-8);
  const retry=(await reserveBudget(input(quota()),m.evaluate)).reservation!;
  retry.quotas!.actualTokens=0;
  assert.ok(await settleBudget(retry,0,3600,m.evaluate));
  assert.equal(m.counters().requests,2);assert.equal(m.counters().tokens,15);
});
test('another feature retains its own budget and new days share monthly counters',async()=>{
  const m=memory(),config={AI_FEATURE_DAILY_CAP_USD:'0.2',AI_MONTHLY_REQUESTS:'3'};
  const gate=(when:string,f:string)=>reserveBudget(input(quota(config,when,f)),m.evaluate);
  assert.ok((await gate(day,'one')).allowed);
  assert.equal((await gate(day,'one')).allowed,false);
  assert.ok((await gate(day,'two')).allowed);
  assert.ok((await gate('2027-01-02','one')).allowed);
  assert.equal((await gate('2027-01-03','three')).quota,'requests');
  assert.equal(m.counters()[day+':requests'],2);assert.equal(m.counters().requests,3);
  assert.notEqual(quota({},'2027-02-01').key,quota().key);
});
test('zero or malformed limits, corrupt counters and lost settlement state fail closed',async()=>{
  const m=memory();
  for(const v of ['0','NaN','-1','1.25','Infinity'])assert.equal((await reserveBudget(input(quota({AI_DAILY_REQUESTS:v})),m.evaluate)).allowed,false);
  for(const [key,value] of [['held','oops'],['spent','-0.1'],[quota().key,'{}]'],[quota().key,'{"tokens":-1}']]){
    m.raw().set(key,value);
    assert.equal((await reserveBudget(input(quota()),m.evaluate)).reason,'store');
    m.raw().delete(key);
  }
  const r=(await reserveBudget(input(quota()),m.evaluate)).reservation!;
  m.raw().delete(quota().key);
  assert.equal(await settleBudget(r,0,3600,m.evaluate),false);
  assert.equal(m.raw().get('held'),'0.2');
});
test('in-flight budget warnings use all four thresholds, per-feature ceilings do not pause unrelated work',()=>{
  for(const threshold of [0,50,75,90,100]){
    const s=budgetSummary(day,100,threshold,quota(),{},false);
    assert.equal(s.metrics[0].threshold,threshold);
    assert.equal(s.state,threshold===100?'blocked':threshold?'warning':'ok');
  }
  assert.equal(budgetSummary(day,100,5,quota(),{[day+':feature:private']:1.5},false).state,'warning');
  assert.equal(budgetSummary(day,100,0,quota(),{},true).state,'paused');
});
