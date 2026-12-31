import type {ListItem} from './results-book';

type Day = {date:string; counts:number[]; total:number; top:number; rate:number};
export function seasonDays(rows:ListItem[]):Day[]{
  const days=new Map<string,number[]>();
  for(const r of rows){
    const i=['BLOCKBUSTER','STRONG','MIXED','AVOID'].indexOf(r.tier);
    if(i<0) continue;
    const counts=days.get(r.fd)??[0,0,0,0];
    counts[i]++;
    days.set(r.fd,counts);
  }
  return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,counts])=>{
    const top=counts[0]+counts[1],total=top+counts[2]+counts[3];
    return {date,counts,total,top,rate:100*top/total};
  });
}
const round=(x:number)=>Number(x.toFixed(1));
export function describeDay(d:Day,partial=false){
  const [b,s,m,a]=d.counts;
  return `${d.top}/${d.total} top grades${partial?"":" ("+round(d.rate)+"%)"} · ${b} Blockbuster, ${s} Strong, ${m} Mixed, ${a} Avoid`;
}
export function compareDays(a:Day,b:Day){
  const delta=b.top-a.top, pp=round(b.rate-a.rate);
  return `${delta===0?'Same number of':Math.abs(delta)+(delta>0?' more':' fewer')} top grades · graded volume ${a.total} → ${b.total}${a.total*2===b.total?' (doubled)':''} · share ${round(a.rate)}% → ${round(b.rate)}% (${pp>0?'+':''}${pp} pp)`;
}
type Filters={
  changed?:Map<string,string[]>;query?:string; day?:string|null; top:boolean; crit:boolean; near?:boolean; calm?:boolean; inspect?:boolean;
  rejected:(t:string)=>boolean; fresh:(row:ListItem)=>boolean; signal?:(row:ListItem)=>boolean;
};
export function selectResults(rows:ListItem[],f:Filters){
  const out:ListItem[]=[],excluded=new Map<ListItem,string>(),reasons:Record<string,number>={};
  for(const r of rows){
    if(f.day && r.fd!==f.day)continue;
    const reason=f.top && r.tier!=='BLOCKBUSTER' && r.tier!=='STRONG'?'Other grade':
      f.query && ![r.t,r.c,r.sec].join(' ').toLowerCase().includes(f.query)?'Search':
      f.changed&&!f.changed.has(r.t)?'No reviewed change':
      !f.fresh(r)?'Earlier result':
      f.near && r.ph!=='READY'?'Away from support':
      !f.query && f.rejected(r.t)?'Rejected':
      f.crit && r.ok==='fail'?'Criteria':
      f.calm && ['EXT','FADE'].includes(r.ph)?'Extended or fading':
      f.signal && !f.signal(r)?'Signal':null;
    if(reason && !f.inspect){
      excluded.set(r,reason);
      reasons[reason]=(reasons[reason]??0)+1;
    }else out.push(r);
  }
  return {version:1,out,excluded,reasons,crit:reasons.Criteria||0,rej:reasons.Rejected||0};
}
