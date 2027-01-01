import {labels,weights,type CallRow} from './call-review';
import {pdfAliases,validDay} from './call-discovery';
import {isSecondary} from './call-secondary';
import type {BriefSource} from './call-brief';

type ScoreRow=Pick<CallRow,'parts'|'earned'|'coverage'|'call'|'t'|'fd'|'links'|'risks'|'next'|'now'>;

// Project the existing Call Review assessment, never rescore the display excerpts.
// Keep this on the server. Exact document identity prevents score leakage across calls.
export function concallScore(a:ScoreRow|undefined, result:{t:string;fd:string}|undefined,
 d:Pick<BriefSource,'day'|'kind'|'url'|'periodMismatch'>) {
 if(!a||!result||result.t!==a.t||result.fd!==a.fd||d.kind!=='TRANSCRIPT'||d.periodMismatch||
   !validDay(d.day)||!validDay(a.fd)||a.call!==d.day||d.day<a.fd||
   Date.parse(d.day)-Date.parse(a.fd)>30*86400000||isSecondary(d.url))return;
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
