import type {Leader,Emerging,LeaderState} from './core';
export type ReviewState=LeaderState|'EMERGING'|'UNASSESSED';
export type ReviewFilter='all'|'held'|'healthy'|'risk'|'emerging'|'unassessed';
export type ReviewSort='priority'|'rs'|'relM1'|'dd'|'damage';
export interface StockReview { t:string;n:string;ind:string|null;held:boolean;state:ReviewState;why:string;rs:number|null;dd:number|null;vs50:number|null;vs200:number|null;relM1:number|null;runUp:number|null;listedMonths?:number;stage:number|null;themes:string[] }
const norm=(t:string)=>t.trim().toUpperCase();
export function stockReview(leaders:readonly Leader[],emerging:readonly Emerging[],held:ReadonlySet<string>,themes:ReadonlyMap<string,readonly string[]>){
 const mine=new Set([...held].map(norm)),out=new Map<string,StockReview>();
 for(const l of leaders){const t=norm(l.t);if(!t)continue;out.set(t,{...l,t,held:mine.has(t),stage:null,themes:[...themes.get(t)??[]]});}
 for(const e of emerging){const t=norm(e.t);if(!t||out.has(t))continue;out.set(t,{...e,t,held:mine.has(t),state:'EMERGING',vs200:null,runUp:null,themes:[...themes.get(t)??[]]});}
 for(const t of mine)if(t&&!out.has(t))out.set(t,{t,n:t,ind:null,held:true,state:'UNASSESSED',why:'Not represented in the tracked leader or emerging shortlist; no conclusion about its trend.',rs:null,dd:null,vs50:null,vs200:null,relM1:null,runUp:null,stage:null,themes:[...themes.get(t)??[]]});
 return [...out.values()];
}
const priority:Record<ReviewState,number>={BROKEN:0,UNDER_PRESSURE:1,UNASSESSED:2,EMERGING:3,RECOVERING:4,HEALTHY:5};
export function filterStockReview(rows:readonly StockReview[],filter:ReviewFilter,query:string,sort:ReviewSort){
 const q=query.trim().toLowerCase();
 const selected=rows.filter(r=>(filter==='all'||(filter==='held'?r.held:filter==='healthy'?r.state==='HEALTHY'||r.state==='RECOVERING':filter==='risk'?r.state==='BROKEN'||r.state==='UNDER_PRESSURE':filter==='emerging'?r.state==='EMERGING':r.state==='UNASSESSED'))&&(!q||[r.t,r.n,r.ind??'',...r.themes].some(s=>s.toLowerCase().includes(q))));
 const value=(r:StockReview)=>sort==='rs'?r.rs:sort==='relM1'?r.relM1:r.dd;
 return selected.sort((a,b)=>{
  if(sort==='priority')return Number(b.held)-Number(a.held)||priority[a.state]-priority[b.state]||(b.rs??-1)-(a.rs??-1)||a.t.localeCompare(b.t);
  const x=value(a),y=value(b),xKnown=x!==null&&Number.isFinite(x),yKnown=y!==null&&Number.isFinite(y);
  if(xKnown!==yKnown)return xKnown?-1:1;
  return (xKnown&&yKnown?(sort==='dd'?x!-y!:y!-x!):0)||a.t.localeCompare(b.t);
 });
}
