// Board refresh only. Read existing price-independent evidence in bounded
// batches, without starting an earnings scan or contacting a data vendor.
import { dbQuery } from '../db';
import { kvGet, kvGetStrict, kvMGet, kvSet } from '../kv';
import { isSecondary } from '../call-secondary';
import { compareTarget, type Citation, type PendingTarget } from '../delivery-checks';
import reviewed from '../reviewed-call-targets.json';
import { US_BENCH_KEY_UPSERT, type BenchDoc } from '../server-bench-upsert';
import { US_DELIVERY_VERSION, type UsDeliverySeries } from '../gu-us-quarters';
import type { SkyFacts } from '../gu-skygold-facts';
import type { GbMarket, GbRecord } from './types';
import { operatingHistory, reviewedLine, recordsDelivery, summarizeDelivery, usLines, type DeliveryFacts, type DeliveryLine, type GbDelivery } from './delivery';

interface Table {headers:string[];rows:Record<string,(number|null)[]>}
export function datedSeries(table?:Table):DeliveryFacts['quarters'] {
  if(!Array.isArray(table?.headers)||!table?.rows)return null;
  const labels=table.headers.map(x=>typeof x==='string'?x.trim():'');
  const column=(re:RegExp)=>{
    const matches=Object.entries(table.rows).filter(([key])=>re.test(key));
    const data=matches.length===1?matches[0][1]:null;
    return Array.isArray(data)&&data.length===labels.length?data:labels.map(()=>null);
  };
  return {labels,sales:column(/^(sales|revenue)$/i),pat:column(/^net profit$/i),op:column(/^operating profit$/i),
    eps:column(/^EPS in Rs$/i)};
}
interface StoredTable {ticker:string;scope:string;asof:string;a?:Table;q?:Table}
async function indianTables(tickers:string[]) {
  const tables=await dbQuery<StoredTable>(`
    SELECT split_part(upper(ticker), ':', 1) AS ticker, payload->>'basis' AS scope,
      to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS asof,
      payload#>'{raw,T,a}' AS a, payload#>'{raw,T,q}' AS q
    FROM screener_store WHERE market='IN' AND kind='fund'
      AND split_part(upper(ticker), ':', 1)=ANY($1)`,[tickers]).catch(()=>null);
  const data=new Map<string,DeliveryFacts|null>();
  for(const {ticker,scope,asof,a,q} of tables??[]){
    if(scope!=='consolidated'&&scope!=='standalone')continue;
    data.set(ticker,data.has(ticker)?null:{ticker,scope,market:'IN',source:'Screener.in',asOf:asof,fyEndMonth:3,
      url:'https://www.screener.in/company/'+encodeURIComponent(ticker)+(scope==='consolidated'?'/consolidated/':'/'),
      years:datedSeries(a),quarters:datedSeries(q)});
  }
  return data;
}

type InCache={facts:SkyFacts|null;checkedAt?:number};
type UsCache={s:UsDeliverySeries|null;at:number};
async function cachedFacts(m:GbMarket,tickers:string[],now:Date){
  if(!tickers.length)return new Map<string,DeliveryFacts|null>();
  const found=m==='IN'?await indianTables(tickers):new Map<string,DeliveryFacts|null>();
  const need=tickers.filter(t=>!found.has(t));
  for(let i=0;i<need.length;i+=100){
    const batch=need.slice(i,i+100);
    const entries=await kvMGet<InCache|UsCache>(batch.map(t=>m==='US'?'gu-us-delivery:v'+US_DELIVERY_VERSION+':'+t:'gu-skygold:in:v4:'+t)).catch(()=>[]);
    entries.forEach((v,j)=>{
      if(!v||typeof v!=='object')return;
      const at='at' in v?v.at:v.checkedAt;
      if(!at||!Number.isFinite(at)||at>now.getTime()||at<0)return;
      const ticker=batch[j],asOf=new Date(at).toISOString().slice(0,10);
      if('s' in v&&m==='US'&&v.s?.v===US_DELIVERY_VERSION){
        found.set(ticker,{market:m,ticker,asOf,scope:'consolidated',source:'SEC company facts',
          url:'https://www.sec.gov/edgar/search/#/q='+encodeURIComponent(ticker),years:v.s.years,quarters:v.s.quarters,fyEndMonth:v.s.fyEndMonth});
      }else if('facts' in v&&v.facts?.ticker===ticker&&v.facts.market==='IN'&&m==='IN'){
        const f=v.facts,scope=/\(consolidated\)/i.test(f.source)?'consolidated':/\(standalone\)/i.test(f.source)?'standalone':null;
        if(scope)found.set(ticker,{market:m,ticker,asOf,scope,source:f.source,
          url:'https://www.screener.in/company/'+encodeURIComponent(ticker)+(scope==='consolidated'?'/consolidated/':'/'),
          years:f.years,quarters:f.quarters,fyEndMonth:3});
      }
    });
  }
  return found;
}

