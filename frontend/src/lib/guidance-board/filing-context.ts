import type { AutoBrief } from '../call-auto-generate';
import type { GuidanceDocIndexRow } from '../guidance-docs-types';
import type { GbRow } from './types';
import reviewed from './filing-context.json';

export type FilingNote={kind:string;body:string;page:number;speaker?:string};
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();
const location=(url:string)=>url.split('#')[0].replace(/^https:\/\/nsearchives\.nseindia\.com\//,'https://nsearchives.nseindia.in/');

// Keep at most two short, page-linked pieces of context during normal
// ingestion. A call topic is never treated as the reason for a revision.
export function retainContext(brief?:AutoBrief):FilingNote[]{
  if(!brief?.points?.length)return [];
  const notes:FilingNote[]=[];
  for(const kind of ['Order book','Growth drivers','Capacity','Margins','Risk']){
    const p=brief.points.find(p=>p.title===kind && Number.isInteger(p.page) && p.page!>0 &&
      p.body.length>=32 && p.body.length<=350 && /\d/.test(p.body) &&
      !/\?|\b(?:congrats|congratulations|could you|can you|analyst|question|operator|thanks for)\b/i.test(p.body)&&
      !/\b(?:analyst|question|unknown|unverified|operator|moderator)\b/i.test(p.speaker)&&!!p.speaker?.trim()&&
      !notes.some(x=>x.body===clean(p.body)));
    if(!p)continue;
    notes.push({kind:kind==='Growth drivers'?'Operations':kind,body:clean(p.body),page:p.page!,speaker:p.speaker.slice(0,70)});
    if(notes.length===2)break;
  }
  return notes;
}

// Exact source identity only. A filing in a similar week, a forwarded
// transcript or a different listing cannot supply context for this target.
export function linkContext(rows:GbRow[],docs:readonly GuidanceDocIndexRow[],today:string){
  const indexed=new Map<string,GuidanceDocIndexRow>();
  for(const d of docs){
    if(d.market!=='IN'||d.kind!=='TRANSCRIPT'||!d.ticker||!d.revisionContext?.length||d.forwarded||!d.url)continue;
    const k=d.ticker+'|'+location(d.url);
    if(!indexed.has(k))indexed.set(k,d);
  }
  for(const r of rows){
    if(r.m!=='IN'||!r.src.u?.startsWith('https://')||r.src.primary===false||r.d>today||r.k==='UNSURE')continue;
    const url=location(r.src.u),item=(reviewed as Record<string,{url:string;notes:FilingNote[]}>)[r.t];
    if(item?.url&&location(item.url)===url){r.context=item.notes;continue;}
    const doc=indexed.get(r.t+'|'+url);
    if(!doc||doc.filedAt.slice(0,10)>today||r.d!==(doc.timing?.held||doc.filedAt.slice(0,10)))continue;
    const notes=doc.revisionContext!.filter(x=>Number.isInteger(x.page)&&x.page>0&&x.body&&x.body.length<=350&&
      !r.ch.some(c=>c.quote&&clean(c.quote).includes(x.body))).slice(0,2);
    if(notes.length)r.context=notes;
  }
}
