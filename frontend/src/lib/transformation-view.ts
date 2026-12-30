import type {ListItem} from './results-book';
import {rank,measured,finite,symbolKey,type Research,type Suggestion} from './transformation-rank';
import {patterns,stages} from './patterns';

export function candidate(r:ListItem,x:Research,gap:number|undefined,fresh:boolean,lead?:Suggestion){
 const result=rank(r,x.cash,x.roce,x.facts);
 const signals=measured(r,x.accel);
 const top=r.tier==='STRONG'||r.tier==='BLOCKBUSTER';
 const latest=x.facts.reduce((d,f)=>d>f.date?d:f.date,'');
 const text=[r.t,r.c,r.sec,...result.ids.map(i=>patterns[i]),...signals].join(' ').toLowerCase();
 return {r,x,top,signals,gap,fresh,latest,text,lead,...result};
}
export type Item=ReturnType<typeof candidate>;
export const fields={
 score:'Score',count:'Drivers',checks:'Checks',sg:'Sales %',pg:'Profit %',accel:'Sales Δ pp',margin:'Margin Δ pp',
 cash:'CFO/PAT',roce:'ROCE %',pe:'P/E',gap:'EMA gap %',rs:'RS',mc:'Market cap',pts:'Beat pts',sx:'vs index %',fd:'Filed',latest:'Evidence',t:'Ticker',
};
export type Field=keyof typeof fields;
export const value=(a:Item,k:Field)=>{
 switch(k){
 case 'checks':return a.checks.length;
 case 'score':case 'count':case 'gap':case 'margin':case 'latest':return a[k];
 case 'cash':case 'roce':case 'accel':return a.x[k];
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
 cash:'Min CFO/PAT',roce:'Min ROCE %',pe:'Max positive P/E',rs:'Min RS',gap:'Max EMA gap %',mc:'Min cap',score:'Min score',count:'Min drivers',checks:'Min checks'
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
 if(q.days&&(!finite(Date.parse(r.fd))||now-Date.parse(r.fd)>Number(q.days)*86400000))return false;
 if(q.risk==='clear'&&a.risks.length||q.risk==='flagged'&&!a.risks.length||q.risk==='pass'&&r.ok!=='pass')return false;
 if(q.signal&&!a.signals.includes(q.signal))return false;
 if(q.coverage==='missing'&&x.dated||q.coverage==='checked'&&(!x.dated||a.count)||q.coverage==='undated'&&!x.undated)return false;
 if(q.stage&&!a.milestones.includes(Number(q.stage)))return false;
 if(q.ids.length&&!(q.join?q.ids.every(i=>a.ids.includes(i)):q.ids.some(i=>a.ids.includes(i))))return false;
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
 return [['Market','Company','Sector','Grade','Phase',...keys.map(k=>fields[k]),'Patterns','Milestones','Measured signals','Flags','Result URL'],
  ...rows.map(a=>[market,a.r.c,a.r.sec,a.r.tier,a.r.ph,...keys.map(k=>value(a,k)),a.ids.map(i=>patterns[i]).join(' | '),a.milestones.map(i=>stages[i-1]).join(' | '),a.signals.join(' | '),a.risks.join(' | '),a.x.url])]
 .map(row=>row.map(escape).join(',')).join('\r\n');
}
