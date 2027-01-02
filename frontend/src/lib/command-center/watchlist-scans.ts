// A market snapshot is shared by all selected scanners. No storage, fetches or timers here.
import {adrReading,type AdrReading} from '../screener/adr-snapshot';
import { itemKey, type WlItem } from '../chart-watchlist';
import { IN_TICKER_RE, US_TICKER_RE } from '../chart-math';
import { usExchangeOf } from '../watchlist-book-sync';
import { lastCompletedSession, marketDate } from '../exchange-calendar';
import type { RsScan } from '../rs-scanner/core';
import { BUILT_IN_SCREENS, runScreen, type Screen } from '../screener/filters';
import { TREND_SCREENS, trendScreenFor, trendScreenId, trendSortDir, trendSortKey } from '../screener/fresh-trends';
import { EARLY_ID, EARLY_TITLE, validEarly } from './early-view';
import type { EarlyScan } from '../screener/early-change-server';
import type { HiddenPayload } from '../screener/hidden-types';
import { ipoCrossScan } from '../screener/ipo-cross';
import { IPO_SCREEN, IPO_LABEL, isIpoWinner } from '../screener/ipo-winner-route';
import { otherPresets, OTHER_SCREENERS_ID, OTHER_SCREENERS_LABEL, REJECT_SCANNER_ID } from '../screener/other-presets';
import type { ScreenRow } from '../screener/types';
import { AI_SETUPS_ID, indexAiSetups, type AiSetupHit } from './ai-setups';
import { collectEvidence, CONVERGENCE_ID, rankConvergence } from './convergence';
import { ccDatedSignals } from './dated-setups';
import { HIDDEN_RULES, hiddenId, hiddenKey, hiddenKeys, hiddenMatches, initialHiddenSort, validHidden } from './hidden-view';
import { IBD_LEADERS_ID, IBD_LEADERS_NAME, rankIbdLeaders, type IbdWeekly } from './ibd-leaders';
import { NEW_SETUPS_ID, setupsInWindow, type SetupEntry } from './new-setups';
import { currentSupportClose, isResearchLens, lensMatches, researchSnapshot, RS_LENSES, runResearchLens, SUPPORT_LENSES, tickerKey } from './research-lenses';
import { datedShortlistEntries, evidenceDate, rankTechnicalShortlist, SHORTLIST_LIMIT, SHORTLISTS, type ShortlistHit, type ShortlistId } from './research-shortlists';
import { reviewMatches, type FlagNumber, type ReviewFilter } from './review';
import { aboveBothEMA, salesPass } from './sales-growth';
import { CC_SCREENS, DEFAULT_LAYOUT, DEFAULT_SUPPORT, firstPassing, inCapBand, liquid, marketOpen, poolForLive, runCc,
  sessionDone, SHORT_SCREENS, trendGate, withLive, type CcCtx, type CcLayout, type CcMarket, type LiveQuote } from './screens';

type Source = { id:string; name:string };
export type ScanChoice = Source & { include:boolean };
export type ScanItem = WlItem & { screens:Source[]; n?:string; px?:number|null; chg?:number|null; adr?:AdrReading; sec?:string|null };
export type ScanList = Source & { market:CcMarket; items:ScanItem[]; pending?:boolean; error?:string };
export interface ScanInput {
  rows:readonly ScreenRow[]|null; builtAt:string|null; now:Date;
  layout?:Partial<CcLayout>; saved?:readonly Screen[]; above200?:boolean;
  trendPass?:(ticker:string)=>boolean; supportPass?:(ticker:string)=>boolean; levelPass?:(ticker:string)=>boolean;
  trendPending?:boolean; levelPending?:boolean; bothEMA?:boolean; salesOnly?:boolean; ipoSales?:boolean;
  techKeys?:ReadonlySet<string>; held?:readonly string[];
  researchLists?:Partial<Record<ShortlistId,{hits:readonly ShortlistHit[];error?:boolean}>>;
  ai?:{hits:readonly AiSetupHit[];history?:readonly AiSetupHit[];unavailable?:readonly string[]}|null;
  setups?:{entries:readonly SetupEntry[];ibdWeekly?:IbdWeekly}|null;
  early?:EarlyScan;
  hidden?:HiddenPayload|null; rs?:RsScan|null; live?:Record<string,LiveQuote>;
  status?:(ticker:string)=>string|null|undefined; flag?:(ticker:string)=>FlagNumber|undefined;
  review?:ReviewFilter; ipoReview?:ReviewFilter; ignored?:ReadonlySet<string>;
  only?:readonly string[]; selected?:string; failures?:Record<string,string>;
  active?:{id:string;rows:readonly ScreenRow[];error?:string;pending?:boolean};
}

