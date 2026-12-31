'use client';
import { useEffect, useState } from 'react';
import { companyQuestion, libraryLink } from '@/lib/bets-passage-review';
import { LinkedReviews, usePassageReviews } from '@/components/company-library/PassageReview';
import { QUESTIONS, type Bet, type BetMarket, type OwnMark, type QId } from '@/lib/bets';
import { dilutionCase, firstBlocker } from '@/lib/bets-evidence';

export function QuestionMatrix({b,m,own,snapshot}:{b:Bet;m:BetMarket;own?:OwnMark;snapshot:()=>void}){
  const reviews=usePassageReviews({market:m,ticker:b.t});
  const [linked,setLinked]=useState<QId>();
  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    if(params.get('market')===m&&params.get('symbol')===b.t) setLinked(companyQuestion(params.get('question'))?.id);
  },[m,b.t]);
  useEffect(()=>{
    if(!linked||!reviews.ready)return;
    const target=document.getElementById('question-review')??document.getElementById('evidence-'+linked);
    target?.scrollIntoView({block:'center'});
  },[linked,reviews.ready]);
  const blocker=firstBlocker(b);
  const previous=own?.snapshot;
  const jump=(id:QId)=>{
    const panel=document.getElementById('evidence-'+id);
    panel?.focus({preventScroll:true});
    panel?.scrollIntoView({block:'center'});
  };
  return <section aria-label="Ten questions" style={{marginBottom:15}}>
    {blocker && <div>
      <b>Check first · {blocker.short}</b> {blocker.reason}{' '}
      <button className="rb-b" onClick={()=>jump(blocker.id)}>What clears it?</button>
      <span className="sm mut"> Recheck {blocker.side==='chart'?'after the next session close':'at the next relevant filing · date unavailable'}.</span>
    </div>}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(100px,1fr))',gap:4,margin:'8px 0'}}>
      {QUESTIONS.map((q,i)=><button type="button" className="rb-b" key={q.id} onClick={()=>jump(q.id)}
        style={{display:'grid',textAlign:'left',whiteSpace:'normal',borderColor:blocker?.id===q.id?'var(--mc-warn)':undefined}}>
        <b>{q.short}</b>
        {reviews.active.has(q.id)&&<small>Filing linked</small>}
        {!!b.qs[i].unchecked?.length&&<small>Partial coverage</small>}
        <span>{previous?.states[q.id] && <>{previous.states[q.id]} → </>}{b.qs[i].s}{own?.ok.includes(q.id)&&b.qs[i].s==='yes'?' · tick':''}</span>
      </button>)}
    </div>
    <div className="rb-lk">
      <a className="rb-b" href={libraryLink(m,b.t,linked??(blocker?.side==='company'?blocker.id:undefined))}>Compare commitments</a>
      {previous?<span className="sm mut">Original answers from {previous.at.slice(0,10)} → now · ? means unknown</span>:
        <button type="button" className="rb-b" onClick={snapshot}>Save original answers for comparison</button>}
    </div>
    <LinkedReviews market={m} ticker={b.t} question={linked} reviews={reviews}/>
  </section>;
}
export function DilutionCase({b,m}:{b:Bet;m:BetMarket}){
  const [annual,setAnnual]=useState(0);
  const result=dilutionCase(b,annual);
  if(!result) return <p className="sm mut">The sensitivity needs price, positive earnings, a growth assumption and a positive P/E.</p>;
  return <details style={{marginBottom:14}}>
    <summary style={{cursor:'pointer'}}>Starting EPS ≈ {m==='IN'?'₹':'$'}{result.eps.toFixed(2)} · dilution sensitivity</summary>
    <p className="sm">EPS comes from price ÷ P/E. The base case assumes no additional dilution. This scenario spreads the same earnings across more shares.</p>
    <label>Extra shares per year · {annual}% <input type="range" min="0" max="15" step="1" value={annual} onChange={e=>setAnnual(Number(e.target.value))}/></label>
    <p role="status">Growth needed for 3× · {result.needed.toFixed(2)}% a year. At the assumed pace, {result.multiple.toFixed(2)}× at today’s P/E or {result.stress.toFixed(2)}× with P/E capped at 25. Uses the rounded base multiples.</p>
  </details>;
}
