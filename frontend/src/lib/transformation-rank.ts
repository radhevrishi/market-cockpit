import {classify,evidenceOf,disputedOrder} from './patterns';
export const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export const symbolKey=(s:string)=>String(s||'').trim().toUpperCase().replace(/^(NSE|BSE|NYSE|NASDAQ):/,'').replace(/\.(NS|BO)$/,'');
export function trend(px:unknown,ema:unknown){
  if(!finite(px)||!finite(ema)||px<=0||ema<=0)return 'unknown';
  return px>ema?'above':'below';
}
export type Source={text:string;date:string;source:string;url?:string};
export type Fact=Source&{patterns:number[];observed?:number[];stage:number|null;checks:number[]};
export function evidence(lines:Source[],at:number){
 const seen=new Set<string>(),facts:Fact[]=[],gaps:Source[]=[];
 let dated=0,undated=0,expired=0;
 for(const line of [...lines].sort((a,b)=>String(b?.date).localeCompare(String(a?.date)))){
  if(!line||typeof line.text!=='string'||!line.text.trim())continue;
  const age=at-Date.parse(line.date);
  if(!finite(age)){undated++;continue}
  if(age<0||age>365*86400000){expired++;continue}
  const text=line.text.trim().slice(0,500),key=text.toLowerCase().replace(/\s+/g,' ');
  if(!key||seen.has(key))continue;
  seen.add(key);dated++;
  const observed=new Set<number>();
  const c=classify(text,observed),checks=evidenceOf(text);
  if(c.patterns.length||c.stage||checks.length)facts.push({...line,text,...c,observed:[...observed],checks});
  if(!c.patterns.length&&text.length>=45&&gaps.length<2)gaps.push({...line,text});
 }
 return {facts,gaps,dated,undated,expired};
}
// Related changes and multiple labels from one statement cannot each earn points.
const family=[0,1,2,3,4,5,6,6,0,7,7,4,8,9,10];
export function breadth(facts:Fact[]){
 const ids=[...new Set(facts.flatMap(f=>f.patterns))];
 // Match each driver family to its own statement, even when statements overlap.
 const owner=new Map<number,Fact>();
 function assign(f:Fact,seen:Set<number>):boolean{
  for(const id of f.patterns){
   const group=family[id];
   if(seen.has(group))continue;
   seen.add(group);
   const other=owner.get(group);
   if(!other||assign(other,seen)){owner.set(group,f);return true}
  }
  return false;
 }
 for(const f of facts)assign(f,new Set());
 return {ids,count:owner.size};
}
type Numbers={sg?:number|null;pg?:number|null;om?:number|null;omp?:number|null;opmChange?:number;pe?:number|null;gd?:string|null;ok?:string|null;turn?:string|null;tier:string;fin?:boolean};
export function rank(x:Numbers,cash:number|null,roce:number|null,facts:Fact[]){
 const {ids,count}=breadth(facts);
 const milestones=[...new Set(facts.flatMap(f=>f.observed??(f.stage?[f.stage]:[])))].sort((a,b)=>a-b);
 const margin=marginDelta(x);
 const checks=[...new Set(facts.flatMap(f=>f.checks))];
 const growth=finite(x.sg)&&x.sg>=15,profit=finite(x.pg)&&x.pg>=20&&!x.turn;
 const risks=[
  x.gd==='lowered'?'Guidance cut':'',x.ok==='fail'?'Preset missed':'',finite(x.pe)&&x.pe<=0?'Non-positive P/E':'',
  x.tier==='AVOID'?'Avoid grade':'',x.turn==='loss'||x.turn==='toloss'?'Loss':'',
  !x.fin&&finite(cash)&&cash<0.8?'Cash conversion below 0.8':'',
  finite(margin)&&margin<0?'Margin contraction':'',
  finite(x.pe)&&x.pe>50?'P/E above 50':''
 ].filter(Boolean);
 const points={
  Breadth:Math.min(25,count*7),
  Execution:Math.min(20,checks.length*2+(milestones.some(i=>i>=5)?8:0)),
  Earnings:(growth?8:0)+(profit?8:0)+(finite(margin)&&margin>0?4:0),
  Quality:(!x.fin&&finite(cash)&&cash>=0.8?8:0)+(!x.fin&&finite(roce)&&roce>=15?7:0),
  Guidance:x.gd==='raised'?10:0,
  Valuation:finite(x.pe)&&x.pe>0&&x.pe<=30?10:finite(x.pe)&&x.pe>30&&x.pe<=50?5:0,
 };
 const score=Object.values(points).reduce((a,b)=>a+b,0);
 return {score,points,risks,checks,margin,ids,count,milestones,priority:count>=3&&growth&&profit&&!risks.length&&
  (x.tier==='BLOCKBUSTER'||x.tier==='STRONG')&&points.Quality===15&&points.Valuation>0};
}
export type CallTopic=Source&{id:number;state:'reported'|'plan'|'risk'|'lead'};
export type Research={callTopics?:CallTopic[];pledge?:number|null;forensic?:number|null;de?:number|null;projects?:Project[];notices?:Notice[];t:string;facts:Fact[];cash:number|null;roce:number|null;url:string|null;gap?:Source;dated?:number;undated?:number;expired?:number;accel?:number|null};
export type Suggestion={t:string;id:number;text:string};
export type ResearchAnswer={v:string;checkedAt?:string;at:string|null;rows:Research[];eligible:number;ai:Suggestion[]|null;configured:boolean;warnings:string[];reviewed:number;waiting:number;batchId:string};
export function checkedLeads(raw:unknown,rows:Research[]){
 const seen=new Set<string>(),out:Suggestion[]=[];
 if(Array.isArray(raw))for(const item of raw){
  const row=rows.find(r=>r.t===item?.t);
  if(!row?.gap||seen.has(row.t)||!Number.isInteger(item.id)||item.id<0||item.id>=15||
    typeof item.text!=='string'||item.text.trim().length<20||!row.gap.text.includes(item.text))continue;
  seen.add(row.t);out.push({t:row.t,id:item.id,text:item.text});
 }
 return out;
}

