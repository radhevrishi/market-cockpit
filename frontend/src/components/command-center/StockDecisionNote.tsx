'use client';
import {useState} from 'react';
export default function StockDecisionNote({ticker,note,legacyNote,needsImport,onSave}:{ticker:string;note:string;legacyNote:string|null;needsImport:boolean;onSave:(note:string)=>boolean}){
 const [draft,setDraft]=useState(note),[base,setBase]=useState(note),[message,setMessage]=useState('');
 const conflict=note!==base&&draft!==base;
 const value=draft===base?note:draft;
 return <div style={{padding:6}}>
 <label>Chart research for {ticker} — saved to the shared Decision Logbook<textarea aria-label={'Chart research for '+ticker} maxLength={4000} rows={3} style={{width:'100%'}} value={value} onChange={e=>{if(draft===base)setBase(note);setDraft(e.target.value);setMessage('')}} placeholder="Setup, catalyst, entry, stop, invalidation…"/></label>
 {legacyNote&&<details><summary>Previous browser-only note (preserved)</summary><div style={{whiteSpace:'pre-wrap'}}>{legacyNote}</div></details>}
 {conflict&&<p role="status">The journal note changed elsewhere. Reload the current note before saving.</p>}
 <button type="button" className="mc-cc-btn" disabled={conflict||(value===note&&!needsImport)} onClick={()=>{if(onSave(value)){setBase(value);setDraft(value);setMessage('Saved to Journal')}else setMessage('Save failed')}}>Save chart note</button>
 <button type="button" className="mc-cc-btn" onClick={()=>{setBase(note);setDraft(note);setMessage('')}}>Reload saved note</button>
 {message&&<span role="status" style={{marginLeft:8}}>{message}</span>}
 </div>;
}
