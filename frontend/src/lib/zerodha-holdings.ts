/** Server/local-only Kite Connect holdings adapter. Never imported by a browser.
 * No trades, automatic portfolio writes, or credential persistence.
 */
import {parseIndiaSnapshot,SNAPSHOT_MAX_ROWS} from './broker-snapshot';

export interface KiteSnapshotCredentials {apiKey:string;accessToken:string;expectedUserId:string}
const origin='https://api.kite.trade';
type Fetcher=typeof fetch;
function record(v:unknown):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid Kite response structure.');
 return v as Record<string,unknown>;
}
function decimal(n:number):string{
 const s=String(n);
 if(!/[eE]/.test(s))return s;
 // Avoid changing a tiny or precise cost through rounding.
 throw Error('Average price requires manual reconciliation.');
}
export function normalizeKiteHoldings(data:unknown,now=Date.now()):string{
 if(!Array.isArray(data)||data.length<1||data.length>SNAPSHOT_MAX_ROWS)throw Error('Empty or oversized broker holdings; no snapshot generated.');
 const at=new Date(now).toISOString().replace(/\.\d{3}Z$/,'Z');
 const rows=['symbol,exchange,quantity,average_price,as_of'];
 for(const [i,raw] of data.entries()){
  const h=record(raw);
  const fail=()=>{throw Error('Holding '+(i+1)+' requires manual reconciliation; no snapshot generated.');};
  // This integration intentionally supports only unambiguous settled cash-equity
  // holdings. Do not silently drop BSE, MTF, discrepancies or intraday activity.
  if(h.exchange!=='NSE'||h.product!=='CNC'||typeof h.tradingsymbol!=='string'||!Number.isSafeInteger(h.quantity)||Number(h.quantity)<=0||
     h.t1_quantity!==0||h.used_quantity!==0||h.realised_quantity!==h.quantity||
     h.discrepancy!==false||(h.collateral_quantity!==undefined&&h.collateral_quantity!==0)||
     typeof h.average_price!=='number'||!Number.isFinite(h.average_price)||h.average_price<=0)fail();
  if(h.mtf!=null){
    const m=record(h.mtf);
    if(m.quantity!==0)fail();
  }
  rows.push([h.tradingsymbol,'NSE',h.quantity,decimal(h.average_price as number),at].join(','));
 }
 const csv=rows.join('\n')+'\n';
 const parsed=parseIndiaSnapshot(csv,now);
 if(!parsed.ok)throw Error(parsed.error);
 return csv;
}

/** zzz1384 — automatic sync: read EVERY holding instead of failing the whole
 * account on one unusual line. A holding is written only when its quantity and
 * cost are unambiguous; anything else is KEPT exactly as it is in the book
 * (never added, changed or removed) and listed with the reason.
 *  - shares bought in the last day (t1_quantity) are owned: quantity + t1
 *  - shares sold today (used_quantity) are taken off: quantity + t1 − used
 *    (0 left = sold out → absent, removed only after two separate checks)
 *  - BSE-listed, pledged, MTF, discrepancy, zero cost, odd product = kept as is */
export type KiteKept={symbol:string;reason:string};
/** zzz1402 — today's delivery (CNC) executions on NSE, per symbol. Kite lists a stock under holdings only from the day after
 * it is bought, so a check on the buy day used to miss it (owner, 17 Dec: TALBROAUTO / EIHOTEL / KARAMTARA … never added). */
