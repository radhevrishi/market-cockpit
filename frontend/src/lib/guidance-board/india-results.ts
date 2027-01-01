// Operating context at the announcement date. These fields are intentionally
// outside the event score, analyst surprise, and promise-delivery paths.
import { fiscalQuarterEnd, resolveFyYear } from '../calendar-dates';
import { RP_RESULT_KEY, type RpRecord } from '../india-results-pdf';
import { SHOW_DAYS } from './config';
import { cachedStatement, reviewedStatement } from './india-statements';
import type { BookRow } from '../results-book';
import type { GbDelivery } from './delivery';
import { headIndex } from './score';
import type { GbRecord } from './types';

export interface IndiaResult {
  period:string; end:string; filed:string; retained?:true;
  basis:'consolidated'|'standalone'|'unverified';
  source:string; sourceKind:'Filing'|'NSE lookup'|'Dated table';
  financial:boolean;
  /** YoY percentages for the reported quarter. Sales is income for lenders. */
  sales:number|null; pat:number|null; eps:number|null;
  margin:number|null; marginPp:number|null;
  salesCr:number|null; patCr:number|null; priorPatCr?:number|null; epsRs?:number|null; marginSource?:string;
  previousSalesYoy:number|null; previousSource?:string; note?:string;
}

type History = NonNullable<GbDelivery['history']>;
type Proof = Pick<IndiaResult,'source'|'sourceKind'>;
const DAY=86400000;
const day=(x:unknown):x is string=>typeof x==='string' && /^20\d\d-\d\d-\d\d$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
const num=(x:unknown):x is number=>typeof x==='number' && Number.isFinite(x);
const value=(x:unknown)=>num(x)?x:null;
const round=(v:number)=>Math.round(v*10)/10;
const symbol=(s:string)=>String(s??'').trim().toUpperCase().replace(/\.NS$/,'');
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function proof(raw:string|null|undefined,t:string,basis?:string):Proof|undefined {
  if(!raw)return;
  try {
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return;
    if(/^www\.nseindia\.com$/.test(u.hostname)&&u.pathname==='/companies-listing/corporate-filings-financial-results'){
      const id=u.searchParams.getAll('symbol');
      if(id.length===1&&symbol(id[0])===symbol(t))return {source:raw,sourceKind:'NSE lookup'};
      return;
    }
    if(u.hostname==='www.screener.in'&&symbol(decodeURIComponent(u.pathname.split('/')[2]??''))===symbol(t)&&
      /^\/company\/[^/]+\/(?:consolidated\/)?$/.test(u.pathname)){
      if((basis==='consolidated'||basis==='standalone')&&u.pathname.endsWith('/consolidated/')!==(basis==='consolidated'))return;
      return {source:raw,sourceKind:'Dated table'};
    }
    if(/^(?:(?:nsearchives|archives|www)\.nseindia\.(?:com|in)|(?:www|www1)\.bseindia\.com)$/.test(u.hostname)
        && /\.pdf$/i.test(u.pathname))return {source:raw,sourceKind:'Filing'};
  }catch{ /* Suppress unverified links. */ }
  return undefined;
}

// A quarter and a half-year may have the same September end. A dated table
// can confirm the frequency, but it never backfills later performance into
// a past event. Require both exact reported amounts and a run of quarters.
function corroborates(row:BookRow,end:string,h:History|undefined,today:string) {
  if(!h||!day(h.asOf)||h.asOf>today||h.asOf<row.fd||h.scope!==row.salesBasis||
      !Array.isArray(h.rows)||!num(row.reportedSales)||!num(row.priorSales)||row.priorSales<=0)return false;
  if(proof(h.url,row.t,h.scope)?.sourceKind!=='Dated table')return false;
  const dt=new Date(end);
  for(let i=0;i<5;i++){
    const d=Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1-i*3,0);
    const matches=h.rows.filter(q=>q.end===d);
    if(matches.length!==1||!num(matches[0].rev)||matches[0].rev<=0||
      (i===0&&matches[0].rev!==row.reportedSales)||(i===4&&matches[0].rev!==row.priorSales))return false;
  }
  return !num(row.sg)||Math.abs(round((row.reportedSales/row.priorSales-1)*100)-row.sg)<0.11;
}

