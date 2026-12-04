'use client';
import {useEffect,useRef,useState} from 'react';
import {SNAPSHOT_MAX_BYTES,type BrokerConfirmation,type previewBrokerSnapshot,type SnapshotHolding} from '@/lib/broker-snapshot';
type Preview=ReturnType<typeof previewBrokerSnapshot>;
type Props={initialZerodha?:'ready'|'failed'|null;holdings:SnapshotHolding[];onClose:()=>void;onPreview:(csv:string,account:string)=>Promise<Preview>;onApply:(csv:string,account:string,confirmation:BrokerConfirmation)=>Promise<boolean>};
export default function BrokerSnapshotPanel({initialZerodha,holdings,onClose,onPreview,onApply}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 const [csv,setCsv]=useState(''),[account,setAccount]=useState(''),[scope,setScope]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [fileName,setFileName]=useState('');
 const locked=useRef(false);
 const fileSeq=useRef(0);
 const retrieved=useRef(false);
 useEffect(()=>{dialog.current?.showModal()},[]);
 useEffect(()=>{
  if(!initialZerodha||retrieved.current)return;
  retrieved.current=true;
  if(initialZerodha==='failed'){setError('Zerodha login was cancelled, expired or interrupted. Connect again.');return}
  locked.current=true;setBusy(true);
  void (async()=>{
   try{
    const r=await fetch('/api/portfolio/zerodha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'result'}),cache:'no-store',signal:AbortSignal.timeout(15000)});
    const d=await r.json().catch(()=>null);
    if(!r.ok||d?.ok!==true||typeof d.csv!=='string')throw Error(typeof d?.error==='string'?d.error:'Could not retrieve Zerodha snapshot.');
    setCsv(d.csv);setFileName('Fetched directly from Zerodha');
   }catch(e){setError(e instanceof Error?e.message:'Could not retrieve Zerodha holdings.')}
   finally{locked.current=false;setBusy(false)}
  })();
 },[initialZerodha]);
 const connect=async(e:React.FormEvent<HTMLFormElement>)=>{
  e.preventDefault();if(locked.current)return;
  const form=e.currentTarget,fields=new FormData(form);
  const apiKey=String(fields.get('apiKey')||'').trim(),apiSecret=String(fields.get('apiSecret')||'').trim(),expectedUserId=String(fields.get('expectedUserId')||'').trim();
  form.reset();locked.current=true;setBusy(true);setError('');setPreview(null);
  try{
   const r=await fetch('/api/portfolio/zerodha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'start',apiKey,apiSecret,expectedUserId}),cache:'no-store',signal:AbortSignal.timeout(15000)});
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
  if(file.size>SNAPSHOT_MAX_BYTES){setError('Snapshot exceeds size limit.');return}
  try{const text=await file.text();if(sequence===fileSeq.current){setCsv(text);setFileName(file.name)}}catch{if(sequence===fileSeq.current)setError('File could not be read.')}
 };
 const review=async()=>{
  if(locked.current)return;locked.current=true;setBusy(true);reset();
  try{setPreview(await onPreview(csv,account.trim()))}catch(e){setError(e instanceof Error?e.message:'Preview failed')}
  finally{locked.current=false;setBusy(false)}
 };
 const apply=async()=>{
  if(!preview||locked.current)return;locked.current=true;setBusy(true);setError('');
  try{await onApply(csv,account.trim(),{revision:preview.revision,cursor:preview.cursor});onClose()}
  catch(e){setError(e instanceof Error?e.message:'Import not confirmed');setPreview(null)}
  finally{locked.current=false;setBusy(false)}
 };
 const old=new Map(holdings.map(h=>[h.symbol.toUpperCase(),h]));
 const changed=new Set([...(preview?.added??[]),...(preview?.changed??[])]);
 return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!locked.current)onClose()}} style={{width:'min(760px,92vw)',maxHeight:'85vh',overflow:'auto',background:'var(--mc-bg-1)',color:'var(--mc-text-0)',border:'1px solid var(--mc-border-2)',borderRadius:12,padding:24}}>
  <h2 style={{marginTop:0}}>Broker holdings snapshot</h2>
  <p>Import a normalized NSE holdings statement, not a tradebook. Quantities and average prices are replaced, not added. Positions missing from the statement are retained.</p>
  <section aria-label="Connect Zerodha" style={{border:'1px solid var(--mc-border-2)',borderRadius:8,padding:12,marginBottom:16}}>
   <h3 style={{marginTop:0}}>Connect Zerodha directly</h3>
   <p>One-time setup: in the Kite developer console set Redirect URL to the exact address below. Leave Postback URL blank.</p>
   <code style={{overflowWrap:'anywhere'}}>https://market-cockpit-production.up.railway.app/api/portfolio/zerodha</code>
   <p>Enter your Kite application credentials and trading user ID. Your Zerodha trading password and OTP are entered only on Zerodha's website. Credentials are held temporarily on the server, not saved in your browser or portfolio.</p>
   <form method="post" action="/api/portfolio/zerodha" onSubmit={e=>void connect(e)} autoComplete="off">
    <fieldset disabled={busy} style={{display:'grid',gap:8,border:0,padding:0}}>
     <label>API key <input name="apiKey" type="password" autoComplete="off" maxLength={256} required/></label>
     <label>API secret <input name="apiSecret" type="password" autoComplete="off" maxLength={256} required/></label>
     <label>Zerodha trading user ID <input name="expectedUserId" autoComplete="off" maxLength={80} required/></label>
     <button type="submit">Connect Zerodha</button>
    </fieldset>
   </form>
   <small>Fetches settled NSE holdings only; no trading or automatic saves. After login, review the fetched snapshot below.</small>
  </section>
  <h3>Review holdings / manual CSV alternative</h3>
  <p>Use a private, non-secret account alias. If you already imported a statement, reuse its exact alias.</p>
  <fieldset disabled={busy} style={{display:'grid',gap:12,border:0,padding:0}}>
   <label>Account alias <input value={account} onChange={e=>{setAccount(e.target.value);reset()}} maxLength={80} placeholder="e.g. main-broker" autoComplete="off"/></label>
   <label>Snapshot CSV <input type="file" accept=".csv,text/csv" onChange={e=>void readFile(e.target.files?.[0])}/></label>
   {fileName&&<small>{fileName}</small>}
   <small>CSV is optional when holdings were fetched directly. Manual CSV header: symbol,exchange,quantity,average_price,as_of (recent UTC timestamp, same for all rows).</small>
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
  {error&&<p role="alert" style={{color:'var(--mc-bearish)'}}>{error}</p>}
  {busy&&<p role="status">Checking snapshot…</p>}
  <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
 </dialog>;
}
