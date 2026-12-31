import { QUESTIONS, type BetMarket, type QId } from './bets';
import type { Commitment } from './library-history';

// Evidence reviews are independent of score overrides and the original Proof decision.
// Persist references and version fingerprints only. Quotes are read from the authorised
// response each time so withdrawn material never reappears from browser storage.
export const conditions = ['Check for a guidance cut or withdrawal', 'Verify delivery against the target',
  'Check for delays or cancellation', 'Recheck the assumptions behind the thesis'] as const;
export const positions = ['Challenges the thesis', 'Needs more evidence', 'Supports the thesis'] as const;
type Ref = Pick<Commitment,'doc'|'version'|'period'|'index'|'date'|'family'|'key'|'metric'>;
export type Observation = { ref:Ref; digest:string };
export type ReviewEvent = {
  q:QId; at:string; action:'pin'|'review'|'stop'; target:Ref;
  condition:typeof conditions[number]; position:typeof positions[number]; seen:Observation[];
};
export const reviewKey=(market:BetMarket,ticker:string)=>'mc:bets:passages:v1:'+market+':'+ticker.toUpperCase();
export const companyQuestions=QUESTIONS.filter(q=>q.side==='company');
export function companyQuestion(id:string|null) { return companyQuestions.find(q=>q.id===id); }
export function libraryLink(market:BetMarket,ticker:string,question?:QId,r?:Ref){
  const params=new URLSearchParams({tab:'library',market,ticker});
  if(question) params.set('question',question);
  if(r) for(const [k,v] of Object.entries({doc:r.doc,version:r.version,period:r.period,passage:String(r.index)})) params.set(k,v);
  return '/concall-intel?'+params+'#commitments';
}
export const betLink=(market:BetMarket,symbol:string,question:QId)=>'/bets?'+new URLSearchParams({market,symbol,question})+'#question-review';
export const toRef=({doc,version,period,index,date,family,key,metric}:Commitment):Ref=>
  ({doc,version,period,index,date,family,key,metric});
export const samePassage=(a:Ref,b:Ref)=>a.doc===b.doc && a.index===b.index && a.version===b.version &&
  a.family===b.family && a.period===b.period && a.key===b.key;
// A missing basis can signal a withdrawal. Surface it for review, never imply comparability.
export const related=(a:Ref,b:Ref)=>a.family===b.family && a.period===b.period && (!a.key || !b.key || a.key===b.key);
function validRef(v:Ref,market:string,ticker:string){
  let family:unknown;
  try { family=JSON.parse(v.family); } catch { return false; }
  return Array.isArray(family) && family[0]===market && family[1]===ticker && !!family[2] && family[3]===v.period &&
    typeof v.doc==='string' && v.doc.length>0 && Number.isInteger(v.index) && v.index>=0 &&
    typeof v.metric==='string' && typeof v.period==='string' && (v.key===null || typeof v.key==='string') &&
    Number.isFinite(Date.parse(v.date)) && Number.isFinite(Date.parse(v.version));
}
export function readEvents(raw:string|null,market:BetMarket,ticker:string):ReviewEvent[]{
  const items=JSON.parse(raw??'[]');
  if(!Array.isArray(items) || !items.every((x:ReviewEvent)=>x && companyQuestion(x.q) && Number.isFinite(Date.parse(x.at)) &&
    ['pin','review','stop'].includes(x.action) && conditions.includes(x.condition) && positions.includes(x.position) &&
    validRef(x.target,market,ticker) && Array.isArray(x.seen) && x.seen.length>0 &&
    x.seen.every(y=>validRef(y.ref,market,ticker) && related(x.target,y.ref) && /^[a-f0-9]{64}$/.test(y.digest))))
    throw Error('Unreadable passage review');
  return items;
}
export function latestReviews(items:ReviewEvent[]){
  const active=new Map<QId,ReviewEvent>();
  for(const item of items) {
    if(item.action==='stop') active.delete(item.q);
    else active.set(item.q,item);
  }
  return active;
}
export async function observe(rows:Commitment[],market:BetMarket,ticker:string) {
  return Promise.all(rows.map(async row=>{
    const ref=toRef(row);
    if(!validRef(ref,market,ticker)) throw Error('Issuer or version unavailable');
    const o=row.outcome;
    const value=JSON.stringify([ref,row.label,row.quote,row.speaker,row.url,row.change,row.hold,row.supersededBy,
      row.range?.low,row.range?.high,o?.text,o?.quote,o?.url,o?.date]);
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    return {ref,digest:Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')};
  }));
}

export function evidenceStatus(pin:ReviewEvent, now:Observation[], rows:Commitment[], partial=false) {
  const relevant=now.filter(o=>related(pin.target,o.ref));
  const seen=new Set(pin.seen.map(o=>o.digest)), current=new Set(relevant.map(o=>o.digest));
  const added=relevant.filter(o=>!seen.has(o.digest));
  const lost=pin.seen.filter(o=>!current.has(o.digest));
  const target=relevant.find(o=>samePassage(pin.target,o.ref));
  const old=added.some(o=>pin.seen.some(prev=>o.ref.doc===prev.ref.doc && Date.parse(o.ref.version)<Date.parse(prev.ref.version)));
  const changed=rows.filter(r=>added.some(a=>samePassage(a.ref,r)));
  const conflict=changed.find(r=>/conflict|disagree|withdraw|delay|missed|lowered/i.test([r.change,r.hold,r.outcome?.text].join(' ')));
  const updated=added.some(o=>lost.some(prev=>prev.ref.doc===o.ref.doc));
  const reason=old ? 'Older extraction returned. Refresh before reviewing.' :
    conflict ? [conflict.change,conflict.hold,conflict.outcome?.text].filter(Boolean).join(' · ') :
    updated ? 'Passage, comparison or outcome changed' :
    added.length ? 'Additional filing or passage' :
    lost.length ? 'Evidence no longer available' : '';
  const unavailable=!target || old || lost.some(o=>!relevant.some(n=>n.ref.doc===o.ref.doc));
  return {state:reason?'Reopened':unavailable?'Incomplete':pin.action==='review'?'Reviewed':'Pending',partial,
    reason,changed,relevant,unavailable};
}

/** One complete company statement from that exact dated source. A document link
 * alone cannot identify which of several claims is the catalyst. */
export function catalystPassage(rows:Commitment[], catalyst:{own:boolean;url:string|null;t:string;d:string|null},market:BetMarket,ticker:string){
  const normal=(s:string)=>s.trim().replace(/\s+/g,' ');
  if(!catalyst.own||!catalyst.url||!catalyst.d||!normal(catalyst.t)||/[.…]{2,}$|…$/.test(catalyst.t.trim()))return null;
  const matches=rows.filter(r=>r.url===catalyst.url && r.date.slice(0,10)===catalyst.d!.slice(0,10) &&
    normal(r.quote)===normal(catalyst.t) && validRef(r,market,ticker));
  return matches.length===1 ? matches[0] : null;
}
