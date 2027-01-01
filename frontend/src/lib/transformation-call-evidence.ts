import {scanCall} from './call-brief';
import {additionalLeads} from './call-transformation';
import {reviewedSignals,verifiedCallSources} from './verified-call-sources';
import {inResultWindow,manifestCall} from './call-discovery';
import type {Source,CallTopic} from './transformation-rank';
import type {BookMarket} from './results-book';

// Retain the distinction between page-reviewed call evidence and an ordinary
// pattern match. Neither adds any points to the filing driver count. All
// inputs here are already stored locally. No network or AI work per ticker.
const indexed=new Map<string,(typeof verifiedCallSources)[number][]>();
for(const source of verifiedCallSources){
 // Includes secondary transcripts. reviewedSignals requires their exact
 // ticker, date and source URL instead of the primary manifest digest.
 const saved=indexed.get(source.ticker)??[];
 saved.push(source);indexed.set(source.ticker,saved);
}

export const isCallExcerpt=(line:Source)=>line.source==='Concall / presentation';

export function callTopics(market:BookMarket,ticker:string,fd:string,q:string|null,lines:readonly Source[],at:number){
 const out:CallTopic[]=[];
 const recent=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&s>=fd&&Date.parse(s)<=at&&Date.parse(s)-Date.parse(fd)<=30*86400000;
 if(market==='IN'){
  const today=new Date(at).toISOString().slice(0,10);
  // manifestCall checks publication availability. inResultWindow also
  // admits an on-time event with a verified short filing lag.
  const sources=(indexed.get(ticker)??[]).filter(s=>s.day>=fd&&Date.parse(s.day)<=at).sort((a,b)=>b.day.localeCompare(a.day));
  for (const source of sources) {
   const d=manifestCall(source,today);
   if(!d||d.ticker!==ticker||!inResultWindow(d,fd,q))continue;
   const reviewed=reviewedSignals(ticker,source.day,source.url);
   if(!reviewed)continue;
   for(const signal of reviewed){
    out.push({date:source.day,source:('pdfSha256' in source?'Call p. ':'Secondary call p. ')+signal.page,url:source.url.split('#')[0]+'#page='+signal.page,
      text:signal.why,id:signal.id,state:signal.state});
   }
   // A negative review overrides an incidental keyword in the same filing.
   return out;
  }
 }
 const seen=new Set<number>();
 for(const line of lines.filter(l=>isCallExcerpt(l)&&recent(l.date)).sort((a,b)=>b.date.localeCompare(a.date))){
  // These excerpts can come from either a presentation or a transcript.
  // No speaker is known. Keep them as leads, including the scanner's hits.
  const text=line.text.slice(0,500);
  const hits=scanCall(text,false).entries.filter(e=>e.kind!=='Risk'&&e.kind!=='Outlook').flatMap(e=>e.ids);
  for(const id of [...hits,...additionalLeads(text)]){
   if(seen.has(id))continue;
   seen.add(id);
   out.push({date:line.date,source:line.source,text,id,state:'lead'});
  }
 }
 return out;
}