const portfolio = 'my-portfolio';
const canonical = (id:string) => isIpoWinner(id) ? IPO_SCREEN : id;
export {favoriteKey,parseStars} from './screen-favorites';

function screensFor(m:CcMarket,saved:readonly Screen[]) {
  const sources = new Map<string,Screen>();
  for (const screen of [...saved,...BUILT_IN_SCREENS]) {
    if (screen.market===m && !isIpoWinner(screen.id) && !sources.has(screen.id)) sources.set(screen.id,screen);
  }
  return sources;
}
export function scanCatalog(m:CcMarket,saved:readonly Screen[]=[]):ScanChoice[] {
  const choices = new Map<string,ScanChoice>();
  function add(id:string,name:string,include=true) {
    if (!choices.has(id)) choices.set(id,{id,name,include});
  }
  add(IPO_SCREEN,IPO_LABEL);
  if(m==='IN')add(EARLY_ID,EARLY_TITLE);
  add(NEW_SETUPS_ID,'New Stocks · 7 days');
  add(CONVERGENCE_ID,'Prime Setups · All Screens');
  if (m==='IN') for (const k of hiddenKeys) add(hiddenId(k),HIDDEN_RULES[k].title);
  for (const s of CC_SCREENS) add(s.id,s.name);
  add(IBD_LEADERS_ID,IBD_LEADERS_NAME);
  add(portfolio,m==='IN'?'My India Portfolio':'My US Portfolio',false);
  for (const s of SHORTLISTS) {
    if (m==='US' && s.id==='transformation-radar') continue;
    add(s.id,s.id==='technicals-best' ? m==='IN'?'India Technicals':'USA Technicals' : s.name);
  }
  for (const s of TREND_SCREENS) add('ss:'+trendScreenId(s.id,m),s.name);
  add(AI_SETUPS_ID,'AI Screeners');
  add(OTHER_SCREENERS_ID,OTHER_SCREENERS_LABEL);
  for (const s of [...RS_LENSES,...SUPPORT_LENSES]) add(s.id,s.label,s.id!=='rs:all');
  for (const s of screensFor(m,saved).values()) {
    add('ss:'+s.id,s.name,s.id!==REJECT_SCANNER_ID && s.id!=='us-overall' && s.filters.some(f=>!f.off));
  }
  return [...choices.values()];
}

// A US class share may be written BRK-B, BRK/B or BRK.B. Indian hyphens
// are literal. A named BSE listing must never borrow a same-name NSE quote.
function listing(m:CcMarket,raw:string,exch?:readonly string[]|null):WlItem|null {
  const clean=String(raw||'').trim().toUpperCase().split('@')[0];
  const split=clean.indexOf(':'), venue=split<0?'':clean.slice(0,split), name=clean.slice(split+1);
  if (m==='US') {
    if (exch?.length&&exch.every(x=>x==='NSE'||x==='BSE')) return null;
    const t=name.replace(/[-/]/g,'.'), x=usExchangeOf(venue||(exch?.length===1?exch[0]:undefined));
    if ((venue&&!x&&venue!=='US'&&venue!=='OTC')||/\.(NS|BO)$/.test(t)||!US_TICKER_RE.test(t)) return null;
    return {m,t,...(x?{x}:{})};
  }
  if (venue&&!['IN','NSE','BSE'].includes(venue)||exch?.length&&exch.every(x=>usExchangeOf(x))) return null;
  const t=name.replace(/\.(NS|BO)$/,'');
  if (!IN_TICKER_RE.test(t)) return null;
  const bse=venue==='BSE'||name.endsWith('.BO')||/^\d{6}$/.test(t)||exch?.length===1&&exch[0]==='BSE';
  return {m,t,...(bse?{x:'BSE'}:{})};
}

