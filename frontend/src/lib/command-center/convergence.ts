// All-screen convergence: existing screens are the evidence, not independent votes for every duplicate.
import type {ScreenRow} from '../screener/types';
import {BUILT_IN_SCREENS,runScreen,type Screen} from '../screener/filters';
import {CC_SCREENS,runCc,liquid,baseOk,above200,sessionDone,type CcCtx} from './screens';
import {buyScore} from './buy-score';
import {businessScore} from './business-score';
import {rsRanks} from '../screener/rs-rank';
import {industryKey,rankIndustries} from './market-context';
import {researchSnapshot,RS_LENSES,runResearchLens} from './research-lenses';
export const CONVERGENCE_ID='convergence';
type Family='Trend'|'Demand'|'Setup'|'Growth'|'Quality'|'IPO';
export interface ScreenHit {id:string;name:string;family:Family|null}
const families:Record<string,Family>={
 'ipo-leaders':'IPO','daily-gainers':'Demand','strong-close':'Demand','rs-stage2':'Trend','volume-surge':'Demand','trend-template':'Trend','stage2-early':'Trend','pocket-pivot':'Demand','tight':'Setup','golden-cross':'Trend','tv-golden-cross':'Trend','vcp':'Setup',
 'zachs':'Quality','small-cap-crushed':'Growth','future-nvda':'Growth','super-scalers-full':'Growth','bonde-ep':'Growth','super-scalers-main':'Growth','super-scalers':'Growth','pead':'Growth','momentum-bursts':'Trend','future-nvda-india2':'Growth','future-nvda-2':'Growth','breakout':'Setup','all-growth':'Growth','ath':'Trend','cash-up-price-flat':'Quality','qullamaggie-leaders':'Trend','minervini':'Trend','episodic-pivot':'Demand','liquidity-leaders':'Trend','volume-accumulation':'Demand','weekly-gainer-usa':'Demand','debt-reduction':'Quality','rsi-m-over-w':'Trend','recent-listing-growth':'IPO','overall-good':'Quality','leaders-correction':'Trend','weekly-gainers':'Demand','rsi-55':'Trend','growth-margins':'Growth','growth-stocks':'Growth','tv-rule-of-40':'Quality','tv-rule-of-40-in':'Quality'
};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const pos=(v:unknown):v is number=>finite(v)&&v>0;
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x));
export function screenFamily(id:string):Family|null{return families[id]??families[id.replace(/^(us|in)-/,'')]??null}
export function entryWindow(r:ScreenRow,price=r.px) {
 if(!pos(price)||!pos(r.sma50)||!pos(r.atrP)||!pos(r.adrP))return null;
 const atr= r.atrP/100*(pos(r.scanPx)?r.scanPx:r.px??0);
 if(!pos(atr))return null;
 const pct=100*(price/r.sma50-1),atrDistance=(price-r.sma50)/atr;
 const maxPct=Math.min(12,Math.max(7,2*r.adrP));
 return {pct,atrDistance,maxPct,ok:pct>=0&&pct<=maxPct+1e-8&&atrDistance<=3+1e-8};
}
export function qualifies(r:ScreenRow,c:CcCtx,hits:readonly ScreenHit[],price=r.px){
 const w=entryWindow(r,price);
 if(!w?.ok||!pos(price)||price<(c.market==='US'?5:20)||!baseOk(r,{...c,liquidOnly:true})||!liquid(r,c.market)||r.pxConflict===1||r.distWarn===1||r.twH===0||r.stage===3||r.stage===4||r.twSt===3||r.twSt===4)return false;
 const seasoned=pos(r.ema200)||pos(r.sma200);
 // Only a genuinely young listing with the IPO Leaders evidence can lack a 200-day history.
 if(seasoned)return r.twSt===2&&above200({...r,px:price});
 const age=finite(r.ipoD)?c.now.getTime()/86400000-r.ipoD:Infinity;
 return age>=0&&age<=365&&hits.some(h=>h.id==='ipo-leaders');
}
export interface Candidate {row:ScreenRow;hits:ScreenHit[];families:Family[];score:number;buy:number;business:number|null;rs:number;group:number|null;window:NonNullable<ReturnType<typeof entryWindow>>;ipo:boolean;quoted:boolean}
export function collectEvidence(rows:readonly ScreenRow[],ctx:CcCtx,saved:readonly Screen[],builtAt:string|null,research=researchSnapshot(rows,ctx.market,builtAt)){
 const stamp=builtAt&&Number.isFinite(Date.parse(builtAt))?new Date(builtAt):ctx.now;
 const c={...ctx,now:stamp,sessionDone:sessionDone(ctx.market,stamp),liquidOnly:true};
 const hits=new Map<string,ScreenHit[]>();
 const coverage: (ScreenHit & {matched:number})[]=[];
 const add=(rs:readonly ScreenRow[],hit:ScreenHit)=>{coverage.push({...hit,matched:new Set(rs.map(r=>r.t)).size});for(const r of rs){const a=hits.get(r.t)??[];if(!a.some(x=>x.id===hit.id)){a.push(hit);hits.set(r.t,a)}}};
 for(const s of CC_SCREENS)add(runCc(rows,s,c),{id:s.id,name:s.name,family:screenFamily(s.id)});
 // Relative-strength presets contribute the existing Trend family, not extra votes.
 for(const s of RS_LENSES.filter(s=>s.id!=='rs:all'))add(runResearchLens(rows,s.id,c,research),{id:s.id,name:s.label,family:'Trend'});
 // Support proximity alone is context, not a new Prime vote.
 // Saved screens are inspected but cannot create extra family votes without a classified strategy.
 for(const s of [...BUILT_IN_SCREENS,...saved]){
  if(s.market!==ctx.market||!s.filters.some(f=>!f.off))continue;
  add(runScreen(rows,s.filters,stamp),{id:'ss:'+s.id,name:s.name,family:s.builtIn?screenFamily(s.id):null});
 }
 return {hits,scanned:coverage.length,coverage};
}
export function rankConvergence(rows:readonly ScreenRow[],ctx:CcCtx,evidence:Pick<ReturnType<typeof collectEvidence>,'hits'|'scanned'>,quotes:Readonly<Record<string,{last:number|null;chgPct:number|null}>>={}):Candidate[]{
 const ranks=rsRanks(rows),industries=rankIndustries(rows),out:Candidate[]=[];
 for(const raw of rows){
  const hits=evidence.hits.get(raw.t)??[],fs=[...new Set(hits.flatMap(h=>h.family?[h.family]:[]))];
  if(fs.length<2||!fs.some(f=>f==='Trend'||f==='Setup'||f==='IPO'))continue;
  const quote=quotes[ctx.market+':'+raw.t],quoted=pos(quote?.last),price=quoted?quote.last:raw.px;
  if(!qualifies(raw,ctx,hits,price))continue;
  const window=entryWindow(raw,price)!;
  const rs=raw.rsR??ranks.get(raw.t.toUpperCase())??0;if(!finite(rs)||rs<70)continue;
  const atr=raw.atrP!/100*(pos(raw.scanPx)?raw.scanPx:raw.px!);
  const row:ScreenRow={...raw,px:price,chg:quoted&&finite(quote.chgPct)?quote.chgPct:raw.chg,x50A:window.atrDistance,x10A:pos(raw.ema10)?(price!-raw.ema10)/atr:raw.x10A};
  const b=buyScore(row,rs,ctx.now),business=businessScore(row).score;
  if(b.score<60||b.entryCheck.status==='EXTENDED'||b.entryCheck.status==='BELOW_PIVOT')continue;
  const group=industries.get(industryKey(row))?.rank??null;
  // 45 technical, 25 distinct families, 15 verified business, 10 entry proximity, 5 industry.
  const score=Math.round(.45*b.score+25*Math.min(fs.length,4)/4+.15*(business??0)+10*clamp(1-window.atrDistance/3,0,1)+(group===null?0:group<=10?5:group<=20?3:0));
  out.push({row,hits,families:fs,score,buy:b.score,business,rs,group,window,ipo:!pos(raw.ema200)&&!pos(raw.sma200),quoted});
 }
 return out.sort((a,b)=>b.score-a.score||b.buy-a.buy||b.rs-a.rs||a.row.t.localeCompare(b.row.t));
}
