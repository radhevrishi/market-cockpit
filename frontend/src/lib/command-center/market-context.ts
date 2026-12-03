import type { ScreenRow } from '../screener/types';
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const positive = (v: unknown): v is number => finite(v) && v > 0;
const median = (xs: number[]) => {const a=[...xs].sort((x,y)=>x-y);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
export const industryKey = (r: Pick<ScreenRow,'ind'>) => typeof r.ind==='string' ? r.ind.trim().toLowerCase() : '';
export interface IndustryRank {name:string;rank:number;members:number;median3m:number;median6m:number;score:number}
export function rankIndustries(rows: readonly ScreenRow[]): Map<string,IndustryRank> {
 const groups=new Map<string,{name:string;three:number[];six:number[]}>();
 for(const r of rows){
   const key=industryKey(r);if(!key||!finite(r.perf3M)||!finite(r.perf6M))continue;
   const g=groups.get(key)??{name:r.ind!.trim(),three:[],six:[]};
   g.three.push(r.perf3M);g.six.push(r.perf6M);groups.set(key,g);
 }
 const entries=[...groups].filter(([,g])=>g.three.length>=5).map(([key,g])=>{
   const median3m=median(g.three),median6m=median(g.six);
   return {key,name:g.name,members:g.three.length,median3m,median6m,score:0.6*median3m+0.4*median6m};
 }).sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key));
 return new Map(entries.map(({key,...g},i)=>[key,{...g,rank:i+1}]));
}
export function snapshotBreadth(rows:readonly ScreenRow[]) {
 const stat=(key:'sma50'|'sma200')=>{
   const eligible=rows.filter(r=>positive(r.px)&&positive(r[key]));
   return {known:eligible.length,above:eligible.filter(r=>r.px!>r[key]!).length,pct:eligible.length?100*eligible.filter(r=>r.px!>r[key]!).length/eligible.length:null};
 };
 return {sma50:stat('sma50'),sma200:stat('sma200'),universe:rows.length};
}
