import type { Raw } from './bets-catalyst';
export const topics=['Missed catalyst','Capacity & cash conversion','Pricing power & concentration','Management delivery','Downside & next review'];
export function verifyReview(input:unknown,docs:Raw[]){
  if(!Array.isArray(input))throw Error('Missing findings');
  return topics.map(topic=>{
    const f=input.find(v=>v?.topic===topic);
    const d=Number.isInteger(f?.source)?docs[f.source-1]:undefined;
    if(!d || typeof f.quote!=='string'||f.quote.trim().length<12||f.quote.length>260||
      !d.text.includes(f.quote)||typeof f.analysis!=='string'||!f.analysis.trim()||f.analysis.length>500)
      return {topic,analysis:'Unknown · check the latest filing or call.',citation:null};
    return {topic,analysis:String(f.analysis),citation:{quote:String(f.quote),date:d.d,src:d.src,url:d.url&&/^https?:\/\//i.test(d.url)?d.url:null}};
  });
}

export type Finding=ReturnType<typeof verifyReview>[number];
export type Reviewed={ticker:string;state:'checked'|'cached'|'missing'|'failed';findings:Finding[];date:string};
export type Batch={id:string;total:number;updated:number;phase:'running'|'paused'|'complete';note:string;results:Reviewed[]};
export function evidenceFor(input:Raw[]){
 const distinct=new Map<string,Raw>();
 for(const x of input){
   if(x?.own!==true||typeof x.text!=='string'||typeof x.src!=='string'||x.text.trim().length<12)continue;
   const text=x.text.trim().slice(0,440);
   const prev=distinct.get(text);
   if(!prev||String(x.d||'')>String(prev.d||''))distinct.set(text,{...x,text});
 }
 return [...distinct.values()].sort((a,b)=>String(b.d||'').localeCompare(String(a.d||''))).slice(0,12);
}
export function batchFindings(ticker:string,input:unknown,docs:Raw[]):Finding[]|null{
 if(!Array.isArray(input))return null;
 const matches=input.filter(v=>v?.ticker===ticker);
 if(matches.length!==1||!Array.isArray(matches[0].findings))return null;
 const found=verifyReview(matches[0].findings,docs).filter(x=>x.citation);
 return !found.length&&matches[0].findings.length?null:found;
}
export function remaining(symbols:string[],results:Reviewed[]){
 const done=new Set(results.filter(x=>x.state!=='failed').map(x=>x.ticker));
 return [...new Set(symbols)].filter(t=>!done.has(t));
}
export function phaseOf(job:Batch,now:number){
 return job.phase==='running'&&now-job.updated>150000?'paused':job.phase;
}
