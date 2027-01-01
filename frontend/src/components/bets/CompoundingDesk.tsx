'use client';
import {useState} from 'react';
import {Desk,Choices,fmt} from '../research/TestDesk';
import {initialModel,reverseCase} from '@/lib/research-tests';
import type {Bet,BetMarket} from '@/lib/bets';

export default function CompoundingDesk({rows,market,at,focus}:{rows:Bet[];market:BetMarket;at:string;focus?:string|null}){
 const [model,set]=useState(initialModel),[selection,pick]=useState(''),[filter,choose]=useState('All'),[limit,more]=useState(12);
 const {target,years,dilution,delay,ceiling}=model;
 const ranked=rows.map(b=>({b,test:reverseCase(b,model)}));
 const filters:Record<string,(x:typeof ranked[number])=>boolean>={
  All:()=>true,'Clears target':({test})=>test?.meets===true,
  'Beyond retained earnings':({test})=>test?.retention!=null&&test.retention>100,
  'Missing inputs':({test})=>test?.scenario==null||test.retention==null,
 };
 const list=ranked.filter(filters[filter]).sort((a,b)=>(b.test?.gap??-Infinity)-(a.test?.gap??-Infinity)||a.b.t.localeCompare(b.b.t));
 const active=list.find(x=>x.b.t===(selection||focus))??list[0];
 const b=active?.b,t=active?.test;
 const reset=()=>{set(initialModel);pick('');choose('All');more(12)};
 const price=(x:number|null)=>x!=null&&b?.px!=null&&b.px>0?(market==='IN'?'₹':'$')+fmt(x*b.px,'',2):'—';
 return <Desk title={<>Reverse valuation · {ranked.filter(filters['Clears target']).length} of {ranked.filter(x=>x.test?.scenario!=null).length} modeled companies clear {target}× in {years} years</>}>
  <small>Stock screener · {at} · Current list · Price-only scenarios before dividends, tax and fees. Assumptions are editable and do not change the ten answers.</small>
  <div className="td-controls">
   <Choices label="Target multiple" value={target} options={[2,3,5,10]} suffix="×" change={target=>set({...model,target})}/>
   <Choices label="Years to exit" value={years} options={[3,5,7,10]} change={years=>set({...model,years})}/>
   <Choices label="Exit P/E cap" value={ceiling} options={[10,15,20,25,30,40,60]} suffix="×" change={ceiling=>set({...model,ceiling})}/>
   <Choices label="Extra shares per year" value={dilution} options={[0,1,2,3,5,10]} suffix="%" change={dilution=>set({...model,dilution})}/>
   <Choices label="Flat earnings years" value={delay} options={[0,1,2]} change={delay=>set({...model,delay})}/>
   <button onClick={reset}>Reset scenario</button>
  </div>
  <div className="td-controls">{Object.entries(filters).map(([k,f])=><button key={k} aria-pressed={filter===k} onClick={()=>{choose(k);more(12);pick('')}}>{k} · {ranked.filter(f).length}</button>)}</div>
  {b?<><strong>{b.t} · {b.quality?.period||'Period unavailable'} · P/E {fmt(b.fig.pe,'×')} → {fmt(t?.exit,'×')} · ROE {fmt(b.quality?.roe)}</strong>
   <div className="td-rows">
    <div><small>Required annual growth</small><b>{fmt(t?.required)}</b>over {years-delay} growth years</div>
    <div><small>Board assumption</small><b>{fmt(b.fig.g5)}</b>{b.fig.g5Src==='guided'?'Guidance-based':b.fig.g5Src==='pace'?'Recent pace':'Source unavailable'}</div>
    <div><small>At this assumption</small><b>{fmt(t?.scenario,'×',2)}</b>{price(t?.scenario??null)}</div>
    <div><small>Flat earnings stress</small><b>{fmt(t?(t.floor-1)*100:null)}</b>{price(t?.floor??null)}</div>
   </div>
   {t?.scenario!=null&&<p><b>Entry ceiling for {target}× · {fmt(t.maxEntryPE,'× P/E')} · {price(t.scenario/target)}</b> at the modeled exit P/E of {fmt(t.exit,'×')}. {t.meets?'Current P/E clears this scenario.':'Entry price would need to fall '+fmt(100*(1-t.scenario/target))+' with unchanged earnings.'}</p>}
   <p className={t?.meets&&t.retention!=null&&t.retention<=100?'td-yes':'td-warning'}>
    {!t?'A positive current P/E is required. Review normalized earnings before using a multiple.':t.retention==null?'No usable positive ROE. Check normalized equity and reinvestment returns.':
      <>Required retention ≈ <b>{fmt(t.retention)}</b> at unchanged ROE. {t.retention>100?'Retaining all earnings falls short. Test higher incremental returns or a lower entry multiple.':'Check that actual payout and incremental returns support this reinvestment rate.'}</>}
    {b.fig.once&&' Check unusual income before accepting the starting P/E.'}{b.fig.low&&' The latest EPS comparison has a low base.'}
    {b.quality?.pledge!=null&&b.quality.pledge>0&&' Promoter pledge reported. Review refinancing risk.'}
    {b.fig.cash!=null&&b.fig.cash<0.8&&' Three-year cash conversion is below 0.8×. Check funding needs.'}
   </p>
   <div className="td-controls">{[2,5,10].map(v=><button key={v} aria-pressed={target===v} onClick={()=>set({...model,target:v})}>{v}× needs {fmt(reverseCase(b,{...model,target:v})?.required)}</button>)}
   <a href={'/business-change?view=companies&market='+market+'&check='+encodeURIComponent(b.t)}>Verify catalyst</a>
   <a href={(market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'ticker='+encodeURIComponent(b.t)}>Check results</a></div>
   <div className="td-scroll"><table><thead><tr><th>Company</th><th>Required</th><th>Assumption</th><th>Surplus</th><th>Retention</th><th>Price multiple</th><th>Entry ceiling</th><th>Flat earnings</th></tr></thead>
    <tbody>{list.slice(0,limit).map(({b:x,test:y})=><tr key={x.t}><td><button aria-pressed={x.t===b.t} onClick={()=>pick(x.t)}>{x.t}</button></td><td>{fmt(y?.required)}</td><td>{fmt(x.fig.g5)}</td><td>{fmt(y?.gap,' pp')}</td><td>{fmt(y?.retention)}</td><td>{fmt(y?.scenario,'×',2)}</td><td>{fmt(y?.maxEntryPE,'× P/E')}</td><td>{fmt(y?(y.floor-1)*100:null)}</td></tr>)}</tbody>
   </table></div>
   {list.length>limit&&<button onClick={()=>more(limit+25)}>Show more scenarios</button>}
  </>:<p role="status">No names meet the selected test.</p>}
  <small>Ranked by assumption less required growth. Multiple = (1 + annual growth) raised to growth years × lower of current and exit P/E cap ÷ current P/E ÷ (1 + extra shares per year) raised to all years. Entry ceiling = current price × modeled multiple / target, holding the exit P/E fixed. Flat stress sets growth to zero. The board’s five-year EPS rate is held constant in growth years even at other horizons. Extra issuance earns nothing. Retention ≈ required growth / current ROE assumes stable leverage and returns, before any extra dilution. Actual incremental returns may differ. Thresholds use unrounded values.</small>
 </Desk>;
}