function itemsFor(m:CcMarket,source:Source,rows:readonly ScreenRow[],warn:(message:string)=>void,session:string,ignored?:ReadonlySet<string>) {
  const unique = new Map<string,ScanItem>();
  for (const row of rows) {
    const item=listing(m,row.t,row.exch);
    if (!item) { warn('Some matches have no valid market symbol'); continue; }
    const key=itemKey(item);
    if (!unique.has(key) && !ignored?.has(item.t) && !ignored?.has(key)) {
      unique.set(key,{...item,n:row.n,px:row.px,chg:row.chg,...(item.x!=='BSE'?{adr:adrReading(row,m,session)}:{}),sec:row.sec,screens:[source]});
    }
  }
  return [...unique.values()];
}

export function combineScans(market:CcMarket,id:string,name:string,lists:readonly ScanList[]):ScanList {
  const items = new Map<string,ScanItem>();
  const selected=[...new Map(lists.filter(l=>l.market===market).map(l=>[l.id,l])).values()];
  for (const list of selected) for (const item of list.items) {
    const key=itemKey(item), prior=items.get(key);
    if (prior) {
      for (const source of item.screens) if (!prior.screens.some(s=>s.id===source.id)) prior.screens.push(source);
    }
    else items.set(key,{...item,screens:[...item.screens]});
  }
  const failures=selected.filter(x=>x.error);
  return {market,id,name,items:[...items.values()],pending:selected.some(x=>x.pending),
    ...(failures.length ? {error:failures.length===1 ? failures[0].name+' · '+failures[0].error : failures.length+' screens have limited coverage'} : {})};
}

