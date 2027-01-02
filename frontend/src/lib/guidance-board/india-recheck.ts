import type {GuidanceDoc,GuidanceDocIndexRow} from '../guidance-docs-types';
import {forwardedFiling,forwardedTranscript} from '../exchange-call-proof';
import {parseTranscript} from '../radar-speakers';

type Checked={key:string;quotes:string[];status:'checked'|'partial'|'missing';retry?:number};
export type RecheckState={v:1;items:Checked[]};
const stamp=(d:GuidanceDocIndexRow)=>[d.docId,d.ticker,d.filedAt,d.textChars,d.textBytes,d.url,d.revisionParser].join('|');
const MAX=20;
const flat=(s:string)=>s.replace(/\s+/g,' ').trim();

// Review only uninterrupted management speech. A saved excerpt may join
// several disjoint passages, so never transfer a speaker across a gap.
export function checkTranscript(d:GuidanceDoc,x:GuidanceDocIndexRow,parse:(s:string)=>string[]):string[] {
  if(!d.text||d.docId!==x.docId||d.market!=='IN'||d.ticker!==x.ticker||d.url!==x.url||
    d.filedAt!==x.filedAt||d.kind!=='TRANSCRIPT'||d.forwarded||x.forwarded||forwardedTranscript(d.text)||
    forwardedFiling(d.url,d.ticker,d.filedAt.slice(0,10),d.kind)||d.text.length>30000)return [];
  const text=flat(d.text);
  const speakers=parseTranscript(text);
  if(!speakers.ok)return [];
  const turns=speakers.turns.filter(t=>t.role==='MANAGEMENT').map(t=>text.slice(t.start,t.end).split('[…]')[0]);
  return [...new Set(parse(d.text).filter(q=>q&&q.length<=800&&turns.some(t=>t.includes(flat(q)))))].slice(0,4);
}

// Process each available historical call once per version of the parser.
// New filings are handled on ingestion. No PDF downloads, model or new job.
export async function replayIndia(index:readonly GuidanceDocIndexRow[],old:RecheckState|undefined,
  today:string,cutoff:string,priority:Set<string>,load:(id:string)=>Promise<GuidanceDoc|null>,parse:(s:string)=>string[],
  now=Date.now(),until=Date.now()+5000){
  const eligible=index.filter(x=>x.market==='IN'&&x.ticker&&x.kind==='TRANSCRIPT'&&!x.forwarded&&x.revisionParser!==1&&
    x.filedAt.slice(0,10)>=cutoff&&x.filedAt.slice(0,10)<=today&&!x.revisionQuotes?.length&&x.textBytes!==0&&
    !!x.url?.startsWith('https://')&&/^[0-9a-f]{20}$/.test(x.docId)&&x.textChars>0&&x.textChars<=30000)
    .sort((a,b)=>Number(priority.has(b.ticker!))-Number(priority.has(a.ticker!))||b.filedAt.localeCompare(a.filedAt)).slice(0,2500);
  const valid=new Set(eligible.map(stamp));
  const checked=new Map((old?.v===1?old.items:[]).filter(x=>valid.has(x.key)).map(x=>[x.key,x]));
  const todo=eligible.filter(x=>!checked.has(stamp(x))||(checked.get(stamp(x))?.retry??Infinity)<=now);
  let reads=0;
  for(const x of todo){
    if(reads>=MAX||Date.now()>=until)break;
    reads++;
    const key=stamp(x);
    try{
      const d=await load(x.docId);
      if(!d?.text)throw Error('Unavailable');
      const quotes=checkTranscript(d,x,parse);
      const partial=d.text.includes('[…]')||!!d.originalChars&&d.originalChars>d.text.length;
      checked.set(key,{key,quotes,status:partial?'partial':'checked'});
    }catch{
      checked.set(key,{key,quotes:[],status:'missing',retry:now+86400000});
    }
  }
  const state:RecheckState={v:1,items:[...checked.values()]};
  const counts={eligible:eligible.length,pending:eligible.length-checked.size,partial:0,missing:0,matched:0};
  for(const x of state.items){
    if(x.status==='missing')counts.missing++;
    if(x.status==='partial')counts.partial++;
    if(x.quotes.length)counts.matched++;
  }
  return {state,counts,index:index.map(x=>{
    const quotes=x.market==='IN'&&x.kind==='TRANSCRIPT'&&!x.forwarded&&x.revisionParser!==1&&!x.revisionQuotes?.length?checked.get(stamp(x))?.quotes:null;
    return quotes?.length?{...x,revisionQuotes:quotes}:x;
  })};
}