// Persist only validated public pairs, never a graded card or any owner's
// selections. The graded-day join is incremental across board refreshes.
async function usHistory(prints:readonly unknown[],today:string){
  const key='guidance-board:delivery:v1:US';
  type Entry={ticker:string;line:DeliveryLine};
  const [history,bench]=await Promise.all([
    kvGetStrict<Entry[]>(key).catch(()=>undefined),
    kvGet<BenchDoc>(US_BENCH_KEY_UPSERT).catch(()=>null),
  ]);
  const incoming=[...(Array.isArray(bench?.entries)?bench.entries:[]),...prints].flatMap(usLines);
  const rows=new Map<string,Entry>();
  for(const e of [...(Array.isArray(history)?history:[]),...incoming]){
    const x=e?.line;
    if(!x||!Number.isFinite(Date.parse(x.resultDay))||x.resultDay>today||Date.parse(today)-Date.parse(x.resultDay)>1096*86400000)continue;
    rows.set([e.ticker,x.period,x.metric,x.basis,x.day,x.guideUrl,x.low,x.high,x.actual].join('|'),e);
  }
  const saved=[...rows.values()];
  if(history!==undefined&&incoming.length&&JSON.stringify(saved)!==JSON.stringify(history))
    await kvSet(key,saved,1097*86400).catch(()=>{});
  return saved;
}
type EarlierCall = Pick<PendingTarget,'period'|'text'|'day'|'url'|'page'|'anchor'|'pdfSha256'|'status'|'progress'|'update'> &
  {ticker:string;fd:string};
const original = (u:string)=>u.split('#')[0];
const dated = (s:string)=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function cited(c:Citation) {
  return /^https:\/\/[^/\s]+\//i.test(c.url)&&!isSecondary(original(c.url))&&Number.isInteger(c.page)&&c.page>0&&
    !!c.anchor?.trim()&&/^[a-f0-9]{64}$/.test(c.pdfSha256)&&dated(c.day);
}
// A prior call can explain a revision even before the target period
// closes. Join the reviewed update on its exact primary document. Do not
// assert that a different commitment in that document is the headline.
export function priorCallNotes(records:readonly GbRecord[],today:string,open:readonly EarlierCall[]=reviewed.open){
  const byRecord:NonNullable<GbDelivery['priorCalls']>={};
  for(const r of records){
    // Older reviewed transcripts have no primary flag. A matching URL
    // must still belong to the independently reviewed and cited update.
    if(r.m!=='IN'||r.src.primary===false||r.src.ty!=='TRANSCRIPT'||!r.src.u||
      r.k==='UNSURE'||!dated(r.d)||!dated(today)||r.d>today)continue;
    for(const p of open){
      const u=p.update;
      if(p.ticker!==r.t||!u||!dated(p.fd)||!p.progress?.trim()||!p.text?.trim()||p.status!=='future'||!/^FY\d\d$/.test(p.period)||
        !r.ch.some(c=>c.per===p.period&&!c.review)||!cited(p)||!cited(u)||original(u.url)!==original(r.src.u)||
        original(p.url)===original(u.url)||p.pdfSha256===u.pdfSha256||p.day>=r.d||p.day>=p.fd||p.fd>u.day||
        today<u.day||r.d>u.day||Date.parse(u.day)-Date.parse(r.d)>30*86400000||today>'20'+p.period.slice(-2)+'-03-31')continue;
      const list=byRecord[r.id]??=[];
      const prior=original(p.url)+'#page='+p.page,update=original(u.url)+'#page='+u.page;
      if(!list.some(x=>x.prior===prior&&x.text===p.text))list.push({
        period:p.period,text:p.text,day:p.day,prior,progress:p.progress,filed:u.day,update,
      });
    }
  }
  return Object.keys(byRecord).length?byRecord:undefined;
}

export async function readDeliveries(m:GbMarket,tickers:readonly string[],now:Date,recs:readonly GbRecord[]=[],usPrints:readonly unknown[]=[]){
  const wanted=new Set(tickers),today=now.toISOString().slice(0,10);
  const out=new Map<string,GbDelivery>(),pairs=new Map<string,DeliveryLine[]>(),records=new Map<string,GbRecord[]>();
  if(!wanted.size)return out;
  for(const r of recs)if(r.m===m&&wanted.has(r.t))records.set(r.t,[...(records.get(r.t)??[]),r]);
  const factsJob=cachedFacts(m,[...records.keys()],now).catch(()=>new Map<string,DeliveryFacts>());
  if(m==='IN'){
    for(const row of reviewed.comparisons){
      if(!wanted.has(row.ticker))continue;
      const check=compareTarget(row,row.ticker,row.fd,row.period);
      if(check)pairs.set(row.ticker,[...(pairs.get(row.ticker)??[]),reviewedLine(check)]);
    }
  }else{
    for(const {ticker,line} of await usHistory(usPrints,today))if(wanted.has(ticker))
      pairs.set(ticker,[...(pairs.get(ticker)??[]),line]);
  }
  const facts=await factsJob;
  for(const t of wanted){
    const f=facts.get(t);
    const d=f?recordsDelivery(records.get(t)??[],f,today):null;
    const info=summarizeDelivery([...(pairs.get(t)??[]),...(d?.lines??[])],today,d?.bases);
    if(f)info.history=operatingHistory(f,today);
    if(d?.hurdles)info.hurdles=d.hurdles;
    if(d?.scenarios)info.scenarios=d.scenarios;
    if(m==='IN')info.priorCalls=priorCallNotes(records.get(t)??[],today);
    if(info.timeline.length||info.priorCalls||info.scenarios||info.hurdles||info.history||Object.keys(info.bases).length)out.set(t,info);
  }
  return out;
}