function scanEngine(m:CcMarket,input:ScanInput) {
  const {now,builtAt,live} = input, rows=input.rows??[];
  const session=lastCompletedSession(m,now), today=marketDate(m,now), open=marketOpen(m,now);
  const filters={...DEFAULT_LAYOUT,...input.layout}, support=filters.support??DEFAULT_SUPPORT;
  const ctx:CcCtx={market:m,now,sessionDone:sessionDone(m,now),smallMid:filters.smallMid,liquidOnly:filters.liquidOnly};
  let by:Map<string,ScreenRow>|undefined;
  const symbol=(raw:string,exch?:readonly string[]|null)=>{
    const it=listing(m,raw,exch);
    return it ? it.x==='BSE'?'BSE:'+it.t:it.t : '';
  };
  function lookup(t:string) {
    if (!by) {
      by=new Map<string,ScreenRow>();
      for (const r of rows) {
        const key=symbol(r.t,r.exch);
        if (key&&!by.has(key)) by.set(key,r);
      }
    }
    return by.get(t);
  }
  const screens=screensFor(m,input.saved??[]), results=new Map<Screen,ScreenRow[]>();
  let snapshot:ReturnType<typeof researchSnapshot>|undefined;
  const sharedResearch=()=>snapshot??=researchSnapshot(rows,m,builtAt,input.rs);
  const switchPass=(r:ScreenRow)=>(!ctx.smallMid||inCapBand(r,m))&&(!ctx.liquidOnly||liquid(r,m));
  function run(s:Screen) {
    let found=results.get(s);
    if (!found) { found=runScreen(rows,s.filters,now); results.set(s,found); }
    return found;
  }
  const quotes=live&&Object.keys(live).length?live:undefined;
  const quoted=(stocks:readonly ScreenRow[])=>quotes?withLive(stocks,quotes,m).map((r,i)=>
    r!==stocks[i]&&listing(m,r.t,r.exch)?.x==='BSE'?stocks[i]:r):stocks;
  // Legacy research groupers omit exchange prefixes. Separate BSE so it
  // cannot match an unrelated NSE listing in those joins.
  function dated(source:string,hits:readonly ShortlistHit[]) {
    const standard=datedShortlistEntries(source,hits.filter(h=>!h.ticker.startsWith('BSE:')),today);
    const bse=datedShortlistEntries(source,hits.filter(h=>h.ticker.startsWith('BSE:')),today);
    return [...standard,...bse.map(e=>({...e,ticker:'BSE:'+e.ticker}))];
  }
  const lists=SHORTLISTS.filter(s=>m==='IN'||s.id!=='transformation-radar');

  return function evaluate({id,name}:Source):ScanList {
    const list:ScanList={market:m,id,name,items:[]};
    const warn=(message:string)=>{list.error??=message};
    const missing=(key:string)=>{
      const reason=input.failures?.[key]??input.failures?.[id];
      if(reason) warn(reason); else list.pending=true;
    };
    const finish=(stocks:readonly ScreenRow[])=>{
      list.items=itemsFor(m,{id,name},stocks,warn,session,input.ignored);
      return list;
    };
    if (input.failures?.[id]) warn(input.failures[id]);
    if (input.active && canonical(input.active.id)===id) {
      if (input.active.pending)list.pending=true;
      if (input.active.error) warn(input.active.error);
      return finish(input.active.rows);
    }
    if (!input.rows) {missing('snapshot');return list;}
    if(id===EARLY_ID&&m==='IN'){
      const feed=input.early;
      if(!feed)missing('early');
      else if(!validEarly(feed,today))warn('Early Business Change is awaiting current data');
      else{
        if(feed.notes.length)warn('Partial Early Business Change coverage');
        return finish(feed.rows.filter(r=>r.status==='signal').map(r=>({
          ...lookup(symbol(r.t)),t:r.t,n:r.n,mc:r.mc,...(/^\d{6}$/.test(r.t)?{exch:['BSE']}:{})
        } as ScreenRow)));
      }
      return list;
    }
    const hidden=hiddenKey(id);
    if (hidden && m==='IN') {
      const feed=input.hidden;
      if (!feed) missing('hidden');
      else if (!validHidden(feed,session)||feed.asOf!==session) warn('Waiting for current Hidden Strength data');
      else {
        if (feed.notes.length || feed.priced<feed.universe) warn('Partial Hidden Strength coverage');
        return finish(hiddenMatches(feed.rows,hidden,'',initialHiddenSort).map(({row})=>({...lookup(symbol(row.t)),...row} as ScreenRow)));
      }
      return list;
    }
    const ipo=id===IPO_SCREEN, held=id===portfolio, short=SHORT_SCREENS.has(id), dma=id.startsWith('support:');
    const levels=(!short&&!dma&&!ipo) ? input.levelPass : undefined;
    const above=dma?support.above200:input.above200!==false;
    const double=!levels&&!held&&!ipo&&(dma?support.bothEMA:input.bothEMA);
    const sales=ipo?input.ipoSales:!held&&(dma?support.salesOnly:input.salesOnly);
    const review=ipo ? input.ipoReview??'all' : input.review??(held||id==='ss:'+REJECT_SCANNER_ID?'all':'active');
    if (!short&&!ipo && (levels?input.levelPending:above&&input.trendPending)) missing(levels?'levels':'trend');
    function gate(r:ScreenRow) {
      const identity=symbol(r.t,r.exch);
      if (!held&&!ipo) {
        const reason=trendGate(r);
        if (reason==='stretched'||(!levels&&above&&!short&&reason==='under')) return false;
      }
      if (double&&!aboveBothEMA(r) || sales&&!salesPass(r.revQYoY)) return false;
      if (!short&&!ipo) {
        if (levels) { if (!levels(identity)) return false; }
        else if (above) {
          const pass=dma?input.supportPass:input.trendPass;
          if (pass ? !pass(identity) : !(r.ema200!=null&&r.ema200>0&&r.px!=null&&r.px>r.ema200)) return false;
        }
      }
      return review==='all'||reviewMatches(review,identity.startsWith('BSE:')?null:input.status?.(identity),input.flag?.(identity));
    }
    function resolve(tickers:readonly string[]) {
      const found:ScreenRow[]=[];
      for (const raw of tickers) {
        const t=symbol(raw), row=lookup(t);
        if (!t) warn('Some matches have no valid market symbol');
        else if (row) found.push(row);
        else if (held) found.push({t,n:t} as ScreenRow);
        else warn('Some matches have no market snapshot');
      }
      return found;
    }
    function shortlist(key:ShortlistId):readonly ShortlistHit[] {
      if (key==='technicals-best') {
        if (!input.techKeys) { missing(key); return []; }
        const keys=new Set([...input.techKeys].map(t=>symbol(t)));
        return rankTechnicalShortlist(rows,keys,builtAt?new Date(builtAt):now);
      }
      const research=input.researchLists?.[key];
      if (!research) missing(key);
      if (research?.error) warn('Research could not be fully loaded');
      return (research?.hits??[]).map(h=>({...h,ticker:symbol(h.ticker)})).filter(h=>h.ticker);
    }
    function matches():readonly ScreenRow[] {
      if (ipo) {
        const scan=ipoCrossScan(rows,m,now);
        if (scan.checked<scan.total) warn('IPO history verified for '+scan.checked+' of '+scan.total);
        return resolve(scan.matched.map(h=>h.t));
      }
      if (held) {
        if (!input.held) missing(portfolio);
        return resolve(input.held??[]);
      }
      if (id===IBD_LEADERS_ID) {
        if (!input.setups?.ibdWeekly) warn('Showing current ranking without the weekly list');
        const ranking=input.setups?.ibdWeekly??rankIbdLeaders(rows,now,m);
        return resolve(ranking.leaders.map(r=>r.ticker));
      }
      const choice=lists.find(s=>s.id===id);
      if (choice) {
        const hits=shortlist(choice.id);
        const unique=[...new Set(hits.filter(h=>id!=='conviction-beats'||!h.late).map(h=>h.ticker))];
        const chosen=id==='conviction-beats'||levels?unique:firstPassing(unique,SHORTLIST_LIMIT,lookup);
        return resolve(chosen);
      }
      if (id===NEW_SETUPS_ID||id===AI_SETUPS_ID) {
        if (!input.ai) missing(AI_SETUPS_ID);
        const signals=input.ai?.hits??[];
        const ai=(id===NEW_SETUPS_ID?signals.concat(input.ai?.history??[]):signals).map(h=>({...h,ticker:symbol(h.ticker)})).filter(h=>h.ticker);
        if (input.ai?.unavailable?.length) warn('Some AI sources are unavailable');
        if (id===AI_SETUPS_ID) {
          if (input.failures?.[portfolio]) warn('Portfolio AI source is unavailable');
          const groups=indexAiSetups(ai.filter(h=>!h.ticker.startsWith('BSE:')),'');
          for (const [t,hits] of indexAiSetups(ai.filter(h=>h.ticker.startsWith('BSE:')),'')) groups.set('BSE:'+t,hits);
          const count=(r:ScreenRow)=>groups.get(symbol(r.t,r.exch))?.length??0;
          return rows.filter(r=>count(r)&&switchPass(r)).sort((a,b)=>count(b)-count(a)||a.t.localeCompare(b.t));
        }
        if (!input.setups) missing(NEW_SETUPS_ID);
        const entries=lists.flatMap(s=>s.id==='technicals-best'?[]:dated(s.id,shortlist(s.id)));
        for (const source of m==='IN'?['PUTS','PROOF']:['PUTS']) {
          const hits=ai.filter(h=>h.source===source).map(h=>({ticker:h.ticker,date:evidenceDate(m,h.date)}));
          entries.push(...dated('ai:'+source,hits));
        }
        const price=ccDatedSignals(rows,{...ctx,smallMid:false,liquidOnly:false},today);
        const recent=setupsInWindow([...(input.setups?.entries??[]),...entries,...price],today);
        recent.sort((a,b)=>b.date.localeCompare(a.date)||a.ticker.localeCompare(b.ticker));
        return resolve([...new Set(recent.map(h=>symbol(h.ticker)))]);
      }
      if (id===CONVERGENCE_ID||isResearchLens(id)) {
        const index=sharedResearch();
        if (!dma&&index.scan.past.source==='none') warn('Limited RS history');
        if (id===CONVERGENCE_ID) {
          const evidence=collectEvidence(rows,ctx,input.saved??[],builtAt,index);
          const ranked=rankConvergence(rows,ctx,evidence,live);
          if (open&&ranked.some(c=>!c.quoted)) warn('Some entry checks use snapshot prices');
          return ranked.map(c=>c.row);
        }
        let base=runResearchLens(rows,id,ctx,index);
        if (dma&&!open) {
          const current=base.filter(r=>currentSupportClose(r,session));
          if (current.length<base.length) warn('Skipped support setups without a current close');
          base=current;
        }
        if (dma&&open&&base.some(r=>!live?.[m+':'+r.t]?.last)) warn('Some support tests use snapshot prices');
        return quoted(base).filter(r=>lensMatches(r,id,ctx,index.byTicker.get(tickerKey(r.t))));
      }
      if (id===OTHER_SCREENERS_ID) {
        const counts=new Map<string,number>();
        for (const s of otherPresets(m)) if (s.id!==REJECT_SCANNER_ID) {
          for (const r of run(s)) counts.set(r.t,(counts.get(r.t)??0)+1);
        }
        return rows.filter(r=>counts.has(r.t)&&switchPass(r))
          .sort((a,b)=>counts.get(b.t)!-counts.get(a.t)!||a.t.localeCompare(b.t));
      }
      const cc=CC_SCREENS.find(s=>s.id===id);
      if (cc) {
        const c={...ctx,pricePass:levels};
        if (!cc.live||!open) return runCc(rows,cc,c);
        const pool=poolForLive(rows,cc,c);
        if (pool.some(r=>!quotes?.[m+':'+r.t]?.last||quotes[m+':'+r.t].chgPct==null)) warn('Some moves use snapshot prices');
        return runCc(quotes?quoted(pool):rows,cc,c);
      }
      const screen=id.startsWith('ss:')&&screens.get(id.slice(3));
      if (screen) {
        if (screen.id===REJECT_SCANNER_ID) return rows;
        const hits=run(screen), trend=trendScreenFor(screen.id,m);
        if (!trend) return hits.filter(switchPass);
        const key=trendSortKey(trend), dir=trendSortDir(trend);
        return [...hits].sort((a,b)=>((a[key]??0)-(b[key]??0))*dir||a.t.localeCompare(b.t));
      }
      warn('Screen is unavailable for this market');
      return [];
    }
    const raw=matches();
    const alreadyQuoted=id===CONVERGENCE_ID||isResearchLens(id)||open&&CC_SCREENS.some(s=>s.id===id&&s.live);
    return finish((alreadyQuoted?raw:quoted(raw)).filter(gate));
  };
}

