import {createHash,randomBytes} from 'node:crypto';
import {fetchKiteSnapshot,type KiteSnapshotCredentials} from './zerodha-holdings';

export const KITE_ORIGIN='https://market-cockpit-production.up.railway.app';
export const KITE_CALLBACK=KITE_ORIGIN+'/api/portfolio/zerodha';
export const KITE_FLOW_COOKIE='__Secure-mc_kite_flow';
export const KITE_FLOW_TTL=10*60*1000;
type Credentials={apiKey:string;apiSecret:string;expectedUserId:string;auto?:{alias:string;revision:number}};
type Entry={owner:string;expires:number;credentials?:Credentials;csv?:string;error?:string;autoResult?:string};
const token=(v:unknown,n=256):v is string=>typeof v==='string'&&v.length>=1&&v.length<=n&&/^[A-Za-z0-9_-]+$/.test(v);
export function kiteCredentials(v:unknown):Credentials{
 if(!v||typeof v!=='object')throw Error('Enter the API key, API secret and Zerodha user ID.');
 const x=v as Record<string,unknown>;
 if(!token(x.apiKey)||!token(x.apiSecret)||!token(x.expectedUserId,80))throw Error('Enter valid API credentials and Zerodha user ID.');
 return {apiKey:x.apiKey,apiSecret:x.apiSecret,expectedUserId:x.expectedUserId};
}
export function kiteLoginUrl(apiKey:string,state:string):string{
 const url=new URL('https://kite.zerodha.com/connect/login');
 url.searchParams.set('v','3');url.searchParams.set('api_key',apiKey);
 url.searchParams.set('redirect_params',new URLSearchParams({mc_state:state}).toString());
 return url.toString();
}
export function kiteSameOrigin(origin:string|null):boolean{return origin===KITE_ORIGIN;}
export function kiteCallbackValid(state:string|null,cookie:string|undefined,status:string|null,requestToken:string|null):boolean{
 return !!cookie&&/^[a-f0-9]{64}$/.test(cookie)&&state===cookie&&status==='success'&&token(requestToken,512);
}
export function createKiteFlowStore(now=Date.now){
 const entries=new Map<string,Entry>();
 function prune(){for(const [id,e] of entries)if(e.expires<=now())entries.delete(id)}
 function put(id:string,e:Entry){
  prune();if(entries.size>=8&&!entries.has(id))throw Error('Too many login attempts. Try again after the pending session expires.');
  entries.set(id,e);
  const timer=setTimeout(()=>{if(entries.get(id)===e)entries.delete(id)},Math.max(1,e.expires-now()));timer.unref?.();
 }
 function take(id:string,owner:string,kind:'credentials'|'result'){
  prune();const e=entries.get(id);
  if(!e||e.owner!==owner||(kind==='credentials'?!e.credentials:!e.csv&&!e.error&&!e.autoResult))return null;
  entries.delete(id);return e;
 }
 return {
  start(owner:string,credentials:Credentials,previous?:string){prune();if(previous&&entries.get(previous)?.owner===owner)entries.delete(previous);
   const id=randomBytes(32).toString('hex');put(id,{owner,expires:now()+KITE_FLOW_TTL,credentials});return id;},
  takeCredentials(id:string,owner:string){return take(id,owner,'credentials')?.credentials??null},
  complete(id:string,owner:string,result:{csv:string}|{error:string}|{autoResult:string}){put(id,{owner,expires:now()+KITE_FLOW_TTL,...result})},
  takeResult(id:string,owner:string){const e=take(id,owner,'result');return e?(e.csv?{csv:e.csv}:e.autoResult?{autoResult:e.autoResult}:{error:e.error||'Connection failed.'}):null},
 };
}
export const kiteFlows=createKiteFlowStore();
export async function exchangeKiteSession(credentials:Credentials,requestToken:string,fetcher:typeof fetch=fetch):Promise<KiteSnapshotCredentials>{
 if(!token(requestToken,512))throw Error('Invalid or expired Zerodha login. Connect again.');
 const {apiKey,apiSecret,expectedUserId}=credentials;
 const checksum=createHash('sha256').update(apiKey+requestToken+apiSecret).digest('hex');
 let response:Response;
 try{
  response=await fetcher('https://api.kite.trade/session/token',{method:'POST',headers:{'X-Kite-Version':'3','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({api_key:apiKey,request_token:requestToken,checksum}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 }catch{throw Error('Zerodha login exchange failed. Connect again.');}
 if(!response.ok)throw Error('Zerodha login exchange refused (HTTP '+response.status+'). Check your API credentials and connect again.');
 const j=await response.json().catch(()=>null);
 if(j?.status!=='success'||j.data?.user_id!==expectedUserId||j.data?.broker!=='ZERODHA'||j.data?.api_key!==apiKey||!token(j.data?.access_token,512))throw Error('Zerodha session or account could not be verified.');
 return {apiKey,accessToken:j.data.access_token,expectedUserId};
}
export async function exchangeAndReadKite(credentials:Credentials,requestToken:string,fetcher:typeof fetch=fetch):Promise<string>{
 return fetchKiteSnapshot(await exchangeKiteSession(credentials,requestToken,fetcher),fetcher);
}
