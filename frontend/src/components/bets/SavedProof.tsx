'use client';
import { useEffect, useRef, useState } from 'react';
import { OWN_KEY, QUESTIONS, type BetMarket } from '@/lib/bets';
import { horizons, proofBenchmark, measureIdea, pricePath, readMarks, savedIdeas, type Horizon, type SavedIdea, type SavedOutcome } from '@/lib/bets-saved-proof';
import { reviewGet } from '@/lib/review-fetch';

const pct=(v:number|null)=>v==null?'unavailable':(v>0?'+':'')+v.toFixed(2)+'%';
async function loadPrices(m:BetMarket,ticker:string,signal:AbortSignal){
  try {
    const res=await reviewGet('/api/v1/chart/'+encodeURIComponent(ticker)+'?market='+m+'&interval=1d&range=5y&basis=price',signal);
    return res.ok ? pricePath(await res.json(),m,ticker) : null;
  } catch {return null;}
}
export function SavedProof({m}:{m:BetMarket}){
  const [ideas,setIdeas]=useState<SavedIdea[]>([]), [error,setError]=useState(false);
  const [h,setH]=useState<Horizon>(60), [out,setOut]=useState<Record<string,SavedOutcome>>({});
  const [busy,setBusy]=useState(false), [asOf,setAsOf]=useState<number|null>(null);
  const controller=useRef<AbortController|null>(null);
  const benchmark=proofBenchmark[m];
  useEffect(()=>{
    function read(){
      controller.current?.abort();
      setOut({});setAsOf(null);setBusy(false);
      try {
        setIdeas(savedIdeas(m,readMarks(localStorage.getItem(OWN_KEY))));
        setError(false);
      } catch {setError(true);setIdeas([]);}
    }
    const sync=(e:StorageEvent)=>{if(!e.key||e.key===OWN_KEY)read();};
    read();window.addEventListener('storage',sync);
    return ()=>{controller.current?.abort();window.removeEventListener('storage',sync);};
  },[m]);
  const run=async()=>{
    controller.current?.abort();
    const ctl=new AbortController(), now=Date.now();
    controller.current=ctl;
    setBusy(true);setOut({});setAsOf(now);
    let comparison:ReturnType<typeof loadPrices>|undefined;
    for(const idea of ideas){
      if(ctl.signal.aborted) return;
      let result=measureIdea(m,idea,h,null,null,now);
      if('reason' in result && result.needsPrices){
        comparison??=loadPrices(m,benchmark,ctl.signal);
        const [prices,bench]=await Promise.all([loadPrices(m,idea.t,ctl.signal),comparison]);
        if(ctl.signal.aborted) return;
        result=measureIdea(m,idea,h,prices,bench,now);
      }
      setOut(prev=>({...prev,[idea.t]:result}));
    }
    if(!ctl.signal.aborted)setBusy(false);
  };
  const measured=Object.values(out).flatMap(x=>'gain' in x?[x.gain]:[]);
  const losses=measured.filter(v=>v<0).length;
  const zone=m==='IN'?'Asia/Kolkata':'America/New_York';
  const stamp=(date:Date)=>date.toLocaleString('en-GB',{timeZone:zone,timeZoneName:'short'});
  return <section className="rb-card" aria-label="Saved decision outcomes">
    <h3>Original decisions · {ideas.length} saved in this browser</h3>
    {error?<p role="alert">Could not read saved answers. Check browser storage.</p>:!ideas.length?
      <p>Open a company’s evidence and save the original answers. Even a failed setup or a company later removed from the list stays here.</p>:<>
      <div style={{display:'flex',gap:6,alignItems:'center',flexWrap:'wrap'}}>
        {horizons.map(n=><button type="button" className="rb-b" key={n} aria-pressed={n===h} data-on={n===h?'1':'0'} onClick={()=>{
          if(n===h)return;
          controller.current?.abort();setH(n);setOut({});setAsOf(null);setBusy(false);
        }}>{n} sessions</button>)}
        <button type="button" className="rb-b" onClick={()=>{if(busy){controller.current?.abort();setBusy(false);}else void run();}}>
          {busy?'Stop':asOf?'Recheck prices':'Measure outcomes'}
        </button>
      </div>
      <p className="sm mut">From the first regular open after saving to the close of session {h}. Gross split-adjusted price returns exclude dividends and costs. Drawdown uses the entry and subsequent closes. Compare with {benchmark} over the same dates.</p>
      <p role="status">{asOf?<>As of {stamp(new Date(asOf))} · {measured.length}/{ideas.length} measured · {losses} {losses===1?'loss':'losses'} · {ideas.length-measured.length} unresolved</>:'Prices have not been checked.'}</p>
      {ideas.map(idea=>{
        const result=out[idea.t];
        return <article key={idea.t} style={{paddingBlock:10,borderTop:'1px solid var(--mc-border-1)',overflowWrap:'anywhere'}}>
          <b>{idea.t} · {idea.name || 'Original company name unavailable'}</b> · {stamp(new Date(idea.at))}{' '}
          {idea.company && <>· Company {idea.company==='fail'?'failed':idea.company==='pass'?'passed':'unresolved'} </>}{idea.setup && <>· Setup {idea.setup}</>}
          <div style={{fontVariantNumeric:'tabular-nums'}}>
            {!result?'Unchecked':'reason' in result?result.reason:<>
              <b className={result.gain<0?'dn':''}>Return {pct(result.gain)}</b> · Drawdown {pct(result.drawdown)} · {benchmark} {pct(result.benchmark)}
              {result.difference!=null && <> · Gap {result.difference.toFixed(2)} pp</>} · {result.start} to {result.end}
            </>}
          </div>
          <details>
            <summary style={{cursor:'pointer'}}>Original answers · {QUESTIONS.filter(q=>idea.states[q.id]==='yes').length}/10 yes</summary>
            {QUESTIONS.map(q=><div key={q.id}>{q.short} · {idea.states[q.id]}{idea.manual?.includes(q.id)?' · manual tick recorded':''}</div>)}
            <a href={'/bets?market='+m+'&symbol='+encodeURIComponent(idea.t)}>Check current evidence</a>{' · '}
            <a href={'/charts?market='+m+'&ticker='+encodeURIComponent(idea.t)}>Price chart</a>
          </details>
        </article>;
      })}
      <p className="sm mut">These are saved ideas, including failures. Missing history and changes in the original closing price stay unresolved. The sample is self-selected and may include repeated market exposures.</p>
    </>}
  </section>;
}
