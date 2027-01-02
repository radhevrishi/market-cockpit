import {currentRaise,keyOf,recordKey,scoreGap,sourceLink,priorLink,targetText,upgradeScore} from './view';
import type {GbRow} from './types';

export const outcomes=['Scored raise','Unscored raise','Replaced or expired','Conflicting or unclear','Cut or mixed','Reaffirmed','First target','Context only'] as const;
function rank(r:GbRow){
  if(currentRaise(r))return upgradeScore(r)==null?1:0;
  if(r.k==='RAISE')return 2;
  if(r.k==='UNSURE')return 3;
  if(r.k==='MIXED'||r.k==='CUT')return 4;
  if(r.k==='REAFFIRM')return 5;
  return r.k==='INITIATE'?6:7;
}
function explanation(r:GbRow){
  switch(r.k){
    case 'RAISE':return r.newer?'Replaced on '+r.newer:r.research?.expired?'Guidance period ended':scoreGap(r)??'Comparable increase · score '+upgradeScore(r)+'/100';
    case 'UNSURE':return r.review?.[0]||r.ch.find(c=>c.review)?.review||'Confirm the period, scope and both targets.';
    case 'REAFFIRM':return 'Management retained its target.';
    case 'CUT':return 'The comparable target fell.';
    case 'MIXED':return 'Different measures moved in opposite directions.';
    case 'CONTEXT':return r.why||r.also[0]||'No comparable revision.';
    case 'INITIATE':return !r.src.primary||!sourceLink(r)?'Primary evidence incomplete.':r.ch.some(c=>c.review)?r.ch.find(c=>c.review)!.review!:
      r.ch.some(c=>/\b(?:rais|increas|upgrad|revis|enhanc)\w*\b/i.test(c.quote||''))?'Possible revision · verify the earlier target and scope.':'No verified earlier target for this comparison.';
  }
}

// An issuer can have several target types and even two independent raises.
// Group only for this reconciliation. The original disclosures stay intact.
export function issuerAudit(input:readonly GbRow[]){
  const by=new Map<string,GbRow[]>();
  for(const r of input){
    const key=keyOf(r);
    if(!by.has(key))by.set(key,[]);
    by.get(key)!.push(r);
  }
  const counts=outcomes.map(()=>0);
  let events=0,scored=0;
  const companies=Array.from(by.values(),rows=>{
    rows.sort((a,b)=>rank(a)-rank(b)||b.d.localeCompare(a.d)||recordKey(a).localeCompare(recordKey(b)));
    const main=rows[0],group=rank(main);
    counts[group]++;
    for(const r of rows)if(currentRaise(r)){events++;if(upgradeScore(r)!=null)scored++;}
    const c=main.ch[main.head]??main.ch[0];
    const label=c&&!c.review&&main.k!=='UNSURE'?[c.per,c.name,c.b?targetText(c,true)+' →':'',targetText(c)].filter(Boolean).join(' '):'';
    return {main,rows,group,label,reason:explanation(main)};
  }).sort((a,b)=>a.group-b.group||b.main.d.localeCompare(a.main.d)||keyOf(a.main).localeCompare(keyOf(b.main)));
  return {companies,counts,events,scored,raised:counts[0]+counts[1]};
}
export type AuditRow=ReturnType<typeof issuerAudit>['companies'][number];
export function auditCsv(rows:AuditRow[]){
  function escape(v:unknown){
    const s=String(v??'');
    return '"'+(/^[\s\u0000-\u001f]*[=@+\-]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"';
  }
  return [['Market','Ticker','Company','Classification','Records','Representative date','Metric and target','Explanation','Source','Prior source'],...rows.map(({main:r,rows,group,label,reason})=>
    [r.m,r.t,r.n,outcomes[group],rows.length,r.d,label,reason,sourceLink(r),priorLink(r.ch[r.head])])]
    .map(row=>row.map(escape).join(',')).join('\r\n');
}