export interface DayFlow{buyQty:number;buyCost:number;sellQty:number}
export function cncDayFlows(data:unknown,now=Date.now()):Map<string,DayFlow>{
 const out=new Map<string,DayFlow>();
 if(!Array.isArray(data))return out;
 const day=new Date(now+330*60_000).toISOString().slice(0,10);
 for(const raw of data){
  const t=record(raw);
  if(t.exchange!=='NSE'||t.product!=='CNC')continue;
  const sym=typeof t.tradingsymbol==='string'?t.tradingsymbol.toUpperCase():'';
  const qty=Number(t.quantity??t.filled),px=Number(t.average_price);
  if(!/^[A-Z0-9][A-Z0-9&-]{0,29}$/.test(sym)||typeof t.fill_timestamp!=='string'||t.fill_timestamp.slice(0,10)!==day)continue;
  if(!Number.isSafeInteger(qty)||qty<=0||!Number.isFinite(px)||px<=0)continue;
  const f=out.get(sym)??{buyQty:0,buyCost:0,sellQty:0};
  if(t.transaction_type==='BUY'){f.buyQty+=qty;f.buyCost+=qty*px;}else if(t.transaction_type==='SELL')f.sellQty+=qty;else continue;
  out.set(sym,f);
 }
 return out;
}
export function classifyKiteHoldings(data:unknown,now=Date.now(),flows:ReadonlyMap<string,DayFlow>=new Map()):{csv:string|null;kept:KiteKept[];written:number}{
 if(!Array.isArray(data)||(data.length<1&&!flows.size)||data.length>SNAPSHOT_MAX_ROWS)throw Error('Empty or oversized broker holdings; no snapshot generated.');
 const at=new Date(now).toISOString().replace(/\.\d{3}Z$/,'Z');
 const kept:KiteKept[]=[];
 const good=new Map<string,{qty:number;avg:number}>();
 const dup=new Set<string>();
 const int=(v:unknown)=>v===undefined||v===null?0:(Number.isSafeInteger(v)&&Number(v)>=0?Number(v):NaN);
 for(const raw of data){
  const h=record(raw);
  const sym=typeof h.tradingsymbol==='string'?h.tradingsymbol.toUpperCase():'';
  if(!/^[A-Z0-9][A-Z0-9&-]{0,29}$/.test(sym)){kept.push({symbol:String(h.tradingsymbol??'?').slice(0,30),reason:'unreadable symbol'});continue;}
  if(good.has(sym)||dup.has(sym)){good.delete(sym);dup.add(sym);continue;}
  const q=int(h.quantity),t1=int(h.t1_quantity),used=int(h.used_quantity),coll=int(h.collateral_quantity);
  const mtf=h.mtf&&typeof h.mtf==='object'?int((h.mtf as Record<string,unknown>).quantity):0;
  let reason='';
  if(h.exchange!=='NSE')reason='listed on '+String(h.exchange??'?')+' (book uses NSE symbols)';
  else if(h.product!=='CNC')reason='product '+String(h.product??'?');
  else if(![q,t1,used,coll,mtf].every(Number.isFinite))reason='quantity not readable';
  else if(coll>0)reason='shares pledged as collateral';
  else if(mtf>0)reason='margin (MTF) position';
  else if(h.discrepancy!==false&&h.discrepancy!==undefined)reason='broker shows a discrepancy';
  else if(typeof h.average_price!=='number'||!Number.isFinite(h.average_price)||h.average_price<=0||/[eE]/.test(String(h.average_price)))reason='average cost not available';
  if(reason){kept.push({symbol:sym,reason});dup.add(sym);continue;}
  // today's CNC buys are not in holdings yet; a sell beyond the settled shares (used) came out of today's buy
  const f=flows.get(sym);
  const held=q+t1-used,todayBuys=f?Math.max(0,f.buyQty-Math.max(0,f.sellQty-used)):0;
  const net=held+todayBuys;
  if(net<=0)continue; // sold out today → absent (two separate checks before removal)
  const avg=todayBuys>0&&f?(Math.max(0,held)*(h.average_price as number)+todayBuys*(f.buyCost/f.buyQty))/net:h.average_price as number;
  good.set(sym,{qty:net,avg:Math.round(avg*100)/100});
 }
 // bought today and not in holdings at all (first purchase of that company)
 const listed=new Set(data.map(r=>{const t=record(r).tradingsymbol;return typeof t==='string'?t.toUpperCase():'';}));
 for(const [sym,f] of flows){
  if(listed.has(sym)||good.has(sym)||dup.has(sym))continue;
  const net=f.buyQty-f.sellQty;
  if(net>0&&f.buyQty>0)good.set(sym,{qty:net,avg:Math.round(f.buyCost/f.buyQty*100)/100});
 }
 for(const s of dup)if(!good.has(s)&&!kept.some(k=>k.symbol===s))kept.push({symbol:s,reason:'listed twice by the broker'});
 const rows=['symbol,exchange,quantity,average_price,as_of'];
 for(const [s,v] of good)rows.push([s,'NSE',v.qty,String(v.avg),at].join(','));
 if(rows.length<2)return {csv:null,kept,written:0};
 const csv=rows.join('\n')+'\n';
 const parsed=parseIndiaSnapshot(csv,now);
 if(!parsed.ok)throw Error(parsed.error);
 return {csv,kept,written:good.size};
}

/** Read-only by design: the only Kite paths this app can call. No order endpoint exists in this code. */
export async function readKiteData(credentials:KiteSnapshotCredentials,path:'/user/profile'|'/portfolio/holdings'|'/trades',fetcher:Fetcher=fetch):Promise<unknown>{
 const {apiKey,accessToken,expectedUserId}=credentials;
 // zzz1384 — runtime allow-list too (not only the type): this app never reaches an order, funds or GTT endpoint.
 if(path!=='/user/profile'&&path!=='/portfolio/holdings'&&path!=='/trades')throw Error('Kite path not allowed.');
 // Prevent header injection and accidental whitespace/empty credentials.
 if(!/^[A-Za-z0-9_-]{1,256}$/.test(apiKey)||!/^[A-Za-z0-9_-]{1,512}$/.test(accessToken)||!/^[A-Za-z0-9_-]{1,80}$/.test(expectedUserId))throw Error('Missing or invalid local Kite credentials.');
   let response:Response;
  try{
   response=await fetcher(origin+path,{method:'GET',headers:{'X-Kite-Version':'3',Authorization:'token '+apiKey+':'+accessToken},redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'});
  }catch{throw Error('Kite request failed; no snapshot generated.');}
  if(!response.ok)throw Error('Kite request failed (HTTP '+response.status+'); no snapshot generated.');
  let payload:Record<string,unknown>;
  try{payload=record(await response.json())}catch{throw Error('Kite response unreadable; no snapshot generated.');}
  if(payload.status!=='success')throw Error('Kite did not confirm success; no snapshot generated.');
  return payload.data;
}
export async function verifyKiteProfile(credentials:KiteSnapshotCredentials,fetcher:Fetcher=fetch){
 const profile=record(await readKiteData(credentials,'/user/profile',fetcher));
 if(profile.user_id!==credentials.expectedUserId||profile.broker!=='ZERODHA')throw Error('Kite account mismatch; no snapshot generated.');
}
export async function fetchKiteSnapshot(credentials:KiteSnapshotCredentials,fetcher:Fetcher=fetch,now:()=>number=Date.now):Promise<string>{
 await verifyKiteProfile(credentials,fetcher);
 return normalizeKiteHoldings(await readKiteData(credentials,'/portfolio/holdings',fetcher),now());
}
