import type {EarlyScan} from '../screener/early-change-server';
import type {EarlyRow} from '../screener/early-change';
export const EARLY_ID='early-business-change';
export const EARLY_TITLE='Early Business Change';
export const EARLY_URL='/api/v1/command-center/early-change?market=IN';
export const START={days:180,cap:5000,kind:'all',query:'',sort:'priority',status:'signal'};
const validDay=(v:string)=>/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function validEarly(p:EarlyScan|undefined,today:string):p is EarlyScan{
  if(!p||p.market!=='IN'||!validDay(p.asOf)||p.asOf!==today||!validDay(p.from)||p.from>today||
    !Number.isFinite(Date.parse(p.builtAt))||!Array.isArray(p.rows)||!Array.isArray(p.coverage?.sources)||!Array.isArray(p.notes))return false;
  const seen=new Set<string>();
  for(const row of p.rows){
    if(!row||!row.t||seen.has(row.t)||!Number.isFinite(row.mc)||row.mc<=0||row.mc>5000||!validDay(row.mcAt)||row.mcAt>today||Date.parse(today)-Date.parse(row.mcAt)>30*86400000||
      !['signal','watch'].includes(row.status)||!Array.isArray(row.evidence)||!row.evidence.length||!Array.isArray(row.risks)||
      !validDay(row.date)||row.date<p.from||row.date>today||
      row.evidence.some(x=>!x||!validDay(x.date)||x.date>today||x.date<p.from))return false;
    seen.add(row.t);
  }
  return true;
}
export function earlyMatches(data:EarlyScan, filter=START){
  const q=filter.query.toUpperCase().trim();
  const floor=Date.parse(data.asOf)-(filter.days-1)*86400000;
  const rows=data.rows.filter(r=>r.mc<=filter.cap&&Date.parse(r.date)>=floor&&
    (filter.kind==='combined'?r.evidence.filter(e=>Date.parse(e.date)>=floor).length>=2:filter.kind==='all'||r.evidence.some(e=>e.kind===filter.kind&&Date.parse(e.date)>=floor))&&
    (!q||[r.t,r.n,r.sec,...r.evidence.flatMap(x=>[x.title,x.label,x.text,x.review?.note])].join(' ').toUpperCase().includes(q)));
  const signals=rows.filter(r=>r.status==='signal').length;
  const priorities=rows.filter(r=>r.research?.priority).length;
  const clues=rows.filter(r=>r.research?.clue).length;
  const matches=rows.filter(r=>filter.status==='all'||r.status===filter.status||
    filter.status==='priority'&&r.research?.priority||filter.status==='clue'&&r.research?.clue);
  const recent=(a:EarlyRow,b:EarlyRow)=>b.date.localeCompare(a.date)||a.mc-b.mc||a.t.localeCompare(b.t);
  if(filter.sort==='newest')matches.sort(recent);
  if(filter.sort==='stack'){
    const count=(r:EarlyRow)=>r.evidence.filter(e=>Date.parse(e.date)>=floor).length;
    matches.sort((a,b)=>count(b)-count(a)||recent(a,b));
  }
  if(filter.sort==='small')matches.sort((a,b)=>a.mc-b.mc||recent(a,b));
  const small=rows.filter(r=>r.mc<=1000&&Date.parse(r.date)>=Date.parse(data.asOf)-89*86400000);
  const funnel={recent:small.length,confirmed:small.filter(r=>(r.research?.confirmed??0)>=2).length,
    pairs:small.filter(r=>r.research?.paired).length};
  return {signals,priorities,clues,funnel,watch:rows.length-signals,matches};
}
