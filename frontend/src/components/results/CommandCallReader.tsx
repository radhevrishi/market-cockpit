import {gaps} from '@/lib/call-coverage';
import {useMemo,useState} from 'react';
import {readerLead,readerTopics} from '@/lib/call-reader-topics';
import type {BriefSource,IssuerBrief} from '@/lib/call-brief';
import {isCallQuestion} from '@/lib/call-brief';
import {isSecondary} from '@/lib/call-secondary';
import {patternEvidence} from '@/lib/call-transformation';
import {highlight,pageUrl} from './CallHighlights';

export type ReadingPage='Summary'|'Q&A'|'Numbers'|'Outlook'|'Transformations'|'Promises'|'Sources'|'All';
type PageProps={page:ReadingPage;open:(page:ReadingPage)=>void;source:BriefSource};
const headings=['Growth','Margins','Growth drivers','Order book','Capacity'];
const friendly=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))?
 new Date(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):d;
const link=(d:BriefSource)=>d.kind==='TRANSCRIPT'?'Transcript':d.kind==='PRESENTATION'?'Presentation':d.kind==='OTHER_COMPANY_DOC'?'Prepared remarks':d.kind==='RESULTS_RELEASE'?'Earnings release':'Filing';

function ScoreHeader({brief:b,source:d,latest}:{brief:IssuerBrief;source:BriefSource;latest:boolean}){
 const [expanded,show]=useState(false);
 const score=latest&&!d.periodMismatch?d.score:undefined;
 const unavailable=isSecondary(d.url)?'Only a secondary account is available. The score needs a matching original transcript.':
   !b.result?'No graded result is available for this company.':
   d.periodMismatch?'This document covers a different reporting period.':
   !latest?'No matching current result for this document.':
   'Reported sales alone cannot establish a call score. No additional attributable evidence was matched to this document.';
 return <>
  <div className="rd-name">
    <h2>{b.result?.c||b.ticker}</h2>
    {d.kind==='TRANSCRIPT'&&<button type="button" className="rd-score" aria-expanded={expanded} onClick={()=>show(!expanded)}>
      Concall score · {score?score.earned+' / '+score.assessed+' assessed':'Unscored'} {expanded?'▴':'▾'}
    </button>}
  </div>
  {expanded&&<section aria-label="Concall score breakdown" className="rd-score-panel">
    {score?<><b>{score.earned} earned · {score.assessed-score.earned} points not earned · {100-score.assessed} unassessed</b>
      {!!score.risks.length&&<div style={{color:'var(--mc-warn)'}}>Review · {score.risks.join(' · ')}</div>}
      {score.assessed<100&&<div className="rd-gaps"><strong>Evidence still needed</strong>
       {score.factors.map((f,i)=>f.available<f.max&&<div key={f.name} style={{display:'grid',gridTemplateColumns:'4em 1fr',gap:6}}>
        <b>{f.max-f.available} pts</b><span>{gaps(f,i).map(x=>x.label+(x.points===f.max-f.available?'':' ('+x.points+')')).join(' · ')}</span>
       </div>)}
      </div>}
      {score.factors.map(f=><details key={f.name}>
       <summary><strong>{f.name}</strong> · {f.available?f.points+' / '+f.available:'Unassessed'} <small>· {f.max} possible</small></summary>
       {f.notes.map((note,i)=><div key={i}>{highlight(note)}</div>)}
       {f.available<f.max&&<div>{f.max-f.available} points lack comparable evidence.</div>}
      </details>)}
      <small>Call Review combines results, guidance, analyst and management language and verified delivery. Unassessed points stay open. Plans and pattern mentions earn no extra points. Compare like coverage.</small>
      <div><a href={(b.market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=calls&ticker='+encodeURIComponent(b.ticker)}>Open full Call Review →</a></div>
    </>:unavailable}
  </section>}
 </>;
}

export function ResultEvidence({brief:b}:{brief:IssuerBrief}){
 const r=b.result,s=b.resultReview;
 if(!r)return null;
 const pct=(n:number)=>(n>0?'+':'')+n.toFixed(1)+'%';
 return <section className="rd-result" aria-label="Latest graded earnings">
  <div style={{display:'flex',flexWrap:'wrap',gap:'4px 12px',alignItems:'center'}}>
   <b>{r.q} · {r.tier}</b>
   <span>Conviction {r.pts} pts</span>
   <small>{r.fd}</small>
  </div>
  <div style={{display:'flex',flexWrap:'wrap',gap:'2px 14px'}}>
   {r.sg!=null&&<span>Sales YoY <b>{pct(r.sg)}</b></span>}
   {r.turn||r.pg!=null?<span>Profit YoY <b>{r.turn==='profit'?'back to profit':r.turn?'loss':pct(r.pg!)}</b></span>:null}
   {!r.fin&&r.om!=null&&<span>Operating margin <b>{r.om}%</b></span>}
  </div>
  {s&&s.assessed>0&&<details>
    <summary style={{cursor:'pointer'}}><strong>{s.factors.length===1&&s.factors[0].name==='Acceleration'?'Sales trend':'Earnings evidence'} · {s.earned} / {s.assessed} assessed</strong></summary>
    {s.factors.map(f=><div key={f.name}><b>{f.name} · {f.points} / {f.available}</b>
      {f.notes.map((note,i)=><div key={i}>{highlight(note)}</div>)}</div>)}
    <small>Based on the graded result alone. Transcript and Q&amp;A points require a matching original call.</small>
  </details>}
  {!!s?.risks.length&&<small>Review · {s.risks.join(' · ')}</small>}
 </section>
}

export function ReaderTop({page,open,source:d,brief:b,latest,voices,disabled,select,reviewed}:PageProps&{
 brief:IssuerBrief;latest:boolean;voices:boolean;disabled:boolean;select:(s:string)=>void;reviewed:boolean;
}){
 const r=b.result;
 const menu:ReadingPage[]=['Summary'];
 if(hasAnswers(d))menu.push('Q&A');
 menu.push('Numbers');
 if(voices)menu.push('Outlook');
 menu.push('Transformations');
 if(d.kind==='TRANSCRIPT')menu.push('Promises');
 menu.push('Sources','All');
 return <>
 <header className="rd-title">
  <div style={{minWidth:0,maxWidth:"100%"}}><ScoreHeader key={b.market+b.ticker+d.url} brief={b} source={d} latest={latest}/>
   <div className="rd-meta">
    <strong>{latest&&r?.q?r.q+' ':''}{d.kind==='TRANSCRIPT'?'Earnings call':link(d)}</strong>
    <span>{d.timing?.held?'Held '+friendly(d.timing.held)+' · Filed '+friendly(d.day):d.notes?.callDay?friendly(d.notes.callDay):isSecondary(d.url)?friendly(d.day):d.day.length===10?'Filed '+friendly(d.day):d.day+' · month only, no exact filing date'}</span>
    {r?.sec&&<span>{r.sec}</span>}
    <span className="rd-chip">{isSecondary(d.url)?'Secondary source':reviewed||d.notes?'Reviewed pages':d.release?.points.length?'Filing highlights':d.excerptOnly?'Retained excerpts only':'Stored text'}</span>
   </div>
  </div>
  {b.documents.length>1&&<select aria-label="Select disclosure" value={d.url} disabled={disabled} onChange={e=>select(e.target.value)}>
   {b.documents.map((doc,i)=><option key={doc.url} value={doc.url}>{link(doc)} · {friendly(doc.day)}{b.documents.some((other,j)=>j<i&&other.kind===doc.kind&&other.day===doc.day)?' ('+(i+1)+')':''}</option>)}
  </select>}
 </header>
 <nav className="rd-nav" aria-label="Call review sections">
  {menu.map(item=><button type="button" aria-pressed={page===item} key={item} onClick={()=>open(item)}>{item}</button>)}
  <a href={d.url} target="_blank" rel="noopener noreferrer">{link(d)} <svg viewBox="0 0 16 16" aria-hidden="true" width="12" height="12"><path d="M3 13 13 3M4 3h9v9" fill="none" stroke="currentColor" strokeWidth="1.7"/></svg></a>
 </nav>
 </>
}

export const hasAnswers=(d:BriefSource)=>!!(d.notes?.questions?.length||d.automated?.questions.length);
export function ReaderQuestions({source:d}:{source:BriefSource}){
 const reviewed=d.notes?.questions;
 const questions=reviewed?.length?undefined:d.automated?.questions;
 if(!hasAnswers(d))return null;
 const link=(page?:number)=><a href={page?pageUrl(d.url,page):d.url} target="_blank" rel="noopener noreferrer">{page?'p. '+page:'Transcript'} ↗</a>;
 return <section className="rd-qa" aria-label="Selected Q&A"><h3>Selected Q&A</h3>
  {questions?.length?<><p className="rd-muted">Automatically selected from consecutive exchanges. Answers are excerpts. Check the original for context.</p>
   {questions.map((q,i)=><article key={i}>
    <small>Question {i+1}{q.asker?' · '+q.asker:''} {q.page&&link(q.page)}</small>
    <p><b>{q.question}</b></p>
    <small>Reply{q.speaker?' · '+q.speaker:''} {link(q.answerPage)}</small>
    <p>{highlight(q.answer)}</p>
   </article>)}</>:<>
   <p className="rd-muted">Paraphrased from the transcript. Each link opens the relevant page.</p>
   {reviewed?.map(q=><article key={q.question}><b>{q.question}</b><p>{highlight(q.answer)} {link(q.page)}</p></article>)}
  </>}
 </section>
}

export function ReaderSummary({source:d,open,lead}:Pick<PageProps,'source'|'open'>&{lead?:string[]}){
 const rows=useMemo(()=>readerTopics(d),[d]);
 const lines=useMemo(()=>lead??readerLead(d),[d,lead]);
 const patterns=useMemo(()=>patternEvidence(d).filter(p=>p.state&&p.state!=='risk'),[d]);
 const watch=d.notes?.watch||d.automated?.watch;
 const missing=headings.filter(h=>!rows.some(r=>r.label===h));
 const hasQuestions=d.kind==='TRANSCRIPT'&&d.scan.entries.some(e=>isCallQuestion(e.text)&&e.text.includes('?'));
 // Several reviewed points can describe the same topic (e.g. group and
 // segment margins). Keep both scopes visible under one heading.
 const groups=Array.from(new Set(rows.map(r=>r.label)),label=>({label,items:rows.filter(r=>r.label===label)}));
 if(d.kind==='RESULTS_RELEASE'&&d.release?.points.length)return <section className="rd-summary" aria-label="Earnings release summary">
  <h3>Key takeaways</h3>
  {!!d.release.lead?.length&&<p className="rd-lead">{highlight(d.release.lead.join(' '))}</p>}
  <ul>{d.release.points.filter(x=>!d.release?.lead.includes(x.body)).map((x,i)=><li key={i}><strong>{x.title}</strong> · {highlight(x.body)}
   {x.kind!=='Reported'&&x.title!==x.kind&&<small> · {x.kind}</small>}</li>)}</ul>
  <a href={d.url} target="_blank" rel="noopener noreferrer">Check the earnings release ↗</a>
 </section>;
 const promoted=d.automated&&!d.notes?groups.slice(0,Math.max(0,2-lines.length)):[];
 function topic({label,items}:typeof groups[number]){
  return <li key={label}>
   <strong>{label}</strong>{' · '}{items.map((r,i)=><span key={i} className={i?'rd-additional':undefined}>
    {r.page&&!r.automatic&&r.title!==label&&!lines.some(line=>line.includes(r.title))&&
     <span className="rd-heading">{highlight(r.title)}{' · '}</span>}
    {highlight(r.body)}
    {r.automatic&&<small> · Auto · {r.title}{r.speaker?' · '+r.speaker:''}</small>}
    {r.page?[r.page,...(r.extraPages??[])].map(page=><a key={page} className="rd-page" href={pageUrl(d.url,page)} target="_blank" rel="noopener noreferrer">{/\.zip$/i.test(d.url)?'ZIP · ':''}p. {page}</a>):r.automatic?null:<small> · {r.title} · {r.speaker||'Speaker unverified'}</small>}
   </span>)}
  </li>;
 }
 return <section className="rd-summary" aria-label="Call summary">
  <h3>Key takeaways</h3>
  {!!lines.length&&<p className="rd-lead">{highlight(lines.join(' '))}</p>}
  {!!promoted.length&&<ul className="rd-lead">{promoted.map(topic)}</ul>}
  {!lines.length&&!rows.length&&d.scan.entries.length>0&&<p>No complete, attributed takeaway for this document. <button className="rd-action" type="button" onClick={()=>open('Sources')}>Check the passages ›</button></p>}
  {groups.length>promoted.length&&<ul>{groups.slice(promoted.length).map(topic)}</ul>}
  {!!patterns.length&&<div className="rd-transform"><b>Transformations · {patterns.length} of 15</b> · {patterns.slice(0,4).map(p=>p.name+' ('+({reported:'reported',plan:'planned',lead:'lead',outlook:'outlook',risk:'risk'}[p.state!] )+')').join(' · ')} <button type="button" onClick={()=>open('Transformations')}>Review all 15 ›</button></div>}
  {watch&&<p className="rd-watch"><b>Watch next</b> · {highlight(watch)}</p>}
  {hasAnswers(d)&&<button type="button" className="rd-action" onClick={()=>open('Q&A')}>Read selected Q&A ›</button>}
  {!hasAnswers(d)&&hasQuestions&&<button type="button" className="rd-action" onClick={()=>open('Sources')}>Read retained questions ›</button>}
  {d.kind==='TRANSCRIPT'&&!hasAnswers(d)&&!hasQuestions&&<p className="rd-muted">No reliably paired Q&A in this text. <a href={d.url} target="_blank" rel="noopener noreferrer">Check transcript ↗</a></p>}
  {d.kind==='TRANSCRIPT'&&!!missing.length&&<p className="rd-muted">No separate takeaway for · {missing.join(' · ')}</p>}
 </section>
}

export function RetainedQuestions({source:d}:{source:BriefSource}){
 const questions=d.scan.entries.filter(e=>isCallQuestion(e.text)&&e.text.includes('?'));
 if(!questions.length||d.kind!=='TRANSCRIPT')return null;
 return <section><h3>Questions from the call</h3>
  <p>These are excerpts. Check the transcript for the complete answers.</p>
  {questions.map((e,i)=><p key={i}><b>{e.speaker||'Speaker unverified'}</b> {e.text}</p>)}
 </section>
}

export const readerStyle=`
.call-read.rd{font-family:inherit;font-size:16px;line-height:1.55;background:var(--mc-bg-1);color:var(--mc-text-1);scrollbar-gutter:stable;scroll-padding-top:56px}
.rd .rd-body{max-width:1020px;margin:auto;padding:clamp(14px,2.4cqi,30px);--link:color-mix(in srgb,var(--mc-info,#2463cd) 82%,var(--mc-text-1))}
.rd .rd-body a,.rd .rd-body button.rd-action,.rd .rd-transform button{color:var(--link);text-decoration:none}
.rd .rd-body .rd-transform button{color:var(--link);padding:0 3px}
.rd .rd-body a:hover,.rd .rd-transform button:hover{text-decoration:underline}
.rd .rd-title,.rd .rd-meta,.rd .rd-nav,.rd .rd-links{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap}
.rd .rd-title{justify-content:space-between}
.rd .rd-name{display:flex;flex-wrap:wrap;gap:3px 12px;align-items:center;margin-bottom:6px}
.rd .rd-title .rd-name h2{margin:0}
.rd button.rd-score{line-height:1.6;font-family:inherit;font-weight:650;font-size:13px;border:1px solid var(--mc-border-2);background:color-mix(in srgb,var(--link) 7%,transparent);color:var(--link);border-radius:7px;cursor:pointer;padding:5px 9px;font-variant-numeric:tabular-nums}
.rd .rd-result{padding:10px 12px;margin:6px 0 10px;border:1px solid var(--mc-border-2);border-radius:8px;line-height:1.75;font-size:14px}
.rd .rd-gaps{padding:8px 0;border-bottom:1px solid var(--mc-border-1)}
.rd .rd-gaps>div{padding-block:3px}
.rd .rd-score-panel{max-width:65ch;line-height:1.55;border-left:3px solid var(--link);padding:4px 12px;font-size:14px;margin:12px 0;overflow-wrap:anywhere}
.rd .rd-score-panel details{padding-block:5px;border-bottom:1px solid var(--mc-border-1)}
.rd .rd-score-panel summary{cursor:pointer}
.rd .rd-score-panel small{color:var(--mc-text-3);font-size:12px}
.rd .rd-title h2{color:var(--mc-text-0);font-weight:690;font-size:clamp(20px,3cqi,27px);line-height:1.23;letter-spacing:-.02em;margin:0 0 6px}
.rd .rd-meta{font-size:14px;color:var(--mc-text-2);gap:4px 10px}
.rd .rd-meta strong,.rd .rd-summary strong,.rd .rd-summary b{color:var(--mc-text-0);font-weight:630}
.rd .rd-meta span:not(.rd-chip):before{content:'·';margin-right:10px}
.rd .rd-chip{border-radius:4px;background:color-mix(in srgb,var(--mc-accent) 10%,transparent);color:var(--mc-text-1);font-size:12px;padding:1px 6px}
.rd .rd-title select{background:var(--mc-bg-1);color:var(--mc-text-2);border:1px solid var(--mc-border-2);font:inherit;font-size:13px;border-radius:6px;max-width:100%;padding:6px}
.rd .rd-nav{gap:0 20px;position:sticky;top:0;z-index:3;background:var(--mc-bg-1);margin:14px 0 18px;border-bottom:1px solid var(--mc-border-2)}
.rd .rd-nav button,.rd .rd-action,.rd .rd-transform button{background:none;color:var(--mc-text-2);font:inherit;font-size:14px;font-weight:500;cursor:pointer;padding:9px 0;border:0;border-bottom:2px solid transparent}
.rd .rd-nav button[aria-pressed=true],.rd .rd-nav button:hover{color:var(--link);border-color:currentColor}
.rd .rd-nav a{margin-left:auto;font-size:14px}
.rd .rd-summary h3{margin:0 0 12px;color:var(--mc-text-0);font-size:20px;letter-spacing:-.015em}
.rd .rd-lead{font-size:17px;line-height:1.55;color:var(--mc-text-0);margin:0 0 15px;text-wrap:pretty}
.rd .rd-summary ul{list-style:disc;display:block;margin:10px 0;padding-left:22px}
.rd .rd-summary li{display:list-item;padding-left:2px;margin:9px 0;line-height:1.58;text-wrap:pretty}
.rd .rd-summary .rd-heading{font-weight:600;color:var(--mc-text-0)}
.rd .rd-summary .rd-additional{display:block;margin-top:5px}
.rd .rd-summary li::marker{color:var(--mc-text-3)}

.rd .rd-qa article{border-top:1px solid var(--mc-border-2);padding:16px 0 6px}
.rd .rd-qa article p{margin:4px 0 12px}
.rd .rd-qa article small{font-size:13px;color:var(--mc-text-2);font-weight:550}
.rd .rd-qa article a{margin-left:6px;white-space:nowrap}
.rd .rd-summary li b{font-weight:560}
.rd .rd-summary .rd-page{display:inline-block;font-size:12px;white-space:nowrap;margin-left:7px}
.rd .rd-watch,.rd .rd-transform{margin:14px 0}
.rd .rd-watch{border-left:3px solid var(--link);padding-left:12px}
.rd .rd-muted,.rd .rd-summary small,.rd .rd-links{font-size:13px;color:var(--mc-text-2)}
.rd .rd-links{margin-top:22px;border-top:1px solid var(--mc-border-2);padding-top:12px}
.rd .rd-body [role=status]{font-size:14px;margin:6px 0}
.rd .rd-body [data-reading=overview]:empty{display:none}
.rd .rd-body button:focus-visible,.rd .rd-body a:focus-visible{outline:2px solid var(--link);outline-offset:1px}
@container(max-width:680px){
.rd .rd-nav{gap:0 14px;margin:8px 0 14px;position:static}
.rd .rd-nav button,.rd .rd-nav a{font-size:13px;padding:8px 0}
.rd .rd-nav a{margin-left:auto}
.rd .rd-nav{display:flex;flex-wrap:wrap;column-gap:12px}
.rd .rd-nav>*{flex-shrink:0;white-space:nowrap}
.rd .rd-summary{font-size:15px}
.rd .rd-lead{font-size:16px}
.rd .rd-summary ul{padding-left:17px}
.rd .rd-title select{font-size:12px}
.rd .rd-meta{font-size:13px}
}
`;
