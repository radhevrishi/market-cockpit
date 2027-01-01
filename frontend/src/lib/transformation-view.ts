import type {ListItem} from './results-book';
import {breadth,rank,measured,finite,symbolKey,type Research,type Suggestion} from './transformation-rank';
import {archiveDate} from './research-archive';
import {patterns,stages} from './patterns';

export function candidate(r:ListItem,x:Research,gap:number|undefined,fresh:boolean,lead?:Suggestion,lastDay?:string|null){
 const result=rank(r,x.cash,x.roce,x.facts);
 const filing=archiveDate(r.fd);
 const byFiling=filing?x.facts.filter(f=>{const day=archiveDate(f.date);return day&&day<=filing}):[];
 const filed=breadth(byFiling).count;
 const delayed=x.projects?.find(p=>p.delays>0);
 // Risk is dated evidence for the watchlist, never a positive pattern match.
 const callRisk=x.callTopics?.some(c=>c.state==='risk');
 const risks=[...result.risks,callRisk?'Call risk':'',delayed?'Project delay':'',finite(x.pledge)&&x.pledge>=10?'Pledge ≥10%':'',finite(x.forensic)&&x.forensic<50?'Forensic score below 50':''].filter(Boolean);
 const priority=result.priority&&!r.turn&&filed>=3&&!risks.length;
 const signals=measured(r,x.accel);
 const top=r.tier==='STRONG'||r.tier==='BLOCKBUSTER';
 const latest=[...x.facts,...(x.callTopics??[]),...(x.projects??[]),...(x.notices??[])].reduce((d,f)=>{const day=archiveDate(f.date);return day&&day>d?day:d},'');
 const changed=!!lastDay&&latest>lastDay;
 const text=[r.t,r.c,r.sec,...(x.callTopics??[]).filter(s=>s.state!=='risk').map(s=>patterns[s.id]),...(x.notices??[]).map(n=>patterns[n.id]),...(x.projects??[]).map(p=>p.product),...result.ids.map(i=>patterns[i]),...signals].join(' ').toLowerCase();
 return {r,x,filing,byFiling,changed,top,signals,gap,fresh,latest,text,lead,...result,filed,priority,risks};
}
export type Item=ReturnType<typeof candidate>;
export const fields={
 score:'Score',count:'Drivers',filed:'By filing',checks:'Checks',sg:'Sales %',pg:'Profit %',accel:'Sales Δ pp',margin:'Margin Δ pp',
 pledge:'Pledge %',forensic:'Forensic',de:'D/E',cash:'CFO/PAT',roce:'ROCE %',pe:'P/E',gap:'EMA gap %',rs:'RS',mc:'Market cap',pts:'Beat pts',sx:'vs index pp',fd:'Filed',latest:'Evidence',t:'Ticker',
};
export type Field=keyof typeof fields;
export const value=(a:Item,k:Field)=>{
 switch(k){
 case 'pg':return a.r.turn?null:a.r.pg;
 case 'checks':return a.checks.length;
 case 'score':case 'filed':case 'count':case 'gap':case 'margin':case 'latest':return a[k];
 case 'pledge':case 'forensic':case 'de':case 'cash':case 'roce':case 'accel':return a.x[k];
 default:return a.r[k];
 }
};
export function compare(a:Item,b:Item,k:Field,asc:boolean){
 const x=value(a,k),y=value(b,k);
 const ok=(v:unknown)=>finite(v)||(typeof v==='string'&&v.length>0);
 if(ok(x)!==ok(y))return ok(x)?-1:1;
 const order=finite(x)&&finite(y)?x-y:typeof x==='string'&&typeof y==='string'?x.localeCompare(y):0;
 return (asc?order:-order)||b.score-a.score||b.r.pts-a.r.pts||a.r.t.localeCompare(b.r.t);
}
export const bounds={
 sg:'Min sales %',pg:'Min profit %',accel:'Min sales Δ pp',margin:'Min margin Δ pp',
 forensic:'Min forensic',cash:'Min CFO/PAT',roce:'Min ROCE %',pe:'Max positive P/E',rs:'Min RS',gap:'Max EMA gap %',mc:'Min cap',score:'Min score',count:'Min drivers',checks:'Min checks'
};
export type Bound=keyof typeof bounds;
export const ranges=Object.keys(bounds) as Bound[];
export const initial={q:'',tier:'',sector:'',phase:'',risk:'',signal:'',coverage:'',stage:'',days:'',join:false,ids:[] as number[],numbers:{} as Partial<Record<Bound,string>>,sort:'score' as Field,asc:false};
export type Query=typeof initial;
export function restored(raw:unknown):Query{
 const q={...initial,numbers:{...initial.numbers}};
 if(!raw||typeof raw!=='object')return q;
 const a=raw as Record<string,unknown>;
 for(const k of ['q','tier','sector','phase','risk','signal','coverage','stage','days'] as const)if(typeof a[k]==='string')q[k]=a[k].slice(0,120);
 if(typeof a.sort==='string'&&Object.prototype.hasOwnProperty.call(fields,a.sort))q.sort=a.sort as Field;
 q.asc=a.asc===true;q.join=a.join===true;
 if(Array.isArray(a.ids))q.ids=[...new Set<number>(a.ids.filter(i=>Number.isInteger(i)&&i>=0&&i<patterns.length))];
 for(const k of ranges){
  const n=(a.numbers as Query['numbers']|null)?.[k];
  if(typeof n==='string'&&n.trim()&&finite(Number(n)))q.numbers[k]=n;
 }
 return q;
}
export function fits(a:Item,q:Query,now:number){
 const {r,x}=a;
 if(q.tier&&(q.tier==='Top'?!a.top:r.tier!==q.tier))return false;
 if(q.sector&&r.sec!==q.sector||q.phase&&r.ph!==q.phase)return false;
 if(q.days&&(!finite(Date.parse(r.fd))||Date.parse(r.fd)>now||now-Date.parse(r.fd)>=Number(q.days)*86400000))return false;
 if(q.risk==='clear'&&a.risks.length||q.risk==='flagged'&&!a.risks.length||q.risk==='pass'&&r.ok!=='pass')return false;
 if(q.signal&&!a.signals.includes(q.signal))return false;
 if(q.coverage==='missing'&&(x.dated||x.callTopics?.length)||q.coverage==='checked'&&(!x.dated||a.count||journey(a).topics.length)||q.coverage==='undated'&&!x.undated)return false;
 if(q.coverage==='notice'&&!journey(a).notice||q.coverage==='noticeOnly'&&journey(a).level!=='Notice only'||
    q.coverage==='economic'&&!journey(a).economics.pass||q.coverage==='later'&&!journey(a).laterTopics.length||
    q.coverage==='gap'&&!journey(a).economics.gaps.length)return false;
 if(q.stage&&!a.milestones.includes(Number(q.stage)))return false;
 if(q.ids.length){const ids=journey(a).topics;if(!(q.join?q.ids.every(i=>ids.includes(i)):q.ids.some(i=>ids.includes(i))))return false}
 for(const k of ranges){
  const s=q.numbers[k];if(!s?.trim())continue;
  const n=Number(s),v=value(a,k);
  if(!finite(n)||!finite(v)||(k==='pe'?v<=0||v>n:k==='gap'?v>n:v<n))return false;
 }
 const words=q.q.toLowerCase().split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
 return !words.length||words.some(w=>a.text.includes(w)||symbolKey(w)===a.x.t);
}
export function csv(rows:Item[],market:string){
 const keys=Object.keys(fields) as Field[];
 const escape=(v:unknown)=>{
  const s=String(v??'');
  return '"'+(typeof v==='string'&&/^\s*[=+@-]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"';
 };
 return [['Market','Company','Sector','Grade','Phase',...keys.map(k=>fields[k]),'Review','All topics','Latest event','Latest source type','By-filing topics','Unconfirmed leads','Economic checks','Next check','Scored patterns','Milestones','Measured signals','Flags','Result URL','Call evidence (unscored)','Call pages'],
  ...rows.map(a=>[market,a.r.c,a.r.sec,a.r.tier,a.r.ph,...keys.map(k=>value(a,k)),journey(a).bucket,journey(a).title,journey(a).event,journey(a).latestKind==='Notice'?'Unconfirmed notice':journey(a).latestKind,
  journey(a).filedTopics.map(id=>patterns[id]).join(' | '),journey(a).leadTopics.map(id=>patterns[id]).join(' | '),
  journey(a).economics.gaps.join(' | ')||'Passed',journey(a).follow,a.ids.map(i=>patterns[i]).join(' | '),a.milestones.map(i=>stages[i-1]).join(' | '),a.signals.join(' | '),a.risks.join(' | '),a.x.url,journey(a).call.map(c=>c.date+' · '+patterns[c.id]+' · '+c.state+' · '+c.text).join(' | '),journey(a).call.map(c=>c.url).filter(Boolean).join(' | ')])]
 .map(row=>row.map(escape).join(',')).join('\r\n');
}

export const nextStep=[
 'Check whether higher margins persist for two quarters and convert to cash.',
 'Check validation batches, commercial supply and the CDMO revenue share.',
 'Reconcile net debt, interest savings and new borrowing with cash flows.',
 'Look for paid deployments and the share of sales from the new platform.',
 'Verify added capacity, project cost, funding and the start of commercial production.',
 'Check order value against annual sales, delivery dates and repeat orders.',
 'Verify ownership transfer and specific capital or technology commitments.',
 'Separate acquired growth from organic growth and check post-deal leverage.',
 'Check premium product share and gross margin against the prior year.',
 'Look for first sales, repeat orders and customer acquisition costs in the new market.',
 'Check export volumes, currency effects and customer concentration.',
 'Check volume growth, utilisation and operating margin at the same plant.',
 'Check contract duration, renewal rates and cash collection.',
 'Compare volume growth against the industry and verify market share.',
 'Verify a second profitable quarter with positive operating cash flow.',
];
const journeys=new WeakMap<Item,ReturnType<typeof describe>>();
export function journey(a:Item){
 const old=journeys.get(a);
 if(old)return old;
 const j=describe(a);journeys.set(a,j);return j;
}
// These are the existing numerical hurdles, not a second score. A positive
// result alone cannot show which project caused the change.
function economicChecks(a:Item){
 const {r,x}=a;
 const gaps:string[]=[];
 const missing=(field:string)=>gaps.push(field+' unavailable');
 const gap=(n:number)=>Number(n.toFixed(3));
 const minimum=(field:string,value:unknown,target:number,unit=' pp')=>{
  if(!finite(value))missing(field);
  else if(value<target)gaps.push(field+' '+value+(unit===' pp'?'%':'×')+' needs +'+gap(target-value)+unit+' to reach '+target+(unit===' pp'?'%':'×'));
 };
 minimum('Sales',r.sg,15);
 if(r.turn)gaps.push(r.turn==='profit'?'Profit recovery needs a comparable base':'Loss reported');
 else minimum('Profit',r.pg,20);
 if(r.fin)gaps.push('Financial sector needs separate quality checks');
 else {minimum('CFO/PAT',x.cash,.8,'×');minimum('ROCE',x.roce,15)}
 if(!finite(r.pe))missing('P/E');
 else if(r.pe<=0)gaps.push('P/E must be positive');
 else if(r.pe>50)gaps.push('P/E is '+gap(r.pe-50)+'× above the 50× ceiling');
 return {pass:gaps.length===0,gaps};
}
function describe(a:Item){
 const {r,x,filing}=a;
 const economics=economicChecks(a);
 const dated=<T extends {date:string}>(xs:T[])=>xs.filter(f=>archiveDate(f.date)).sort((l,r)=>r.date.localeCompare(l.date));
 const projects=dated(x.projects??[]),notices=dated(x.notices??[]);
 const facts=dated(x.facts.filter(f=>f.patterns.length||f.stage||f.observed?.length));
 const project=projects[0],notice=notices[0];
 const call=dated(x.callTopics??[]);
 const callRisks=call.filter(c=>c.state==='risk');
 const callLeads=call.filter(c=>c.state!=='risk');
 const callTopics=[...new Set(callLeads.map(c=>c.id))];
 const callCounts={reported:0,plan:0,lead:0,risk:new Set(callRisks.map(c=>c.id)).size};
 for(const id of callTopics){
  const kinds=callLeads.filter(c=>c.id===id).map(c=>c.state);
  if(kinds.includes('reported'))callCounts.reported++;
  else if(kinds.includes('plan'))callCounts.plan++;
  else callCounts.lead++;
 }
 const topics=[...new Set([...a.ids,...callTopics,...notices.map(n=>n.id),...(projects.length?[4]:[])])];
 const filedTopics=[...new Set(a.byFiling.flatMap(f=>f.patterns))];
 const laterTopics=[...new Set(facts.filter(f=>filing&&f.date.slice(0,10)>filing).flatMap(f=>f.patterns))];
 const leadTopics=topics.filter(i=>!a.ids.includes(i));
 // Stable sort breaks ties in favour of a sourced driver over a headline.
 const events=[
  ...facts.map(f=>({kind:f.patterns.length?'Disclosure':'Milestone',date:f.date.slice(0,10),id:f.patterns[0],source:f})),
  ...callLeads.map(c=>({kind:c.state==='reported'?'Call report':c.state==='plan'?'Call plan':'Call text lead',date:c.date,id:c.id,source:c})),
  ...callRisks.map(c=>({kind:'Call risk',date:c.date.slice(0,10),id:undefined,source:c})),
  ...projects.map(p=>({kind:'Project',date:p.date.slice(0,10),id:4,source:{...p,text:p.product+' · '+p.stage}})),
  ...notices.map(n=>({kind:'Notice',date:n.date.slice(0,10),id:n.id,source:n})),
 ].sort((a,b)=>b.date.localeCompare(a.date));
 const event=events[0]?.date||'',latestKind=events[0]?.kind??'',latestSource=events[0]?.source;
 const after=!!event&&!!filing&&event>filing;
 const id=events[0]?.id;
 const strength=a.signals.includes('Sales accelerated')&&a.signals.includes('Margin expanded')&&a.signals.includes('Sales + profit growth');
 const cash=finite(x.cash)&&x.cash>=.8&&!r.fin;
 const quality=cash&&finite(x.roce)&&x.roce>=15;
 const active=!!event||strength||a.count>0;
 const level=latestKind.startsWith('Call ')?latestKind:latestKind==='Project'?'Tracked project':latestKind==='Disclosure'?'Disclosure match':latestKind==='Notice'?(project||facts.length||callTopics.length?'New notice':'Notice only'):event?'Milestone':strength?'Financial signal':'Coverage review';
 const title=!topics.length&&latestKind==='Call risk'?'Risk raised on the call':topics.length?topics.map(i=>patterns[i]+(a.ids.includes(i)?'':' (lead)')).join(' · '):facts[0]?.stage?stages[facts[0].stage-1]:strength?'Accelerating sales and margin gains':'No business change established';
 const delayed=x.projects?.find(p=>p.delays>0);
 const blocked=!!callRisks.length||!!delayed||(finite(x.pledge)&&x.pledge>=10)||(finite(x.forensic)&&x.forensic<50)||r.gd==='lowered'||r.turn==='loss'||r.turn==='toloss'||r.tier==='AVOID';
 const follow=delayed?'Check the revised commissioning date and remaining cost.':
  r.gd==='lowered'?'Compare reduced guidance with the previous target and the next reported period.':
  r.turn==='loss'||r.turn==='toloss'?'Check the cause of the loss and whether operating cash flow covers near-term debt.':
  finite(x.pledge)&&x.pledge>=10?'Verify the latest promoter pledge and any release schedule.':
  finite(x.forensic)&&x.forensic<50?'Reconcile earnings, receivables and cash flow with the audited filing.':
  callRisks.length?'Check whether the next disclosure resolves the risk raised on '+callRisks[0].date+'.':
  !r.fin&&finite(x.cash)&&x.cash<.8?'Reconcile profit with cash flow. Inspect receivables and inventory.':
  finite(a.margin)&&a.margin<0?'Check pricing, product mix and input costs behind the margin contraction.':
  latestKind==='Project'&&project&&/ramp|commissioned|operating/i.test(project.stage)?'Verify shipments, utilisation and incremental operating cash flow.':
  id!=null?nextStep[id]:'Identify the source of growth. Separate pricing, volumes and acquisitions.';
 const caveat=!filing?'The filing date is unverified. Timing cannot be compared.':after?'Disclosure follows this result. Check the next reporting period.':event?'Company results do not isolate this initiative.':'The business cause remains unverified.';
 const pe=r.pe;
 const hurdle=finite(pe)&&pe>0?100*(Math.pow(3*pe/Math.min(30,pe),.2)-1):null;
 const priority=a.priority&&economics.pass;
 const early=a.filed<3&&!priority&&!blocked&&a.top&&a.filed>0&&quality&&!a.risks.length&&finite(pe)&&pe>0&&strength;
 const reasons=[...new Set([...a.risks,...economics.gaps,
  !a.top?'Outside top grades':'',a.filed<3?(3-a.filed)+' more independent drivers needed by filing':''
 ].filter(Boolean))];
 const metrics=[...(a.signals.includes('Sales accelerated')?[7]:[]),...(a.signals.includes('Margin expanded')?[8]:[])];
 const bucket=blocked?'Recheck risk':priority?'Research first':early?'Early evidence':after?'Await results':event?'Verify execution':'Find the cause';
 return {economics,events,call,callTopics,callCounts,latestKind,latestSource,projects,notices,leadTopics,filedTopics,laterTopics,early,reasons,metrics,event,after,topics,project,notice,facts,strength,cash,quality,active,level,title,blocked,follow,caveat,hurdle,bucket,priority};
}
