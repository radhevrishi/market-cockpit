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
