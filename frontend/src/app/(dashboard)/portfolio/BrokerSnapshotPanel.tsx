'use client';
import {useEffect,useRef,useState} from 'react';
import {snapshotUploadError,parseIndiaSnapshot,type BrokerConfirmation,type previewBrokerSnapshot,type SnapshotHolding} from '@/lib/broker-snapshot';
type Preview=ReturnType<typeof previewBrokerSnapshot>;
type SyncStatus={kept?:{symbol:string;reason:string}[];state:string;lastSync?:string;lastTradeSync?:string;nextSync?:string;message?:string;added?:number;changed?:number;removed?:number;pending?:number};
type Props={baseVersion:number|null;initialZerodha?:'ready'|'failed'|null;holdings:SnapshotHolding[];onClose:()=>void;onPreview:(csv:string,account:string)=>Promise<Preview>;onApply:(csv:string,account:string,confirmation:BrokerConfirmation)=>Promise<boolean>};
export default function BrokerSnapshotPanel({baseVersion,initialZerodha,holdings,onClose,onPreview,onApply}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 const [csv,setCsv]=useState(''),[account,setAccount]=useState(''),[scope,setScope]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [fileName,setFileName]=useState('');
 const [manualOpen,setManualOpen]=useState(false);
 const [auto,setAuto]=useState(true),[autoConsent,setAutoConsent]=useState(false),[configured,setConfigured]=useState(false),[useConfigured,setUseConfigured]=useState(true),[status,setStatus]=useState<SyncStatus|null>(null),[lastSaved,setLastSaved]=useState<string|null>(null);
 const locked=useRef(false);
 const fileSeq=useRef(0);
 const retrieved=useRef(false);
 const enrollmentLoaded=useRef(false);
 useEffect(()=>{dialog.current?.showModal()},[]);
 useEffect(()=>{
  let cancelled=false;
  const refresh=async()=>{
   try{
    const r=await fetch('/api/portfolio/zerodha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'status'}),cache:'no-store',signal:AbortSignal.timeout(8000)});
    const d=await r.json().catch(()=>null);
    if(cancelled||!r.ok||d?.ok!==true)return;
    setStatus(d.status);setConfigured(d.configured===true);
    // zzz1384 — a stale "login cancelled" note is wrong once the session is active
    if(d.status?.state==='active')setError(e=>/^Zerodha login was cancelled/.test(e)?'':e);setLastSaved(d.lastSaved??null);
    if(typeof d.alias==='string')setAccount(v=>v||d.alias);
    if(!enrollmentLoaded.current){enrollmentLoaded.current=true;if(d.enrolled===true&&typeof d.alias==='string')setAutoConsent(true);}
   }catch{/* never infer successful sync from an unavailable status */}
  };
  void refresh();const timer=setInterval(()=>void refresh(),30_000);
  return()=>{cancelled=true;clearInterval(timer)};
 },[]);
 const checkNow=async()=>{
  if(locked.current)return;locked.current=true;setBusy(true);setError('');
  try{
   const r=await fetch('/api/portfolio/zerodha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'check'}),cache:'no-store',signal:AbortSignal.timeout(8000)});
   const d=await r.json().catch(()=>null);
   if(!r.ok||d?.ok!==true)throw Error('A check is already running or the Zerodha session has expired.');
   setStatus(d.status);
   // the check runs on the server; read the result a little later
   setTimeout(async()=>{try{const x=await fetch('/api/portfolio/zerodha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'status'}),cache:'no-store'}).then(r=>r.json());if(x?.ok)setStatus(x.status)}catch{}},12_000);
  }catch(e){setError(e instanceof Error?e.message:'Check failed.')}
  finally{locked.current=false;setBusy(false)}
 };
 const stop=async()=>{
  if(locked.current)return;locked.current=true;setBusy(true);
  try{
   const r=await fetch('/api/portfolio/zerodha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop'}),cache:'no-store',signal:AbortSignal.timeout(8000)});
   const d=await r.json().catch(()=>null);
   if(!r.ok||d?.ok!==true)throw Error('Sync could not be stopped. Try again.');
   setStatus(d.status);
  }catch(e){setError(e instanceof Error?e.message:'Stop failed.')}
  finally{locked.current=false;setBusy(false)}
 };
 useEffect(()=>{
  if(!initialZerodha||retrieved.current)return;
  retrieved.current=true;
  if(initialZerodha==='failed'){setError('Zerodha login was cancelled, expired or interrupted. Connect again.');return}
  locked.current=true;setBusy(true);
  void (async()=>{
   try{
    const r=await fetch('/api/portfolio/zerodha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'result'}),cache:'no-store',signal:AbortSignal.timeout(15000)});
    const d=await r.json().catch(()=>null);
    if(!r.ok||d?.ok!==true)throw Error(typeof d?.error==='string'?d.error:'Could not retrieve Zerodha snapshot.');
    if(typeof d.autoResult==='string'){setStatus(d.status);return;}
    if(typeof d.csv!=='string')throw Error('Could not retrieve Zerodha snapshot.');
    setCsv(d.csv);setFileName('Fetched directly from Zerodha');setManualOpen(true);
   }catch(e){setError(e instanceof Error?e.message:'Could not retrieve Zerodha holdings.')}
   finally{locked.current=false;setBusy(false)}
  })();
 },[initialZerodha]);
 const connect=async(e:React.FormEvent<HTMLFormElement>)=>{
  e.preventDefault();if(locked.current)return;
  const form=e.currentTarget,fields=new FormData(form);
  const apiKey=String(fields.get('apiKey')||'').trim(),apiSecret=String(fields.get('apiSecret')||'').trim(),expectedUserId=String(fields.get('expectedUserId')||'').trim();
  if(auto&&(!autoConsent||!account.trim()||baseVersion===null)){setError('Confirm the account scope and load a reviewed portfolio before automatic sync.');return;}
  form.reset();locked.current=true;setBusy(true);setError('');setPreview(null);
  try{
   const r=await fetch('/api/portfolio/zerodha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'start',apiKey,apiSecret,expectedUserId,configured:configured&&useConfigured,auto,singleAccount:autoConsent,alias:account.trim(),baseVersion}),cache:'no-store',signal:AbortSignal.timeout(15000)});
   const d=await r.json().catch(()=>null);
   if(!r.ok||d?.ok!==true||typeof d.loginUrl!=='string')throw Error(typeof d?.error==='string'?d.error:'Could not start Zerodha login.');
   const url=new URL(d.loginUrl);
   if(url.origin!=='https://kite.zerodha.com'||url.pathname!=='/connect/login')throw Error('Unexpected login address.');
   window.location.assign(url.href);
  }catch(e){setError(e instanceof Error?e.message:'Connection failed.');locked.current=false;setBusy(false)}
 };
 const reset=()=>{setPreview(null);setError('')};
 const readFile=async(file:File|undefined)=>{
  const sequence=++fileSeq.current;
  reset();setCsv('');setFileName('');
  if(!file)return;
  const invalid=snapshotUploadError(file.name,file.size);
  if(invalid){setError(invalid);return}
  try{
   const text=await file.text();
   if(sequence!==fileSeq.current)return;
   const parsed=parseIndiaSnapshot(text);
   if(!parsed.ok){setError(parsed.error);return}
   setCsv(text);setFileName(file.name);
  }catch{if(sequence===fileSeq.current)setError('File could not be read.')}
 };
 const review=async()=>{
  if(locked.current)return;locked.current=true;setBusy(true);reset();
  try{setPreview(await onPreview(csv,account.trim()))}catch(e){setError(e instanceof Error?e.message:'Preview failed')}
  finally{locked.current=false;setBusy(false)}
 };
 const apply=async()=>{
  if(!preview||locked.current)return;locked.current=true;setBusy(true);setError('');
  try{
   const accepted=await onApply(csv,account.trim(),{revision:preview.revision,cursor:preview.cursor});
   if(accepted!==true)throw Error('Import was not confirmed. Preview the snapshot again before retrying.');
   onClose();
  }
  catch(e){setError(e instanceof Error?e.message:'Import not confirmed');setPreview(null)}
  finally{locked.current=false;setBusy(false)}
 };
 const old=new Map(holdings.map(h=>[h.symbol.toUpperCase(),h]));
 const changed=new Set([...(preview?.added??[]),...(preview?.changed??[])]);
 return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!locked.current)onClose()}} style={{width:'min(760px,92vw)',maxHeight:'85vh',overflow:'auto',background:'var(--mc-bg-1)',color:'var(--mc-text-0)',border:'1px solid var(--mc-border-2)',borderRadius:12,padding:24}}>
  <h2 style={{marginTop:0}}>Zerodha portfolio synchronization</h2>
  <p><strong>No file attachment is required for automatic synchronization.</strong> Log in below to fetch holdings directly from Zerodha.</p>
  <section aria-label="Connect Zerodha" style={{border:'1px solid var(--mc-border-2)',borderRadius:8,padding:12,marginBottom:16}}>
   <h3 style={{marginTop:0}}>Connect Zerodha directly</h3>
   <p>One-time setup: in the Kite developer console set Redirect URL to the exact address below. Leave Postback URL blank.</p>
   <code style={{overflowWrap:'anywhere'}}>https://market-cockpit-production.up.railway.app/api/portfolio/zerodha</code>
   <p>Daily Zerodha login is required. Automatic mode keeps only the day's access token in server memory, expires it before 06:00 IST, and synchronizes at 08:00 and 12:00 German time while valid, including daylight saving time. First enrollment checks holdings immediately; normal daily login only enables the two scheduled checks. Login before 08:00 to receive both checks. A missed slot is not replayed. Server restart or broker logout requires a fresh login. Trading password and OTP are entered only on Zerodha.</p>
   <form method="post" action="/api/portfolio/zerodha" onSubmit={e=>void connect(e)} autoComplete="off">
    <fieldset disabled={busy} style={{display:'grid',gap:8,border:0,padding:0}}>
     {status&&<section aria-live="polite">
      <strong>Automatic sync: {status.state==='active'?'Active — valid daily session':status.state==='paused'?'Paused — review required':status.state==='stopped'?'Stopped':'Daily login required'}</strong>
      <p>Last confirmed holdings check: {status.lastSync??lastSaved??'None yet'} · Last trade capture: {status.lastTradeSync??'Not confirmed'}</p>
      {status.nextSync&&<p>Next scheduled check: {new Date(status.nextSync).toLocaleString('en-GB',{timeZone:'Europe/Berlin'})} (German time)</p>}
      {status.lastSync&&<p>{status.added??0} added · {status.changed??0} changed · {status.removed??0} removed · {status.pending??0} awaiting a second absence check</p>}
      {status.message&&<p role="status">{status.message}</p>}
      {status.kept&&status.kept.length>0&&<details><summary>Left exactly as in your book ({status.kept.length})</summary><ul style={{margin:'4px 0',paddingLeft:18}}>{status.kept.map(k=><li key={k.symbol}>{k.symbol} — {k.reason}</li>)}</ul></details>}
      {status.state==='active'&&<span style={{display:'flex',gap:8}}><button type="button" onClick={()=>void checkNow()}>Check holdings now</button><button type="button" onClick={()=>void stop()}>Stop automatic sync</button></span>}
     </section>}
     {configured&&<label><input type="checkbox" checked={useConfigured} onChange={e=>setUseConfigured(e.target.checked)}/> Use securely configured server credentials</label>}
     {(!configured||!useConfigured)&&<>
      <label>API key <input name="apiKey" type="password" autoComplete="off" maxLength={256} required/></label>
      <label>API secret <input name="apiSecret" type="password" autoComplete="off" maxLength={256} required/></label>
      <label>Zerodha trading user ID <input name="expectedUserId" autoComplete="off" maxLength={80} required/></label>
     </>}
     <label><input type="checkbox" checked={auto} onChange={e=>{setAuto(e.target.checked);setAutoConsent(false)}}/> Enable automatic holdings and daily trade synchronization</label>
     {auto&&<>
      <label>Existing account alias <input value={account} onChange={e=>{setAccount(e.target.value);setAutoConsent(false)}} maxLength={80} placeholder="e.g. Zerodha-India" required/></label>
      <label><input type="checkbox" checked={autoConsent} onChange={e=>setAutoConsent(e.target.checked)} required/> I confirm all matched holdings and the existing tradebook belong to this single Zerodha account. Automatically update holdings and archive daily executions; remove only previously verified holdings after two complete snapshots confirm absence. Unknown positions remain untouched.</label>
      {baseVersion===null&&<small>Load and review your server portfolio before enabling automatic mode.</small>}
     </>}
     <button type="submit" disabled={auto&&(!autoConsent||!account.trim()||baseVersion===null)}>{auto?'Log in & enable automatic sync':'Connect Zerodha — manual preview'}</button>
    </fieldset>
   </form>
   <small>Automatic mode covers settled NSE holdings and daily NSE/BSE equity executions. No orders are placed. Empty, inconsistent or unsupported holdings never erase the portfolio. Trades executed after the noon check are not guaranteed to be captured; historical or missed executions can be imported in Tradebook.</small>
  </section>
  <section style={{border:'1px solid var(--mc-border-2)',borderRadius:8,padding:12,marginBottom:12}}>
   <h3 style={{marginTop:0}}>Historical tradebook (Excel or CSV)</h3>
   <p>Have a Zerodha tradebook Excel file? Upload it in the separate Tradebook tab, not in the holdings importer. A tradebook is historical transactions, not current holdings.</p>
   <a href="/portfolio?tab=tradebook" style={{display:'inline-block',padding:'8px 0'}}>Open Tradebook — upload Excel / CSV</a>
  </section>
  <button type="button" disabled={busy} aria-expanded={manualOpen} onClick={()=>setManualOpen(v=>!v)}>{manualOpen?'Hide manual holdings preview':'Optional: manual holdings CSV / preview'}</button>
  {manualOpen&&<section aria-label="Manual holdings preview">
  <h3>Manual holdings preview only</h3>
  <p>Not required for automatic sync. Quantities and average prices are replaced, not added; absent positions are retained. Use your existing account alias.</p>
  <fieldset disabled={busy} style={{display:'grid',gap:12,border:0,padding:0}}>
   <label>Account alias <input value={account} onChange={e=>{setAccount(e.target.value);setAutoConsent(false);reset()}} maxLength={80} placeholder="e.g. main-broker" autoComplete="off"/></label>
   <label>Normalized holdings CSV (not a tradebook) <input type="file" accept=".csv,text/csv" onChange={e=>{const file=e.target.files?.[0];e.target.value='';void readFile(file)}}/></label>
   {fileName&&<small>{fileName}</small>}
   <small>Manual holdings CSV only: maximum 200 KB and 500 positions. Required header: symbol,exchange,quantity,average_price,as_of (recent UTC timestamp, same for all rows). For historical trades use the Tradebook link above.</small>
   <label><input type="checkbox" checked={scope} onChange={e=>{setScope(e.target.checked);reset()}}/> I confirm all existing positions being matched belong to this single brokerage account. Do not combine accounts.</label>
   <button type="button" disabled={!csv||!scope||!account.trim()} onClick={()=>void review()}>Preview without saving</button>
   {preview&&<section aria-label="Snapshot preview">
    <strong>{preview.duplicate?'Already imported — confirmation is a no-op':preview.added.length+' new · '+preview.changed.length+' changed · '+preview.unchanged.length+' unchanged · '+preview.absent.length+' retained'}</strong>
    <p>Statement as of {preview.cursor.asOf}. Server revision {preview.revision}.</p>
    {!preview.duplicate&&<div style={{maxHeight:280,overflow:'auto'}}><table style={{width:'100%',fontSize:13}}><thead><tr><th>Symbol</th><th>Old qty</th><th>New qty</th><th>Old avg ₹</th><th>New avg ₹</th></tr></thead><tbody>{preview.holdings.filter(h=>changed.has(h.symbol.toUpperCase())).map(h=><tr key={h.symbol}><td>{h.symbol}</td><td>{old.get(h.symbol.toUpperCase())?.quantity??'—'}</td><td>{h.quantity}</td><td>{old.get(h.symbol.toUpperCase())?.entryPrice??'—'}</td><td>{h.entryPrice}</td></tr>)}</tbody></table></div>}
    {preview.absent.length>0&&<p>Not in statement (retained): {preview.absent.join(', ')}</p>}
    <button type="button" onClick={()=>void apply()}>{preview.duplicate?'Acknowledge duplicate':'Confirm and save snapshot'}</button>
   </section>}
  </fieldset>
  </section>}
  {error&&<p role="alert" style={{color:'var(--mc-bearish)'}}>{error}</p>}
  {busy&&<p role="status">Checking snapshot…</p>}
  <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
 </dialog>;
}
