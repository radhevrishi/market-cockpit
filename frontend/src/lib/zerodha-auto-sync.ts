import {createHash} from 'node:crypto';
import {expectedToken,safeEqual} from './site-auth';
import {fetchKiteSnapshot,type KiteSnapshotCredentials} from './zerodha-holdings';
import {readPortfolioState,savePortfolioState} from './portfolio-durable';
import {planAutoSnapshot,nextKiteExpiry,SYNC_INTERVAL_MS} from './zerodha-auto-plan';
import {tradeIdentity,type Trade} from './tradebook/core';
import {saveTrades} from './tradebook/server';
import {dbQuery} from './db';
import {ensureSchema} from './db-migrate';
type Status={state:'active'|'login-required'|'paused'|'stopped';lastSync?:string;lastTradeSync?:string;message?:string;added?:number;changed?:number;removed?:number;pending?:number};
type Session={owner:string;credentials:KiteSnapshotCredentials;accountHash:string;alias:string;expires:number;revision:number;timer?:ReturnType<typeof setTimeout>;busy:boolean;status:Status};
type Runtime={session?:Session;status:Status};
const g=globalThis as typeof globalThis & {__mcKiteAutoV1?:Runtime};
const runtime=g.__mcKiteAutoV1??=( {status:{state:'login-required'}} );
const key=()=> 'portfolio:'+(process.env.NEXT_PUBLIC_CHAT_ID??'5057319640');
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const isId=(x:unknown):x is string=>typeof x==='string'&&/^[0-9A-Za-z_-]{1,40}$/.test(x);
export function normalizeKiteDayTrades(data:unknown,now=Date.now()):Trade[]{
 if(!Array.isArray(data)||data.length>20000)throw Error('Unexpected trade response.');
 const day=new Date(now+330*60_000).toISOString().slice(0,10);
 const out=new Map<string,Trade>();
 for(const raw of data){
  if(!raw||typeof raw!=='object')throw Error('Invalid trade.');
  const t=raw as Record<string,unknown>;
  if(t.exchange!=='NSE'&&t.exchange!=='BSE'){if(typeof t.exchange!=='string')throw Error('Invalid trade exchange.');continue;}
  if(t.product!=='CNC'&&t.product!=='MIS')throw Error('Unsupported equity trade product.');
  const symbol=typeof t.tradingsymbol==='string'?t.tradingsymbol:'';
  const date=typeof t.fill_timestamp==='string'?t.fill_timestamp.slice(0,10):'';
  if(date!==day||typeof t.fill_timestamp!=='string'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t.fill_timestamp)||!isId(t.trade_id)||!isId(t.order_id)||!/^[A-Z0-9][A-Z0-9&-]{0,29}$/.test(symbol)||(t.transaction_type!=='BUY'&&t.transaction_type!=='SELL')||!Number.isSafeInteger(t.quantity)||Number(t.quantity)<=0||typeof t.average_price!=='number'||!Number.isFinite(t.average_price)||t.average_price<=0)throw Error('Invalid equity trade.');
  const trade:Trade={key:'',isin:'SYM:'+symbol,symbol,date,exchange:t.exchange,segment:'EQ',side:t.transaction_type==='BUY'?'buy':'sell',qty:Number(t.quantity),price:t.average_price,orderId:t.order_id,tradeId:t.trade_id,time:t.fill_timestamp};
  trade.key=tradeIdentity(trade);
  if(out.has(trade.key))throw Error('Duplicate execution in broker response.');
  out.set(trade.key,trade);
 }
 return [...out.values()];
}
async function archiveTrades(s:Session){
 const c=s.credentials;
 const r=await fetch('https://api.kite.trade/trades',{method:'GET',headers:{'X-Kite-Version':'3',Authorization:'token '+c.apiKey+':'+c.accessToken},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('Daily trade request failed.');
 const j=await r.json();if(j?.status!=='success')throw Error('Daily trade request not confirmed.');
 const trades=normalizeKiteDayTrades(j.data);
 if(!trades.length)return;
 if(!(await ensureSchema()))throw Error('Tradebook storage unavailable.');
 // Before writing, verify that any prior Console-import execution with the
 // same identity has the same economics. Do not silently hide conflicting rows.
 const prior=await dbQuery<{key:string;symbol:string;side:string;qty:number;price:number}>('SELECT key,symbol,side,qty,price FROM tradebook_trade WHERE key = ANY($1::text[])',[trades.map(t=>t.key)]);
 const byKey=new Map(trades.map(t=>[t.key,t]));
 for(const old of prior){const next=byKey.get(old.key);if(!next||old.symbol!==next.symbol||old.side!==next.side||Number(old.qty)!==next.qty||Number(old.price)!==next.price)throw Error('Historical trade identity conflict.');}
 if(runtime.session!==s||Date.now()>=s.expires)return;
 const fileHash=hash('kite-day-v1:'+s.accountHash+':'+JSON.stringify(trades.map(t=>t.key).sort()));
 await saveTrades({hash:fileHash,name:'Zerodha automatic daily executions',from:trades[0].date,to:trades[0].date,rows:trades.length},trades,true);
}
function stop(s:Session,state:Status['state'],message:string){
 if(s.timer)clearTimeout(s.timer);
 if(runtime.session!==s)return;
 runtime.status={...s.status,state,message};
 delete runtime.session;
}
export function autoSyncStatus():Status{
 const s=runtime.session;
 if(s&&Date.now()>=s.expires&&!s.busy)stop(s,'login-required','Zerodha session expired. Log in again.');
 return runtime.session?{...runtime.session.status}:{...runtime.status};
}
export function stopAutoSync(){const s=runtime.session;if(s?.busy)throw Error('Sync is in progress. Try again after this check.');if(s)stop(s,'stopped','Automatic synchronization stopped.');}
function schedule(s:Session){
 if(runtime.session!==s)return;
 s.timer=setTimeout(()=>{void run(s)},Math.max(1,Math.min(SYNC_INTERVAL_MS,s.expires-Date.now())));s.timer.unref?.();
}
async function run(s:Session,initialCsv?:string){
 if(runtime.session!==s||s.busy)return;
 if(Date.now()>=s.expires){stop(s,'login-required','Zerodha session expired. Log in again.');return;}
 s.busy=true;
 try{
  const owner=await expectedToken();
  if(!owner||!safeEqual(owner,s.owner)){stop(s,'login-required','Market Cockpit login changed.');return;}
  const base=await readPortfolioState(key());
  if(base.version!==s.revision)throw Error('Portfolio revision changed.');
  const csv=initialCsv??await fetchKiteSnapshot(s.credentials);
  if(runtime.session!==s||Date.now()>=s.expires)return;
  const p=planAutoSnapshot(base,csv,s.accountHash,s.alias);
  const old=base.autoScope;
  const changed=!old||p.added||p.changed||p.removed||JSON.stringify(old.managed)!==JSON.stringify(p.scope.managed)||JSON.stringify(old.missing)!==JSON.stringify(p.scope.missing);
  if(changed){
   const saved=await savePortfolioState(key(),base,p.holdings,p.scope.lastSync,p.cursor,undefined,p.scope);
   s.revision=saved.version;
  }
  s.status={state:'active',lastSync:p.scope.lastSync,lastTradeSync:s.status.lastTradeSync,added:p.added,changed:p.changed,removed:p.removed,pending:p.pending};
  try{await archiveTrades(s);s.status.lastTradeSync=new Date().toISOString();}
  catch{s.status.message='Holdings synced; daily trade archive not confirmed. It will retry during this session.';}
 }catch(e){
  const msg=e instanceof Error?e.message:'';
  // Distinguish auth expiration from settlement or concurrent edits. No raw
  // provider error bodies or credentials in logs or in owner-facing status.
  if(/HTTP (401|403)\b/.test(msg)){stop(s,'login-required','Zerodha login expired. Connect again.');return;}
  if(/revision|edited outside|Different broker|Large holdings disappearance/i.test(msg)){stop(s,'paused','Portfolio or account changed unexpectedly. Automatic sync paused; review the portfolio.');return;}
  s.status={...s.status,state:'active',message:'Latest holdings check failed or contains unsettled/unsupported positions. Last confirmed portfolio retained; retry scheduled.'};
 }finally{s.busy=false;schedule(s);}
}
export async function beginAutoSync(owner:string,credentials:KiteSnapshotCredentials,alias:string,initialCsv:string){
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(alias))throw Error('Invalid account alias.');
 const accountHash=hash('zerodha-account:v1:'+credentials.expectedUserId);
 const old=runtime.session;
 if(old?.busy)throw Error('Previous synchronization still running.');
 if(old)stop(old,'stopped','Previous session replaced.');
 const base=await readPortfolioState(key());
 // A legacy manual snapshot may have another alias. Never silently rebind it.
 if(base.snapshotCursor&&base.snapshotCursor.account!==alias)throw Error('Use the previously confirmed account alias.');
 if(base.autoScope&&(base.autoScope.accountHash!==accountHash||base.autoScope.alias!==alias||base.autoScope.revision!==base.version))throw Error('Existing automatic scope requires review.');
 const s:Session={owner,credentials,accountHash,alias,revision:base.version,expires:nextKiteExpiry(Date.now()),busy:false,status:{state:'active'}};
 runtime.session=s;
 await run(s,initialCsv);
 return autoSyncStatus();
}
