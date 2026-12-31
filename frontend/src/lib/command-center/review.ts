// Personal review metadata, separate from saved portfolios and automatic watchlists.
export const CC_REVIEW_KEY='mc:command-center:review:v1';
export type FlagNumber=1|2|3|4|5;
export const REVIEW_COLORS=['#E53935','#1E66F5','#2E7D32','#B77900','#8E24AA'] as const;
export const REVIEW_FLAGS = [{ flag: 3, label: 'Green' }, { flag: 4, label: 'Yellow' }, { flag: 1, label: 'Red' }] as const;
export type ReviewFilter = 'active' | 'all' | 'rejected' | 'flagged' | 'unflagged' | `${FlagNumber}`;
export function reviewMatches(filter: ReviewFilter, status?: string | null, flag?: FlagNumber) {
 if (filter === 'all') return true;
 if (filter === 'rejected') return status === 'REJECTED';
 if (status === 'REJECTED') return false;
 if (filter === 'active') return true;
 if (filter === 'flagged') return flag != null;
 if (filter === 'unflagged') return flag == null;
 return String(flag) === filter;
}
export type Checkpoint = {at:string; next:string; score:number; risk:string};
export interface Review {check?:Checkpoint;flag?:FlagNumber;note?:string;rejected?:boolean}
export type ReviewMap=Record<string,Review>;
export const reviewId=(m:'US'|'IN',t:string,x?:string)=>m+':'+(m==='IN'&&x==='BSE'?'BSE:':'')+t.trim().toUpperCase();
export function cleanReviews(raw:unknown):ReviewMap {
 const out:ReviewMap={};
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
 for(const [k,v] of Object.entries(raw)){
  if(!/^(?:US:|IN:(?:BSE:)?)[A-Z0-9.&_-]{1,24}$/.test(k)||!v||typeof v!=='object'||Array.isArray(v))continue;
  const r=v as Review;
  const n:Review={};
  if(typeof r.flag==='number'&&Number.isInteger(r.flag)&&r.flag>=1&&r.flag<=5)n.flag=r.flag;
  if(typeof r.note==='string'&&r.note)n.note=r.note.slice(0,4000);
  if(r.rejected===true)n.rejected=true;
  const c=r.check;
  if (c && typeof c.at==='string' && Number.isFinite(Date.parse(c.at)) &&
      typeof c.next==='string' && /^\d{4}-\d{2}-\d{2}$/.test(c.next) && Number.isFinite(Date.parse(c.next)) &&
      Number.isFinite(c.score) && c.score>=0 && c.score<=100 && typeof c.risk==='string')
    n.check={at:c.at,next:c.next,score:c.score,risk:c.risk.slice(0,240)};
  if(Object.keys(n).length)out[k]=n;
 }
 return out;
}
export function patchReview(all:ReviewMap,key:string,patch:Partial<Review>):ReviewMap {
 const next=cleanReviews({...all,[key]:{...all[key],...patch}});
 return next;
}
export function flagForKey(key:string):FlagNumber|0|null {
 return /^[0-5]$/.test(key)?Number(key) as FlagNumber|0:null;
}
export function shortcutAllowed(target:EventTarget|null):boolean {
 return !(target instanceof Element&&target.closest('input,textarea,select,button,[contenteditable="true"],[role="textbox"]'));
}
