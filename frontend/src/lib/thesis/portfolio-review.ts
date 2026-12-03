import {exitReasonOf,type ThesisAssessment,type ThesisStatus} from './status';
export const PORTFOLIO_STATUS_ORDER:ThesisStatus[]=['BROKEN','WEAKENING','NEGATIVE_EXPECTATION_GAP','POSITIVE_EXPECTATION_GAP','EVIDENCE_INCOMPLETE','CONFIRMATION_REQUIRED','ON_TRACK','STRENGTHENING','NEUTRAL','THESIS_NOT_SET'];
type Row={origin:string;assessment:Pick<ThesisAssessment,'status'|'checked'|'triggered'>|null;capex?:{state:string}|null;state:string};
export function portfolioReview<T extends Row>(rows:readonly T[]){
 const held=rows.filter(r=>r.origin==='book'||r.origin==='both');
 const counts:Partial<Record<ThesisStatus,number>>={};
 for(const r of held)if(r.assessment)counts[r.assessment.status]=(counts[r.assessment.status]??0)+1;
 const flagged=held.filter(r=>r.assessment&&exitReasonOf(r.assessment)!==null).sort((a,b)=>PORTFOLIO_STATUS_ORDER.indexOf(a.assessment!.status)-PORTFOLIO_STATUS_ORDER.indexOf(b.assessment!.status)||b.assessment!.triggered.length-a.assessment!.triggered.length);
 const capexWatch=held.filter(r=>r.capex?.state==='disappointment'||r.capex?.state==='commissioned_not_earning');
 const readCount=held.filter(r=>r.state==='done').length;
 return {held,counts,flagged,capexWatch,readCount,unread:held.length-readCount,incomplete:held.filter(r=>r.assessment?.status==='EVIDENCE_INCOMPLETE').length,unassessed:held.filter(r=>!r.assessment).length};
}