function measureNote(basis?:string){
  if(basis==='CONSTANT_CURRENCY')return 'Guidance uses constant currency. The reported figures use rupees.';
  else if(basis==='ORGANIC'||basis==='NON_GAAP')return 'The guidance uses a different measure from reported results.';
  return undefined;
}

function read(record:GbRecord,row:BookRow,today:string,history?:History):IndiaResult|undefined {
  if(row.precisionExcluded||(row.d&&(!day(row.d)||row.d>today))||!day(row.fd)||row.fd>record.d||Date.parse(record.d)-Date.parse(row.fd)>90*DAY)return;
  const change=record.ch[headIndex(record.ch,record.k!=='CUT')];
  const target=/^(?:(Q[1-4]|H[12])\s*)?FY\s*(?:20)?(\d\d)$/i.exec(change?.per??'');
  const q=/^(Q[1-4]|H[12])\s*FY\s*(?:20)?(\d\d)$/i.exec(row.q?.trim()??'');
  if(!target||!q||target[2]!==q[2]||change.scope==='segment')return;
  const part=q[1].toUpperCase(),period=part+' FY'+q[2];
  if(target[1]&&target[1].toUpperCase()!==part)return;
  if(row.issuerQuarter&&row.issuerQuarter!==period)return;
  const half=part[0]==='H',quarter=Number(part[1])*(half?2:1);
  const end=fiscalQuarterEnd(quarter,resolveFyYear(+q[2],new Date(row.fd))).toISOString().slice(0,10);
  if((row.reportedEnd&&row.reportedEnd!==end)||end>=row.fd||Date.parse(row.fd)-Date.parse(end)>120*DAY)return;
  if((half&&row.cadence==='quarterly')||(!half&&row.cadence==='half-yearly'))return;
  const fx=row.filingPrecision, review=row.salesEvidence;
  if(fx&&(fx.market!=='IN'||fx.ticker!==row.t||fx.filed!==row.fd||fx.periodEnd!==end||half))return;
  if(review&&(row.t!=='MACPOWER'||row.fd!=='2026-10-26'||period!=='Q2 FY27'))return;
  const g=row.growthEvidence;
  const mon=months[Number(end.slice(5,7))-1],year=Number(end.slice(0,4));
  if(g&&(!proof(g.source,row.t,g.basis)||g.period!==mon+' '+year||g.prior!==mon+' '+(year-1)))return;
  const scopes=new Set([row.salesBasis,g?.basis,fx?'consolidated':review?'standalone':null].filter(Boolean));
  if(scopes.size>1)return;
  const scope=[...scopes][0];
  const basis=scope==='consolidated'||scope==='standalone'?scope:'unverified';
  const precision=fx??review;
  const ref=precision?proof(precision.source+'#page='+precision.page,row.t)
    :proof(row.url,row.t,basis)??proof(g?.source,row.t,basis);
  if(!ref)return;
  const financial=!!row.fin;
  const result:IndiaResult={period,end,filed:row.fd,basis,...ref,financial,
    sales:null,pat:null,eps:null,margin:null,marginPp:null,salesCr:null,patCr:null,previousSalesYoy:null};
  // Keep the mismatch visible, but do not show group results alongside a
  // parent-only commitment (or the reverse).
  if(change.scope&&change.scope!=='unspecified'&&change.scope!==basis)
    return {...result,note:'Guidance is '+change.scope+'. The result basis is '+basis+'. Figures withheld.'};
  if(row.cadence==='unverified'&&!precision&&(half||!corroborates(row,end,history,today)))
    return {...result,note:'Quarter versus half-year could not be established. Figures withheld.'};

  const notes:string[]=[];
  if(row.cadence==='unverified'&&!precision)
    notes.push('Quarterly sales agree with both dated columns in the company history.');
  if(basis==='unverified')notes.push('Reporting basis unverified. Read the filing before comparing.');
  const caveat=measureNote(change.basis);
  if(caveat)notes.push(caveat);
  // Precision filings store INR lakh. Book amounts are already INR crore.
  result.salesCr=precision?precision.sales.current/100:value(row.reportedSales);
  result.patCr=precision?precision.pat.current/100:value(row.reportedPat);
  result.priorPatCr=precision?precision.pat.prior/100:value(row.priorPat);
  result.epsRs=value(row.reportedEps);
  result.sales=precision?precision.sales.yoy:num(row.priorSales)&&row.priorSales<=0?null:value(row.sg);
  result.pat=precision?precision.pat.yoy:num(row.priorPat)&&row.priorPat<=0?null:value(row.pg);
  result.eps=value(row.eg);
  // A prior loss is not a percentage base. A conflicting percentage does
  // not override an amount. Keep the amount and point to the source.
  if(!precision){
    for(const [k,current,prior] of [['sales',result.salesCr,row.priorSales],['pat',result.patCr,row.priorPat]] as const){
      const yoy=result[k];
      if(num(yoy)&&num(current)&&num(prior)&&prior>0&&Math.abs(round((current/prior-1)*100)-yoy)>0.11){
        result[k]=null;
        notes.push((k==='sales'?'Revenue':'PAT')+' growth conflicts with the reported amounts.');
      }
    }
  }
  if(!financial){
    result.margin=value(row.om);
    result.marginPp=value(row.opmChange)??(num(row.om)&&num(row.omp)?round(row.om-row.omp):null);
  }
  if(num(row.priorPat)&&row.priorPat<0&&num(result.patCr)&&result.patCr>0)
    notes.push('PAT turned positive from a loss a year earlier.');
  if(!half&&num(row.prevSalesYoy)){
    const prev=proof(row.prevSalesSource,row.t,basis);
    if(prev){result.previousSalesYoy=row.prevSalesYoy;result.previousSource=prev.source;}
  }
  if(notes.length)result.note=notes.join(' ');
  return result;
}

