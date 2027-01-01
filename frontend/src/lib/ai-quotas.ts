// One short-lived counter document per UTC month. Deltas are applied together
// with the existing monthly USD reservation under the same advisory locks /
// Redis script. No user text or credentials belong in these counters.
export type QuotaRule={ field:string; amount:number; limit:number; type:'requests'|'tokens'|'usd' };
export type Quotas={key:string;rules:QuotaRule[];actualTokens?:number};
export type QuotaChange=[field:string,delta:number,limit:number];
export type AiBudgetMetric={name:string;used:number;limit:number;threshold:0|50|75|90|100};
export interface AiBudgetStatus {
  state:'ok'|'warning'|'blocked'|'unavailable'|'paused';
  day:string;month:string;metrics:AiBudgetMetric[];
}

export function quotaRules(day:string,feature:string,usd:number,tokens:number,monthCap:number,env:NodeJS.ProcessEnv):Quotas {
  const limit=(key:string,defaultValue:number,integer=false)=>{
    if(env[key]==null||env[key]==='')return defaultValue;
    const value=Number(env[key]);
    return Number.isFinite(value)&&value>=0&&(!integer||Number.isSafeInteger(value))?value:0;
  };
  const perDay=Math.min(monthCap,limit('AI_DAILY_CAP_USD',3));
  const perFeature=Math.min(perDay,limit('AI_FEATURE_DAILY_CAP_USD',1.50));
  const id=/^[a-z0-9._-]{1,64}$/i.test(feature)?feature.toLowerCase():'other';
  const rules:QuotaRule[]=[
    {field:day+':usd',amount:usd,limit:perDay,type:'usd'},
    {field:day+':requests',amount:usd>0?1:0,limit:limit('AI_DAILY_REQUESTS',500,true),type:'requests'},
    {field:day+':tokens',amount:tokens,limit:limit('AI_DAILY_TOKENS',2_000_000,true),type:'tokens'},
    {field:'requests',amount:usd>0?1:0,limit:limit('AI_MONTHLY_REQUESTS',8_000,true),type:'requests'},
    {field:'tokens',amount:tokens,limit:limit('AI_MONTHLY_TOKENS',30_000_000,true),type:'tokens'},
    {field:day+':feature:'+id,amount:usd,limit:perFeature,type:'usd'},
  ];
  return {key:'ai:limits:v1:'+day.slice(0,7),rules};
}

export function changes(q:Quotas,actualUsd?:number):string{
  return JSON.stringify(q.rules.map(({field,type,amount,limit}):QuotaChange=>{
    // Attempts always count, including provider refusals and fallback attempts.
    const delta=actualUsd==null?amount:type==='requests'?0:type==='usd'?actualUsd-amount:(q.actualTokens??amount)-amount;
    return [field,delta,limit];
  }));
}

export function validCounters(x:unknown):x is Record<string,number>{
  return !!x&&typeof x==='object'&&!Array.isArray(x)&&Object.entries(x).every(([key,v])=>
    /^(?:(?:\d{4}-\d\d-\d\d:)?(?:tokens|requests)|\d{4}-\d\d-\d\d:(?:usd|feature:[a-z0-9_.-]{1,64}))$/.test(key)
    &&typeof v==='number'&&Number.isFinite(v)&&v>=0);
}

/** Postgres counterpart of the Redis admission logic, called only under its transaction locks. */
export function changedQuotas(raw:string|null,payload:string,settle:boolean):string|null{
  const counters=raw==null?{}:JSON.parse(raw);
  if(!validCounters(counters))throw Error('Invalid AI counters');
  const changes:QuotaChange[]=JSON.parse(payload);
  for(const [field,delta,limit] of changes){
    const used=counters[field]??0;
    if(!Number.isFinite(delta)||!Number.isFinite(limit)||!Number.isFinite(used+delta)||limit<0||(!settle&&delta<0))throw Error('Invalid AI limit');
    if(!settle&&(used+delta>limit||delta===0&&used>=limit))return null;
    if(settle&&counters[field]==null)throw Error('Missing AI counter');
    counters[field]=Math.max(0,used+delta);
  }
  return JSON.stringify(counters);
}

export function budgetSummary(day:string,monthCap:number,monthUsed:number,q:Quotas,data:Record<string,number>,paused:boolean):AiBudgetStatus {
  const metric=(name:string,used:number,limit:number):AiBudgetMetric=>{
    const f=limit>0?used/limit:1;
    return {name,used,limit,threshold:f>=1?100:f>=0.9?90:f>=0.75?75:f>=0.5?50:0};
  };
  const names=['Daily USD','Daily requests','Daily tokens','Monthly requests','Monthly tokens'];
  const metrics=[metric('Monthly USD',monthUsed,monthCap),...q.rules.slice(0,5).map((r,i)=>metric(names[i],data[r.field]??0,r.limit))];
  const blocked=metrics.some(x=>x.threshold===100);
  const featureMax=Math.max(0,...Object.entries(data).filter(([k])=>k.startsWith(day+':feature:')).map(([,v])=>v));
  metrics.push(metric('Highest daily feature USD',featureMax,q.rules[5].limit));
  return {day,month:day.slice(0,7),metrics,state:paused?'paused':blocked?'blocked':metrics.some(x=>x.threshold)?'warning':'ok'};
}
