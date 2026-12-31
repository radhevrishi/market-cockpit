import type {ListItem,BookMarket} from './results-book';

// Deliberately exclude routine quote ticks. A changed setup, earnings revision or
// new guidance deserves a fresh review even within the same fiscal quarter.
const labels={
  fd:'Filed',q:'Period',tier:'Grade',sg:'Sales growth %',pg:'Profit growth %',
  turn:'Turnaround',om:'Operating margin %',cash:'Cash / profit ×',gd:'Guidance',ok:'Criteria',ph:'Setup'
};
type Fact=keyof typeof labels;
const fields=Object.keys(labels) as Fact[];
export type Receipt={at:string;asOf:string;facts:Partial<Pick<ListItem,Fact>>;relative?:number};
export const receiptId=(m:BookMarket,t:string)=>'mc:result-review:v1:'+m+':'+t;
export function receipt(row:ListItem,asOf:string,at:string):Receipt{
  return {at,asOf,relative:row.sx,facts:Object.fromEntries(fields.map(k=>[k,row[k]]))};
}
export function readReceipt(value:string|null):Receipt|undefined{
  if(!value)return;
  const r=JSON.parse(value);
  if(typeof r?.relative!=='undefined'&&!Number.isFinite(r.relative)||!Number.isFinite(Date.parse(r?.at))||!Number.isFinite(Date.parse(r.asOf))||!r.facts||typeof r.facts!=='object'||
     fields.some(k=>r.facts[k]!=null&&!['number','string'].includes(typeof r.facts[k])))throw Error('Unreadable review');
  return r;
}
export function reviewChanges(previous:Receipt,row:ListItem){
  return fields.flatMap(k=>{
    const old=previous.facts[k]??null,now=row[k]??null;
    return old===now?[]:[labels[k]+' '+(old??'unavailable')+' → '+(now??'unavailable')];
  });
}