export function matchIndiaResults(records:readonly GbRecord[],rows:readonly BookRow[],today:string,
  deliveries?:ReadonlyMap<string,GbDelivery>):Map<string,IndiaResult> {
  const found=new Map<string,IndiaResult>();
  if(!day(today))return found;
  const bySymbol=new Map<string,BookRow[]>();
  for(const row of rows){
    if(!row||!day(row.fd)||row.fd>today)continue;
    const t=symbol(row.t);
    if(!/^[A-Z0-9][A-Z0-9&-]{0,28}$/.test(t)||/^\d+$/.test(t))continue;
    const list=bySymbol.get(t)??[];
    list.push(row);bySymbol.set(t,list);
  }
  for(const r of records){
    if(r.m!=='IN'||r.k==='CONTEXT'||!r.id||!day(r.d)||r.d>today||!r.ch?.length)continue;
    const pool=bySymbol.get(symbol(r.t))?.filter(x=>x.fd<=r.d);
    if(!pool?.length)continue;
    const last=pool.reduce((a,b)=>a.fd>b.fd?a:b).fd;
    const same=pool.filter(x=>x.fd===last);
    // A conflicting copy or a correction must not cause a fallback to an
    // older quarter. Only identical reports collapse.
    const matches=same.map(x=>read(r,x,today,deliveries?.get(r.t)?.history));
    const scope=r.ch[headIndex(r.ch,r.k!=='CUT')]?.scope;
    const exact=scope&&scope!=='unspecified'?matches.filter(x=>x?.basis===scope):[];
    const accepted=exact.length?exact:matches;
    const first=accepted[0];
    if(!first||!accepted.every(x=>JSON.stringify(x)===JSON.stringify(first)))continue;
    const reviewed=(scope==='standalone'||scope==='consolidated')&&scope!==first.basis
      ?reviewedStatement(symbol(r.t),scope,first.filed,first.period,first.end):undefined;
    if(reviewed){
      const caveat=measureNote(r.ch[headIndex(r.ch,r.k!=='CUT')].basis);
      if(caveat)reviewed.note=[reviewed.note,caveat].join(' ');
    }
    found.set(r.id,reviewed??first);
  }
  return found;
}

