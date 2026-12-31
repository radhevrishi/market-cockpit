'use client';
import { useState } from 'react';
import { companyQuestion, betLink, samePassage, related } from '@/lib/bets-passage-review';
import type { BetMarket } from '@/lib/bets';
import { PassagePin, usePassageReviews } from './PassageReview';
import type { Commitment, passageContext } from '@/lib/library-history';

export interface HistoryResponse {
  history?: { rows: Commitment[]; unavailable: number };
  context?: ReturnType<typeof passageContext>;
}
export function Commitments({data,market,ticker,query}:{data:HistoryResponse;market:BetMarket;ticker:string;query:URLSearchParams}) {
  const [search, setSearch] = useState('');
  const reviews=usePassageReviews({market,ticker});
  const question=companyQuestion(query.get('question'));
  const {history,context} = data;
  if (!history) return null;
  const target = history.rows.find(r => r.doc === query.get('doc') && r.period === query.get('period') &&
    r.version === query.get('version') && String(r.index) === query.get('passage'));
  const term = search.trim().toLowerCase();
  const rows = history.rows.filter(r => [r.metric,r.period,r.date,r.speaker,r.quote,r.change,r.outcome?.text].join(' ').toLowerCase().includes(term));
  const open = (r:Commitment) => {
    const params = new URLSearchParams(query);
    for (const [k,v] of Object.entries({tab:'library',market,ticker,doc:r.doc,version:r.version,period:r.period,passage:String(r.index)})) params.set(k,v);
    return '/concall-intel?'+params+'#commitments';
  };
  return <section id="commitments" style={{marginBottom:14, fontSize:13,lineHeight:1.55,overflowWrap:'anywhere',scrollMarginTop:100}}>
    {question&&<div style={{padding:'6px 0'}}><b>Bets · {question.short}</b> {question.q}{' '}
      <a href={betLink(market,ticker,question.id)}>Return to Bets</a>
      <div>Compare the wording and reported outcomes. Pin a passage to track revisions without changing your decision.</div>
    </div>}
    {reviews.problem&&<p role="alert">{reviews.problem}</p>}
    {[...reviews.active.values()].filter(x=>!history.rows.some(r=>samePassage(x.target,r))).map(x=>
      <p role="status" key={x.q}>The passage linked to {companyQuestion(x.q)?.short} is unavailable or revised.{' '}
        <a href={betLink(market,ticker,x.q)}>Review earlier decisions</a></p>)}
    <h3 style={{fontSize:14,margin:'0 0 6px'}}>Management commitments · {rows.length} of {history.rows.length}</h3>
    <div style={{color:'var(--mc-text-3)'}}>Only comparable reported growth counts as delivery. {history.unavailable > 0 && <span role="status">{history.unavailable} document(s) unreadable or extraction unavailable.</span>}</div>
    {query.has('doc') && !target && <p role="status">That passage or version is unavailable. Check the original filing before using a newer estimate.</p>}
    {history.rows.length>0 && <input type="search" placeholder="Search commitments" aria-label="Search commitments" value={search} onChange={e=>setSearch(e.target.value)}
      style={{width:'100%',maxWidth:360,fontSize:16,padding:7,color:'inherit',background:'var(--mc-bg-1)',border:'1px solid var(--mc-border-2)',borderRadius:6,margin:'6px 0'}}/>}
    {rows.length===0 && <p>{term?'No matching commitments.':'No verified extracts available for this issuer.'}</p>}
    {[...rows].sort((a,b)=>Number(b===target)-Number(a===target)).map(r=><article key={r.doc+':'+r.index} style={{padding:'8px 0',borderTop:'1px solid var(--mc-border-2)'}}>
      <b>{r.date.slice(0,10)} · {r.period} · {r.metric} · {r.change}</b> {r.label}
      {r.supersededBy && <div>Superseded {r.supersededBy} · earlier range retained for comparison</div>}
      <div>{r===target && context?.quote===r.quote.replace(/\s+/g,' ').trim() ? <>{context.before}<mark>{context.quote}</mark>{context.after}</> :
        <>{r===target ? <mark>{r.quote}</mark> : <>“{r.quote}”</>}{r===target && ' · Adjacent text unavailable.'}</>}</div>
      <span>{r.speaker ? 'Attributed to '+r.speaker : 'Speaker unavailable'} · </span>
      <a href={r.url} target="_blank" rel="noopener noreferrer">Original ↗</a>{' · '}
      <a href={open(r)}>Open passage</a>
      <div>{r.outcome ? <><b>{r.outcome.text}</b> · <a href={r.outcome.url} target="_blank" rel="noopener noreferrer">Result {r.outcome.date.slice(0,10)} ↗</a> “{r.outcome.quote}”</> : r.hold || 'Comparable outcome unavailable'}</div>
      {[...reviews.active.values()].filter(x=>!samePassage(x.target,r)&&related(x.target,r)).map(x=>
        <div key={x.q}>Related to <a href={betLink(market,ticker,x.q)}>Bets · {companyQuestion(x.q)?.short}</a> · check the basis before comparing</div>)}
      <PassagePin market={market} ticker={ticker} requested={question?.id??null} row={r} rows={history.rows}
        reviews={reviews} partial={history.unavailable>0}/>
    </article>)}
  </section>;
}
