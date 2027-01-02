import {reviewGet} from '@/lib/review-fetch';
import {researchSnapshot} from '@/lib/command-center/research-lenses';
import {type CcMarket} from '@/lib/command-center/screens';
import {type ScanInput} from '@/lib/command-center/watchlist-scans';
import {matchLevel,type LevelRow} from '@/lib/screener/match-level';
import {readTechListLocal,loadTechListServer} from '@/lib/screener/tech-lists';
import {normTicker} from '@/lib/screener/pine-handoff';
import {EARLY_ID,EARLY_TITLE,EARLY_URL,validEarly} from '@/lib/command-center/early-view';
import {validHidden,hiddenKey} from '@/lib/command-center/hidden-view';
import {marketDate,lastCompletedSession} from '@/lib/exchange-calendar';
import {readBook} from '../charts/useBookWatchlistSync';
import {loadShortlist,researchSourceIds} from './useResearchShortlists';
import {loadAiSetups} from './useAiSetups';

export type Snapshot=Pick<ScanInput,'rows'|'builtAt'>;
export type Extras=Partial<ScanInput> & {warnings:string[];levels?:Set<string>};
async function json(url:string,signal:AbortSignal,cache:RequestCache='default'){
  const r=await reviewGet(url,signal,cache);
  if(!r.ok)throw Error('HTTP '+r.status);
  const data=await r.json();
  if(!data||data.ok===false||data.error||data.building)throw Error('Source unavailable');
  return data;
}
export async function readScanSnapshot(m:CcMarket,prior:Snapshot|undefined,force:boolean,signal:AbortSignal):Promise<Snapshot>{
  const url='/api/v1/stock-screener?market='+m;
  if(prior?.builtAt&&!force){
    const stamp=await json(url+'&view=stamp',signal,'no-store').catch(()=>null);
    if(stamp?.market===m&&stamp.builtAt===prior.builtAt)return prior;
  }
  const j=await json(url+'&view=rows',signal,'no-cache');
  if(!j.ok||j.market!==m||!Array.isArray(j.rows)||!j.rows.length||!j.rows.every((r:{t?:string;px?:number})=>
    typeof r?.t==='string'&&r.t.trim()&&(r.px==null||Number.isFinite(r.px))))throw Error('Invalid screener snapshot');
  if(prior?.builtAt&&Date.parse(j.builtAt)<Date.parse(prior.builtAt))throw Error('Earlier snapshot ignored');
  return {rows:j.rows,builtAt:j.builtAt??null};
}

// Fetch a provider once for the selection, never once per stock or scanner.
// Limit parallel jobs and surface failures without discarding unrelated lists.
export async function readScanSources(m:CcMarket,ids:string[],snapshot:Snapshot,levels:boolean,signal:AbortSignal){
  const out:Extras={warnings:[],failures:{},researchLists:{}};
  const wants=(id:string)=>ids.includes(id);
  const jobs:Array<()=>Promise<void>>=[];
  function add(keys:string[],label:string,read:()=>Promise<void>){
    jobs.push(async()=>{
      try{await read()}catch{
        const why=label+' unavailable';
        for(const key of keys)out.failures![key]=why;
        out.warnings.push(why);
      }
    });
  }
  if(levels){
    add([],'EMA and IPO VWAP prices',async()=>{
      const batch=await json('/api/v1/results-trend?market='+m+'&levels=1',signal);
      if(batch.market!==m||!Array.isArray(batch.levels)||!batch.levels.length||batch.session!==lastCompletedSession(m,new Date())||
        snapshot.builtAt&&batch.at!==snapshot.builtAt)throw Error();
      out.levels=new Set<string>((batch.levels as LevelRow[]).filter(r=>matchLevel(r).pass).map(r=>r[0].toUpperCase()));
    });
  }
  if(wants('technicals-best'))add(['technicals-best'],'Technicals',async()=>{
    const local=readTechListLocal(m);
    const tickers=local.length?local:(await loadTechListServer(m,signal)).tickers;
    if(!tickers.length)throw Error();
    out.techKeys=new Set(tickers.map(normTicker));
  });
  const ai=wants('ai-setups'),recent=wants('new-setups');
  if(wants('my-portfolio')||ai)add(['my-portfolio'],'Portfolio',async()=>{
    const book=await readBook(m);
    if(!book.ok)throw Error();
    out.held=book.items.map(r=>r.t);
  });
  if(m==='IN'&&wants(EARLY_ID))add([EARLY_ID],EARLY_TITLE,async()=>{
    const feed=await json(EARLY_URL,signal,'no-store');
    if(!validEarly(feed,marketDate(m,new Date())))throw Error();
    out.early=feed;
  });
  const hidden=ids.filter(hiddenKey);
  if(m==='IN'&&hidden.length)add(hidden,'Hidden Strength',async()=>{
    const h=await json('/api/v1/hidden-strength',signal);
    if(!validHidden(h,marketDate(m,new Date()))||h.asOf!==lastCompletedSession(m,new Date()))throw Error();
    out.hidden=h;
  });
  if(recent||wants('ibd-50'))add(['new-setups','ibd-50'],'Setup history',async()=>{
    const data=await json('/api/v1/command-center/new-setups?market='+m,signal);
    if(data.market!==m||!Array.isArray(data.entries))throw Error();
    out.setups=data;
  });
  for(const id of researchSourceIds){
    if((recent||wants(id))&&(m==='IN'||id!=='transformation-radar'))add([id],id,async()=>{
      const list=await loadShortlist(id,m,signal);
      if(list.error)out.warnings.push(id+' is using a saved list');
      out.researchLists![id]=list;
    });
  }
  if(snapshot.rows&&ids.some(id=>id.startsWith('rs:')||id==='convergence')){
    const local=researchSnapshot(snapshot.rows,m,snapshot.builtAt).scan;
    out.rs=local;
    if(local.past.source!=='bars')add([],'Prior relative strength',async()=>{
      const data=await json('/api/v1/rs-scanner?market='+m,signal);
      if(data.market!==m||data.builtAt!==local.builtAt||!Array.isArray(data.rows))throw Error();
      out.rs=data;
    });
  }
  async function worker(){
    while(!signal.aborted){
      const job=jobs.shift();
      if(!job)return;
      await job();
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  if(!signal.aborted&&(ai||recent)){
    out.ai=await loadAiSetups(m,(out.held??[]).join(','),!ai,signal,recent);
    if(out.ai.unavailable?.length)out.warnings.push('Unavailable · '+out.ai.unavailable.join(', '));
  }
  if(signal.aborted)out.warnings.push('Some sources timed out. Refresh to complete the scan.');
  return out;
}