// One batch of existing checked statements for explicit scope conflicts.
// Never queue or extract a new document here.
export async function resolveIndiaStatements(records:readonly GbRecord[],found:Map<string,IndiaResult>,
  fetchSaved:(keys:string[])=>Promise<(RpRecord|null)[]>,today?:string){
  const pending=new Map<string,((pdf:RpRecord)=>void)[]>();
  for(const r of records){
    const base=found.get(r.id);
    if(!base||r.m!=='IN'||base.retained||!base.period.startsWith('Q')||base.filed>r.d||
      (today&&(!day(today)||r.d>today))||!proof(base.source,r.t,base.basis))continue;
    const change=r.ch[headIndex(r.ch,r.k!=='CUT')],scope=change?.scope;
    if((scope!=='standalone'&&scope!=='consolidated')||scope===base.basis)continue;
    const t=symbol(r.t),key=RP_RESULT_KEY(t,base.end);
    const list=pending.get(key)??[];
    list.push(pdf=>{
      const x=cachedStatement(t,scope,base,pdf,today);
      if(!x)return;
      const caveat=measureNote(change.basis);
      if(caveat)x.note=[x.note,caveat].join(' ');
      found.set(r.id,x);
    });
    pending.set(key,list);
  }
  if(!pending.size)return found;
  const keys=[...pending.keys()];
  const rows=await fetchSaved(keys).catch(()=>[]);
  if(rows.length===keys.length)rows.forEach((pdf,i)=>{
    if(pdf)pending.get(keys[i])?.forEach(apply=>apply(pdf));
  });
  return found;
}

export async function readIndiaResults(records:readonly GbRecord[],today:string,
  deliveries?:ReadonlyMap<string,GbDelivery>,saved?:readonly IndiaStatementLink[]):Promise<Map<string,IndiaResult>> {
  if(!records.some(r=>r.m==='IN'))return new Map();
  // Never call getBook(): on a cold miss it starts a grading/price pass.
  const {restoreSavedBook}=await import('../results-book-server');
  const book=await restoreSavedBook('IN').catch(()=>null);
  if(book?.market!=='IN'||!Array.isArray(book.rows)||!book.rows.length){
    if(saved?.length)throw new Error('Saved India results unavailable');
    return new Map();
  }
  const found=matchIndiaResults(records,book.rows,today,deliveries);
  await resolveIndiaStatements(records,found,async keys=>(await import('../kv')).kvMGet<RpRecord>(keys),today);
  return restoreAnnouncementStatements(records,book.rows,found,today,saved);
}

