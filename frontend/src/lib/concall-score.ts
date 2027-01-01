import type {BookMarket,BookRow} from './results-book';
import {reviewCall,labels,weights,type CallRow} from './call-review';
import {inCallWindow} from './call-window';
import {pdfAliases} from './call-discovery';
import {isSecondary} from './call-secondary';
import type {BriefSource} from './call-brief';

type ScoreRow=Pick<CallRow,'parts'|'earned'|'coverage'|'call'|'t'|'fd'|'links'|'risks'|'next'|'now'>;

// Project the existing Call Review assessment, never rescore the display excerpts.
// Keep this on the server. Exact document identity prevents score leakage across calls.
export function concallScore(a:ScoreRow|undefined, result:{t:string;fd:string;q?:string|null}|undefined,
 d:Pick<BriefSource,'day'|'kind'|'url'|'periodMismatch'|'timing'>) {
 if(!a||!result||result.t!==a.t||result.fd!==a.fd||d.kind!=='TRANSCRIPT'||d.periodMismatch||
   a.call!==d.day||!inCallWindow(d.day,a.fd,result.q,d.timing)||isSecondary(d.url))return;
 const original=a.links.find(l=>l.kind==='TRANSCRIPT'&&l.day===a.call);
 if(!original||!pdfAliases(original.url).includes(d.url))return;
 if(!a.parts.slice(1).some(p=>p.available>0)&&!(a.next!=null&&a.now!=null))return;
 if(a.parts.length!==weights.length||a.coverage<=0||
    a.parts.some((p,i)=>!Number.isInteger(p.available)||!Number.isInteger(p.points)||p.available>weights[i]||p.points<0||p.points>p.available)||
    a.parts.reduce((n,p)=>n+p.points,0)!==a.earned||a.parts.reduce((n,p)=>n+p.available,0)!==a.coverage)return;
 return {earned:a.earned,assessed:a.coverage,risks:a.risks,
   factors:a.parts.map((p,i)=>({...p,name:labels[i],max:weights[i]}))};
}
export type ConcallScore=NonNullable<ReturnType<typeof concallScore>>;

// Earnings-only fallback is independent of every document in the picker.
// A sales-only result can explain its trend without becoming a call rating.
export function resultReview(r:BookRow,market:BookMarket){
 const a=reviewCall(r,market,[]);
 return {earned:a.earned,assessed:a.coverage,risks:a.risks,
  factors:a.parts.flatMap((p,i)=>p.available?[{...p,name:labels[i]}]:[])};
}
export type ResultReview=ReturnType<typeof resultReview>;