export function buildScanFeed(m:CcMarket,stars:readonly string[],input:ScanInput) {
  const catalog=scanCatalog(m,input.saved), choices=new Map(catalog.map(s=>[s.id,s]));
  const favoriteIds=[...new Set(stars.map(canonical))];
  const include=new Set(favoriteIds);
  if (input.selected) include.add(canonical(input.selected));
  const allIds=catalog.filter(s=>s.include||include.has(s.id)).map(s=>s.id);
  const requested=new Set(input.only?.map(canonical)??allIds);
  if (requested.delete('all-screens')) for (const id of allIds) requested.add(id);
  if (!input.only||requested.delete('all-favorites')) for (const id of favoriteIds) requested.add(id);
  const evaluate=scanEngine(m,input);
  const computed=new Map<string,ScanList>();
  for (const id of requested) {
    const name=choices.get(id)?.name??id;
    if (!choices.has(id)) {
      computed.set(id,{market:m,id,name,items:[],error:'Screen is unavailable for this market'});
      continue;
    }
    try { computed.set(id,evaluate({id,name})); }
    catch { computed.set(id,{market:m,id,name,items:[],error:'Could not evaluate this screen'}); }
  }
  const favorites=favoriteIds.map(id=>computed.get(id)??{market:m,id,name:choices.get(id)?.name??id,items:[],pending:true});
  const combined=combineScans(m,'all-favorites','All favorites',favorites);
  let all:ScanList|undefined;
  return {favorites,combined,lists:[...computed.values()],get all():ScanList {
    if (!all) {
      const scanned=allIds.flatMap(id=>computed.get(id)??[]);
      all=combineScans(m,'all-screens','All screens',scanned);
      if (scanned.length<allIds.length) all.pending=true;
    }
    return all;
  }};
}
