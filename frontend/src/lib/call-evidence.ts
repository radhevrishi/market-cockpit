import {parseTranscript} from './radar-speakers';

export interface Voice {
 milestone?:string;
 management?:{facts:number;confidence:number;risks:number;quote:string};
 analysts?:{praise:number;concern:number;quote:string};
}
const praise=/\b(?:congratulations|congrats|impressive|excellent|great (?:quarter|results|execution)|strong execution)\b/i;
const concern=/\b(?:concern(?:ed|s)?|downside|deteriorat\w*|disappoint\w*|missed|margin pressure|slowdown|weakness|delay(?:ed|s)?|headwinds?)\b/i;
const confidence=/\b(?:confident|on track|ahead of (?:plan|schedule)|strong visibility)\b/i;
const denial=/\b(?:not|no|never|lack|less|without|isn't|aren't)\s+(?:very |any |particularly )?$/i;
function affirmed(s:string,re:RegExp){
 const i=s.search(re);
 return i>=0&&!denial.test(s.slice(0,i));
}
const quantified=/(?:\d[\d,.]*\s*(?:%|bps\b|crores?\b|million\b|billion\b|units\b|tons?\b|customers?\b)|[$₹]\s*\d)/i;
export function readVoice(text:unknown):Voice|undefined{
 if(typeof text!=='string'||text.length<100)return;
 const s=text.slice(0,120000),p=parseTranscript(s);
 if(!p.ok)return;
 const m={facts:0,confidence:0,risks:0,quote:''},a={praise:0,concern:0,quote:''};
 let milestone:string|undefined;
 const seen=new Set<string>();
 for(const t of p.turns){
  if(t.role!=='MANAGEMENT'&&t.role!=='ANALYST')continue;
  const lines=s.slice(t.start,t.end).split(/(?<!\bRs\.)(?<=[.!?])\s+|\n+/);
  for(const raw of lines){
   const line=raw.trim().replace(/\s+/g,' ');
   if(!line||seen.has(line))continue;
   seen.add(line);
   if(t.role==='ANALYST'){
    const bad=affirmed(line,concern),good=affirmed(line,praise);
    if(bad)a.concern++;
    if(good)a.praise++;
    if((bad||good)&&(!a.quote||bad))a.quote=line.slice(0,220);
   }else{
    if(!milestone&&/\b(?:trial|phase (?:[123]|i{1,3})|clinical|enrolment|enrollment|commissioning|launch)\b/i.test(line)&&/\b(?:plan|will|expect|target|anticipate|aim)\w*\b/i.test(line)&&/\b(?:20\d\d|fy\s*\d{2}|q[1-4])\b/i.test(line))milestone=line.slice(0,240);
    const fact=quantified.test(line)&&/\b(?:reported|grew|increased|achieved|delivered|declined|stood at|recorded|sold|reached|commissioned|reduced|was|were)\b/i.test(line)&&!/\b(?:target|expect|will|could|forecast|plan)\b/i.test(line);
    if(fact)m.facts++;
    if(affirmed(line,confidence))m.confidence++;
    if(affirmed(line,concern))m.risks++;
    if(fact||(!m.quote&&(m.confidence||m.risks)))m.quote=line.slice(0,220);
   }
  }
 }
 if(!m.quote&&!a.quote&&!milestone)return;
 return {milestone,management:m.quote?m:undefined,analysts:a.quote?a:undefined};
}
export type Annual={day:string;end:string;eps:number|null;revenue:number|null};
export type PrintEvidence={horizon?:string;sales?:number;annual?:Annual;eps?:number;guide?:number;change?:number};
export function printEvidence(e:any):PrintEvidence|undefined{
 const out:PrintEvidence={};
 if(Number.isFinite(e?.callRevenueBeat))out.sales=e.callRevenueBeat;
 if(typeof e?.callAnnual?.end==='string'&&typeof e.callAnnual.day==='string')out.annual=e.callAnnual;
 if(!e?.eps_basis_note&&Number.isFinite(e?.eps_estimate)&&e.eps_estimate>=.1&&Number.isFinite(e.eps_surprise_pct))out.eps=e.eps_surprise_pct;
 const average=(xs:unknown,read:(v:any)=>unknown)=>{
  if(!Array.isArray(xs))return;
  const valid=xs.filter(x=>/^(?:revenue|sales|eps|adj_eps)$/i.test(String(x?.metric))).map(read).filter((n):n is number=>typeof n==='number'&&Number.isFinite(n));
  return valid.length?valid.reduce((a,b)=>a+b,0)/valid.length:undefined;
 };
 const g=average(e?.vs_guide?.for_quarter,x=>x.guide_mid>0?x.compare?.delta_pct:null);
 const c=average(e?.guide_change,x=>x.direction==='raised'?Math.abs(x.delta_pct??NaN):x.direction==='lowered'?-Math.abs(x.delta_pct??NaN):null);
 if(Array.isArray(e?.guide_change)){
  const periods=e.guide_change.filter((x:any)=>x?.direction==='raised'&&typeof x.period_label==='string').map((x:any)=>x.period_label.slice(0,30));
  if(periods.length)out.horizon=[...new Set(periods)].slice(0,5).join(', ');
 }
 if(g!=null)out.guide=g;
 if(c!=null)out.change=c;
 return Object.keys(out).length?out:undefined;
}

// Keep unassigned transcript facts separate from attributed speaker evidence.
export function transcriptLines(raw:unknown){
 if(typeof raw!=='string')return [];
 const lines=raw.slice(0,160000).replace(/\s+/g,' ').split(/(?<!\bRs\.)(?<=[.!?])\s+/);
 const hits:string[]=[];
 for(const re of [/\b(?:order book|backlog|orders? received)\b/i,/\b(?:capacity|utilisation|utilization|capex|commissioned)\b/i,/\b(?:margins?|ebitda|cash flow)\b/i,/\b(?:target|expect|guidance|outlook)\b/i,/\b(?:revenue|sales|profit)\b/i]){
  const line=lines.find(s=>s.length>=30&&s.length<=450&&!s.includes('?')&&!hits.includes(s)&&re.test(s)&&quantified.test(s));
  if(line)hits.push(line);
 }
 return hits;
}
export function exchangePdf(s:string){
 try{
  const u=new URL(s);
  return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&['www.bseindia.com','nsearchives.nseindia.com','nsearchives.nseindia.in','archives.nseindia.com','www.nseindia.com','www.sec.gov'].includes(u.hostname)&&/\.pdf$/i.test(u.pathname);
 }catch{return false}
}

// Resolve BSE's viewer only for its documented UUID filenames.
export function filingPdf(raw:string){
 if(exchangePdf(raw))return raw;
 try{
  const u=new URL(raw),name=u.searchParams.get('Pname');
  if(u.origin==='https://www.bseindia.com'&&!u.username&&!u.password&&/^\/stockinfo\/AnnPdfOpen\.aspx$/i.test(u.pathname)&&name&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.pdf$/i.test(name))
   return u.origin+'/xml-data/corpfiling/AttachHis/'+name;
 }catch{}
 return null;
}