// Compare like quarters YoY. A single quarter of margin gains does not prove a mix change.
export function salesAcceleration(q:unknown){
 if(!Array.isArray(q)||q.length<6)return null;
 const n=q.length,[now,prev,base,prior]=[q[n-1],q[n-2],q[n-5],q[n-6]];
 if(![now,prev,base,prior].every(x=>finite(x)&&x>0))return null;
 const change=(now/base-prev/prior)*100;
 return finite(change)?Math.round(change*10)/10:null;
}
export function marginDelta(x:Pick<Numbers,'fin'|'om'|'omp'|'opmChange'>){
 if(x.fin)return null;
 if(finite(x.opmChange))return x.opmChange;
 return finite(x.om)&&finite(x.omp)?Math.round((x.om-x.omp)*10)/10:null;
}
export function measured(x:Numbers,accel?:number|null){
 const out:string[]=[];
 if((marginDelta(x)??0)>0)out.push('Margin expanded');
 if(finite(accel)&&accel>0&&finite(x.sg)&&x.sg>0)out.push('Sales accelerated');
 if(x.gd==='raised')out.push('Guidance raised');
 if(x.turn==='profit')out.push('Back to profit');
 if(finite(x.sg)&&x.sg>=15&&finite(x.pg)&&x.pg>=20&&!x.turn)out.push('Sales + profit growth');
 return out;
}

export type Project={date:string;first:string;stage:string;amount:string;scale:string;use:number|null;due:string|null;delays:number;product:string;source:string;url?:string};
export type Notice=Source&{id:number};
const topics:[number,RegExp][]=[
 [4,/\b(?:capacity (?:addition|expansion|augmentation)|expansion of (?:production |manufacturing )?capacity|capital expenditure|greenfield project|brownfield expansion)\b/i],
 [5,/\b(?:receipt of (?:an? )?order|award of (?:an? )?(?:contract|order)|purchase order|letter of award|order win)\b/i],
 [7,/\b(?:acquisition of|business acquisition|merger with|scheme of amalgamation)\b/i],
 [10,/\bexport (?:order|contract)\b/i],
 [1,/\b(?:cdmo|crams) (?:agreement|contract|partnership)\b/i],
 [11,/\bcapacity utili[sz]ation\b/i],
 [9,/\b(?:market entry|entry into (?:a )?new market)\b/i],
];
export function noticesOf(lines:Source[],at:number){
 const seen=new Set<string>(),out:Notice[]=[];
 for(const line of lines){
  const age=at-Date.parse(line.date);
  if(!finite(age)||age<0||age>365*86400000||!line.text||disputedOrder(line.text)||/\b(?:cancel\w*|terminated|denied|withdrawn|rumou?r|no|not|clarification|tax order|penalty)\b/i.test(line.text))continue;
  for(const [id,re] of topics)if(re.test(line.text)){
   const k=line.date+':'+id;
   if(!seen.has(k)){seen.add(k);out.push({...line,id,text:line.text.slice(0,480)})}
  }
 }
 return out.sort((a,b)=>b.date.localeCompare(a.date));
}
