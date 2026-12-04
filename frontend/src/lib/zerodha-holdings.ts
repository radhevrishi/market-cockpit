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

export async function readKiteData(credentials:KiteSnapshotCredentials,path:'/user/profile'|'/portfolio/holdings'|'/trades',fetcher:Fetcher=fetch):Promise<unknown>{
 const {apiKey,accessToken,expectedUserId}=credentials;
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