// The saved results book replaces each issuer's row when the next quarter
// arrives. Keep the originally matched statement in the board's existing
// record store. It is shown only alongside the same public guidance and is
// never used as today's earnings input.
export type IndiaStatementLink={id:string;identity:string;result:IndiaResult};
const archiveLabel='At announcement · a newer quarter has since been filed. ';
function identity(r:GbRecord,x:IndiaResult,today:string){
  const c=r.ch[headIndex(r.ch,r.k!=='CUT')];
  if(r.m!=='IN'||!['RAISE','MIXED','CUT','REAFFIRM'].includes(r.k)||!r.id||!c||c.review||r.review?.length||
      !day(r.d)||r.d>today||Date.parse(today)-Date.parse(r.d)>SHOW_DAYS*DAY||
      !r.src?.u?.startsWith('https://')||r.src.primary===false||!day(x.end)||!day(x.filed)||
      x.end>=x.filed||x.filed>r.d||Date.parse(x.filed)-Date.parse(x.end)>120*DAY||
      Date.parse(r.d)-Date.parse(x.filed)>90*DAY||!num(x.salesCr)||x.salesCr<=0||
      !['standalone','consolidated'].includes(x.basis)||
      (c.scope&&c.scope!=='unspecified'&&c.scope!==x.basis)||
      proof(x.source,r.t,x.basis)?.sourceKind!==x.sourceKind||
      (x.previousSource&&!proof(x.previousSource,r.t,x.basis))||
      (x.marginSource&&!proof(x.marginSource,r.t,x.basis)))return;
  const q=/^Q([1-4]) FY(\d\d)$/.exec(x.period);
  const target=/^(?:Q([1-4])\s*)?FY\s*(?:20)?(\d\d)$/i.exec(c.per);
  if(!q||!target||target[2]!==q[2]||(target[1]&&target[1]!==q[1])||
      fiscalQuarterEnd(+q[1],resolveFyYear(+q[2],new Date(x.filed))).toISOString().slice(0,10)!==x.end)return;
  return JSON.stringify([r.t,r.d,r.k,r.src.u,c.m,c.scope,c.basis,c.per,c.a,c.b,c.u,c.cur,c.pct,c.quote,x.source,x.basis,x.end,x.filed]);
}

export function saveAnnouncementStatements(records:readonly GbRecord[],found:ReadonlyMap<string,IndiaResult>,today:string) {
  if(!day(today))return [];
  const out:IndiaStatementLink[]=[];
  for(const r of records){
    const x=found.get(r.id);
    if(!x)continue;
    const key=identity(r,x,today);
    if(key)out.push({id:r.id,identity:key,result:x});
  }
  return out.sort((a,b)=>b.result.filed.localeCompare(a.result.filed)||a.id.localeCompare(b.id)).slice(0,500);
}

export function restoreAnnouncementStatements(records:readonly GbRecord[],rows:readonly BookRow[],found:Map<string,IndiaResult>,
  today:string,saved?:readonly IndiaStatementLink[]){
  if(!day(today)||!Array.isArray(saved)||!saved.length)return found;
  const links=new Map<string,IndiaStatementLink>();
  for(const x of saved.slice(0,500))if(x?.id&&x.result&&x.identity)links.set(x.id,x);
  const current=new Map<string,BookRow[]>();
  for(const row of rows){
    if(!row?.t)continue;
    const key=symbol(row.t),list=current.get(key)??[];
    list.push(row);current.set(key,list);
  }
  for(const r of records){
    if(found.has(r.id))continue;
    const saved=links.get(r.id),newer=current.get(symbol(r.t));
    if(!saved||!newer?.length||identity(r,saved.result,today)!==saved.identity)continue;
    const x=saved.result;
    // A changed statement for the same quarter, an exclusion or a missing
    // issuer is never evidence of a rollover. Never bypass a disputed row.
    const moved=newer.every(b=>{
      if(!day(b.fd)||b.fd<=r.d||b.fd>today||!day(b.reportedEnd)||b.reportedEnd<=x.end||
          b.reportedEnd>=b.fd||Date.parse(b.fd)-Date.parse(b.reportedEnd)>120*DAY||
          b.precisionExcluded||b.cadence==='half-yearly'||!proof(b.url,r.t,b.salesBasis))return false;
      const q=/^Q([1-4])\s*FY\s*(?:20)?(\d\d)$/i.exec(b.q??'');
      return !!q&&(!b.issuerQuarter||b.issuerQuarter==='Q'+q[1]+' FY'+q[2])&&
        fiscalQuarterEnd(+q[1],resolveFyYear(+q[2],new Date(b.fd))).toISOString().slice(0,10)===b.reportedEnd;
    });
    if(moved)found.set(r.id,{...x,retained:true,note:x.note?.startsWith(archiveLabel)?x.note:archiveLabel+(x.note??'')});
  }
  return found;
}
