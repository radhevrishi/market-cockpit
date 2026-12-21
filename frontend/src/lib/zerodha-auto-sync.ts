import {createHash} from 'node:crypto';
import {ownerCredentialFingerprint,safeEqual} from './site-auth';
import {readKiteData,verifyKiteProfile,classifyKiteHoldings,cncDayFlows,type KiteSnapshotCredentials} from './zerodha-holdings';
import {readPortfolioState,savePortfolioState} from './portfolio-durable';
import {planAutoSnapshot,nextKiteExpiry,nextBerlinSync} from './zerodha-auto-plan';
import {tradeIdentity,type Trade} from './tradebook/core';
import {saveTrades} from './tradebook/server';
import {dbQuery} from './db';
import {ensureSchema} from './db-migrate';
import {saveKiteSession,loadKiteSession,clearKiteSession} from './zerodha-session-store';
type Status={kept?:{symbol:string;reason:string}[];state:'active'|'login-required'|'paused'|'stopped';lastSync?:string;lastTradeSync?:string;nextSync?:string;message?:string;added?:number;changed?:number;removed?:number;pending?:number};
type Session={owner:string;credentials:KiteSnapshotCredentials;accountHash:string;alias:string;expires:number;revision:number;timer?:ReturnType<typeof setTimeout>;busy:boolean;enrolling:boolean;status:Status};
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
  const qty=t.quantity??t.filled;
  if(t.quantity!==undefined&&t.filled!==undefined&&t.quantity!==t.filled)throw Error('Inconsistent equity trade fill quantity.');
  if(date!==day||typeof t.fill_timestamp!=='string'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t.fill_timestamp)||!isId(t.trade_id)||!isId(t.order_id)||!/^[A-Z0-9][A-Z0-9&-]{0,29}$/.test(symbol)||(t.transaction_type!=='BUY'&&t.transaction_type!=='SELL')||!Number.isSafeInteger(qty)||Number(qty)<=0||typeof t.average_price!=='number'||!Number.isFinite(t.average_price)||t.average_price<=0)throw Error('Invalid equity trade.');
  const trade:Trade={key:'',isin:'SYM:'+symbol,symbol,date,exchange:t.exchange,segment:'EQ',side:t.transaction_type==='BUY'?'buy':'sell',qty:Number(qty),price:t.average_price,orderId:t.order_id,tradeId:t.trade_id,time:t.fill_timestamp};
  trade.key=tradeIdentity(trade);
  if(out.has(trade.key))throw Error('Duplicate execution in broker response.');
  out.set(trade.key,trade);
 }
 return [...out.values()];
}
async function archiveTrades(s:Session,raw:unknown){
 const trades=normalizeKiteDayTrades(raw);
 if(!trades.length)return;
 if(!(await ensureSchema()))throw Error('Tradebook storage unavailable.');
 // Before writing, verify that any prior Console-import execution with the
 // same identity has the same economics. Do not silently hide conflicting rows.
 const prior=await dbQuery<{key:string;symbol:string;side:string;qty:number;price:number}>('SELECT key,symbol,side,qty,price FROM tradebook_trade WHERE key = ANY($1::text[])',[trades.map(t=>t.key)]);
 const byKey=new Map(trades.map(t=>[t.key,t]));
 for(const old of prior){const next=byKey.get(old.key);if(!next||old.symbol!==next.symbol||old.side!==next.side||Number(old.qty)!==next.qty||Number(old.price)!==next.price)throw Error('Historical trade identity conflict.');}
 if(runtime.session!==s||Date.now()>=s.expires)return;
 const seen=new Set(prior.map(t=>t.key));
 const unseen=trades.filter(t=>!seen.has(t.key));
 if(!unseen.length)return;
 const fileHash=hash('kite-day-v1:'+s.accountHash+':'+JSON.stringify(unseen.map(t=>t.key).sort()));
 await saveTrades({hash:fileHash,name:'Zerodha automatic daily executions',from:unseen[0].date,to:unseen[0].date,rows:unseen.length},unseen);
}
function stop(s:Session,state:Status['state'],message:string,keepStored=false){
 if(s.timer)clearTimeout(s.timer);
 if(runtime.session!==s)return;
 runtime.status={...s.status,state,message,nextSync:undefined};
 delete runtime.session;
 // zzz1382 — the stored (encrypted) login goes with the session, except when a new login replaces it (that one saves its own)
 if(!keepStored)void clearKiteSession();
}
export function autoSyncStatus():Status{
 const s=runtime.session;
 if(s&&Date.now()>=s.expires&&!s.busy)stop(s,'login-required','Zerodha session expired. Log in again.');
 return runtime.session?{...runtime.session.status}:{...runtime.status};
}
/** zzz1384 — owner asks for a check now (read-only: profile, holdings, today's trades). */
export function checkAutoSyncNow():boolean{const s=runtime.session;if(!s||s.busy||Date.now()>=s.expires)return false;if(s.timer)clearTimeout(s.timer);void run(s);return true;}
export function stopAutoSync(){const s=runtime.session;if(s?.busy)throw Error('Sync is in progress. Try again after this check.');if(s)stop(s,'stopped','Automatic synchronization stopped.');}
function schedule(s:Session){
 if(runtime.session!==s)return;
 const now=Date.now(),next=nextBerlinSync(now);
 s.status.nextSync=next<s.expires?new Date(next).toISOString():undefined;
 const target=Math.min(next,s.expires);
 // A late timer must not trigger an off-schedule catch-up hours after suspension.
 s.timer=setTimeout(()=>{
  const at=Date.now();
  if(at>=s.expires){stop(s,'login-required','Zerodha session expired. Log in again.');return;}
  if(at<target||at-target>5*60_000){schedule(s);return;}
  void run(s);
 },Math.max(1,target-now));s.timer.unref?.();
}
async function run(s:Session){
 if(runtime.session!==s||s.busy)return;
 if(Date.now()>=s.expires){stop(s,'login-required','Zerodha session expired. Log in again.');return;}
 s.busy=true;
 try{
  const owner=await ownerCredentialFingerprint();
  if(!owner||!safeEqual(owner,s.owner)){stop(s,'login-required','Market Cockpit login changed.');return;}
  const base=await readPortfolioState(key());
  // zzz1384 — before the first successful check nothing is managed yet, so an edit to the book (e.g. deleting a
  // wrong row) just moves the starting point; after enrolment an outside edit still pauses for review.
  if(base.version!==s.revision){if(s.enrolling)s.revision=base.version;else throw Error('Portfolio revision changed.');}
  await verifyKiteProfile(s.credentials);
  if(runtime.session!==s||Date.now()>=s.expires)return;
  // Daily executions are archived to the tradebook; today's delivery (CNC) buys are also added to the snapshot (zzz1402).
  // Intraday (MIS) trades never touch holdings.
  let tradeSyncError=false,rawTrades:unknown=null;
  try{rawTrades=await readKiteData(s.credentials,'/trades');await archiveTrades(s,rawTrades);s.status.lastTradeSync=new Date().toISOString();}
  catch(e){if(/HTTP (401|403)\b/.test(e instanceof Error?e.message:''))throw e;tradeSyncError=true;}
  // zzz1402 — today's delivery buys count now (Kite moves them into holdings only tomorrow)
  const read=classifyKiteHoldings(await readKiteData(s.credentials,'/portfolio/holdings'),Date.now(),cncDayFlows(rawTrades));
  if(!read.csv)throw Error('No readable holdings in this check.');
  const csv=read.csv;
  if(runtime.session!==s||Date.now()>=s.expires)return;
  const p=planAutoSnapshot(base,csv,s.accountHash,s.alias,Date.now(),s.enrolling,new Set(read.kept.map(k=>k.symbol)));
  // Persist the confirmed check timestamp even when holdings are unchanged.
  // At two scheduled checks/day this is a small, bounded durable write.
  {
   const saved=await savePortfolioState(key(),base,p.holdings,p.scope.lastSync,p.cursor,undefined,p.scope);
   s.revision=saved.version;
   if(saved.autoScope?.revision!==saved.version||saved.autoScope.accountHash!==s.accountHash)throw Error('Automatic scope revision not confirmed.');
  }
  s.enrolling=false;
  s.status={state:'active',lastSync:p.scope.lastSync,lastTradeSync:s.status.lastTradeSync,added:p.added,changed:p.changed,removed:p.removed,pending:p.pending,kept:read.kept.slice(0,40)};
  const notes:string[]=[];
  if(read.kept.length)notes.push(read.kept.length+' holding'+(read.kept.length===1?'':'s')+' left exactly as in your book (see list).');
  if(tradeSyncError)notes.push('Daily trade archive not confirmed; it will retry at the next scheduled check.');
  if(notes.length)s.status.message='Holdings synced. '+notes.join(' ');
 }catch(e){
  const msg=e instanceof Error?e.message:'';
  // Distinguish auth expiration from settlement or concurrent edits. No raw
  // provider error bodies or credentials in logs or in owner-facing status.
  if(/HTTP (401|403)\b/.test(msg)){stop(s,'login-required','Zerodha login expired. Connect again.');return;}
  if(/revision|edited outside|Different broker|account mismatch|Large holdings disappearance/i.test(msg)){stop(s,'paused','Portfolio or account changed unexpectedly. Automatic sync paused; review the portfolio.');return;}
  // zzz1384 — say WHY (our own fixed messages only; never a provider body or token).
  const why=/^(Empty or oversized broker holdings|No readable holdings|Kite request failed|Kite response unreadable|Kite did not confirm|Automatic snapshot|Invalid holdings snapshot|Automatic scope)/.test(msg)?msg:'unexpected error';
  console.warn('[zerodha] holdings check failed:',why);
  s.status={...s.status,state:'active',message:'Latest holdings check failed ('+why+'). Your portfolio was not changed; the next scheduled check will retry.'};
 }finally{s.busy=false;schedule(s);}
}
export async function beginAutoSync(owner:string,credentials:KiteSnapshotCredentials,alias:string,expectedRevision:number){
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(alias))throw Error('Invalid account alias.');
 const accountHash=hash('zerodha-account:v1:'+credentials.expectedUserId);
 const old=runtime.session;
 if(old?.busy)throw Error('Previous synchronization still running.');
 if(old)stop(old,'stopped','Previous session replaced.',true);
 const base=await readPortfolioState(key());
 if(base.version!==expectedRevision)throw Error('Portfolio changed during login; review before reconnecting.');
 // A legacy manual snapshot may have another alias. Never silently rebind it.
 if(base.snapshotCursor&&base.snapshotCursor.account!==alias)throw Error('Use the previously confirmed account alias.');
 if(base.autoScope&&(base.autoScope.accountHash!==accountHash||base.autoScope.alias!==alias))throw Error('Existing automatic scope belongs to another account.');
 const s:Session={owner,credentials,accountHash,alias,revision:base.version,expires:nextKiteExpiry(Date.now()),busy:false,enrolling:!base.autoScope||base.autoScope.revision!==base.version,status:{state:'active',lastSync:base.autoScope?.lastSync}};
 runtime.session=s;
 await saveKiteSession({owner,alias,accountHash,expires:s.expires,revision:s.revision,credentials:{apiKey:credentials.apiKey,accessToken:credentials.accessToken,expectedUserId:credentials.expectedUserId}});
 // First enrollment (or explicit re-enrollment after edits) establishes a baseline
 // immediately. Ordinary daily logins only arm the two scheduled checks.
 if(s.enrolling)await run(s);else schedule(s);
 return autoSyncStatus();
}

/** zzz1382 — after a restart: pick the stored login up again (still valid until Zerodha's 06:00 IST expiry) and re-arm the checks. */
export async function resumeAutoSync():Promise<boolean>{
 if(runtime.session)return false;
 const st=await loadKiteSession();
 if(!st||runtime.session)return false;
 // zzz1384 — a login that never completed a first check is still enrolling after a restart
 let enrolling=false;try{const b=await readPortfolioState(key());enrolling=!b.autoScope||b.autoScope.accountHash!==st.accountHash;}catch{}
 if(runtime.session)return false;
 const s:Session={owner:st.owner,credentials:st.credentials,accountHash:st.accountHash,alias:st.alias,revision:st.revision,expires:st.expires,busy:false,enrolling,status:{state:'active',message:'Login kept across a restart.'}};
 runtime.session=s;
 schedule(s);
 console.log('[zerodha] automatic sync resumed after restart');
 return true;
}
