'use client';
import {useEffect,useRef,useState} from 'react';
import {SNAPSHOT_MAX_BYTES,type BrokerConfirmation,type previewBrokerSnapshot,type SnapshotHolding} from '@/lib/broker-snapshot';
type Preview=ReturnType<typeof previewBrokerSnapshot>;
type Props={holdings:SnapshotHolding[];onClose:()=>void;onPreview:(csv:string,account:string)=>Promise<Preview>;onApply:(csv:string,account:string,confirmation:BrokerConfirmation)=>Promise<boolean>};
export default function BrokerSnapshotPanel({holdings,onClose,onPreview,onApply}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 const [csv,setCsv]=useState(''),[account,setAccount]=useState(''),[scope,setScope]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [fileName,setFileName]=useState('');
 const locked=useRef(false);
 const fileSeq=useRef(0);
 useEffect(()=>{dialog.current?.showModal()},[]);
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
  <p>No broker password or API token is needed. Use a private, non-secret account alias.</p>
  <fieldset disabled={busy} style={{display:'grid',gap:12,border:0,padding:0}}>
   <label>Account alias <input value={account} onChange={e=>{setAccount(e.target.value);reset()}} maxLength={80} placeholder="e.g. main-broker" autoComplete="off"/></label>
   <label>Snapshot CSV <input type="file" accept=".csv,text/csv" onChange={e=>void readFile(e.target.files?.[0])}/></label>
   {fileName&&<small>{fileName}</small>}
   <small>Required header: symbol,exchange,quantity,average_price,as_of (UTC timestamp, same for all rows, e.g. 2026-01-01T10:00:00Z; actual file must be recent).</small>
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
