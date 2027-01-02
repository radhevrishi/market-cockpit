'use client';
import {AdrBadge} from '@/components/AdrBadge';
import {useEffect,useMemo,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {StageTwoControl,useStageTwo} from '@/components/StageTwoFilter';
import {chartVenues} from '@/lib/command-center/chart-list';
import {useBusinessSelection} from '../BusinessSelection';
import {Choices,EarningsTest,fmt} from '../research/TestDesk';
import {Desk} from '../research/TestDesk';
import {reviewGet} from '@/lib/review-fetch';
import {eventTiming,operatingBridge} from '@/lib/research-tests';
import type {ListAnswer} from '@/lib/results-book';
import type {TgBoard,TgKind} from '@/lib/transformational/core';
import {developments,orderRead,facilityRead} from '@/lib/transformational/investigation';

const next:Record<TgKind,string>={
 CAPACITY:'Find the commissioning date, then units shipped and utilization. Compare the increase in gross profit with depreciation and financing costs.',
 ORDERS:'Verify the binding amount, delivery schedule and cancellation clauses. Reconcile dispatches, collections and receivables.',
 APPROVAL:'Check launch date, first shipments and reimbursed pricing. Approval alone does not secure revenue.',
 NEW_BUSINESS:'Separate pilot revenue from repeat orders and check contribution margins after launch costs.',
 STRATEGIC:'Separate acquired from organic growth. Check new shares, integration costs and incremental returns.',
 GUIDANCE:'Match the target period, metric and basis to reported figures, then check whether expectations changed.',
 RESULTS:'Compare the next period on the same basis. Test whether cash generation follows reported profit.',
 TURNAROUND:'Strip out disposal gains and tax credits. Verify that operating cash flow turns positive.',
};
type Reading={events:TgBoard;book:ListAnswer;days:number};
function Checks({initial}:{initial:string}){
 const scope=useBusinessSelection(),params=useSearchParams();
 const venues=useMemo(()=>chartVenues(scope??undefined),[scope]);
 const [market,setMarket]=useState(scope?.market??(params?.get('market')==='US'?'US':'IN'));
 const stage=useStageTwo(market,'business-change');
 const [days,setDays]=useState(scope?.days??60),[retry,refresh]=useState(0),[shock,setShock]=useState(1);
 const [raw,set]=useState<Reading|null>(null),[error,fail]=useState(false);
 const [linked,lock]=useState(!!initial),[q,query]=useState(initial),[filter,choose]=useState('All events'),[limit,more]=useState(10),[key,select]=useState('');
 const data=raw?.book.market===market&&raw.days===days?raw:null;
 useEffect(()=>{
  const ctrl=new AbortController();
  const read=async(url:string)=>{
   const response=await reviewGet(url,ctrl.signal,'no-cache',{timeoutMs:30000});
   if(!response.ok)throw Error();
   return response.json();
  };
  void Promise.all([read('/api/v1/transformational?days='+days),read('/api/v1/results-book?market='+market)]).then(([events,book])=>{
   if(!events?.ok||!Array.isArray(events.items)||book?.market!==market||!Array.isArray(book.rows))throw Error();
   if(!ctrl.signal.aborted)set({events,book,days});
  }).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
  return ()=>ctrl.abort();
 },[market,days,retry]);
 const all=useMemo(()=>{
  if(!data)return [];
  const allowed=scope&&new Set(scope.symbols);
  const bySymbol=new Map(data.book.rows.filter(r=>typeof r?.t==='string'&&r.t).map(r=>[r.t.toUpperCase(),r]));
  const rows=data.events.items.filter(e=>e?.market===market&&typeof e.ticker==='string'&&stage.pass(e.ticker,market,venues.get(e.ticker.toUpperCase())??undefined)&&typeof e.headline==='string'&&
   typeof e.sessionDate==='string'&&[e.eventDate,e.quote,e.whatChanged,e.sourceUrl].every(v=>v==null||typeof v==='string')&&
   typeof e.kind==='string'&&Object.prototype.hasOwnProperty.call(next,e.kind)&&(!allowed||allowed.has(e.ticker.toUpperCase())));
  return developments(rows).reverse().map(e=>{
   const x=e.report,r=bySymbol.get(x.ticker.toUpperCase());
   const date=eventTiming(market,x.eventDate,r);
   const bridge=r&&operatingBridge(r,shock);
   const challenge=e.issue||e.review||x.needsCheck||x.evidence!=='official'&&'Press report'||
     !/^https?:\/\//i.test(x.sourceUrl??'')&&'Source link missing'||x.dilution&&'Dilution flagged';
   return {...e,date,r,bridge,challenge};
  });
 },[data,scope,market,shock,stage.pass,venues]);
 const matches=all.filter(x=>linked?x.report.ticker.toUpperCase()===initial.toUpperCase():[x.report.ticker,x.report.company,x.report.theme,x.report.kind].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
 const filters:Record<string,(x:typeof matches[number])=>boolean>={
  'All events':()=>true,'Verify terms':x=>!!x.challenge,
  'Results predate event':x=>x.date==='Before event',
  'Full quarter after':x=>x.date==='Full quarter after',
  'Fragile economics':x=>!!(x.bridge&&x.bridge.stressed<=0||x.r?.gd==='lowered'),
  'No matched result':x=>!x.r,
 };
 const list=matches.filter(filters[filter]);
 const item=list.find(e=>e.key===key)??list[0],x=item?.report;
 const amount=x?.kind==='ORDERS'&&!item.challenge&&orderRead(x);
 const plant=x?.kind==='CAPACITY'&&!item.challenge&&facilityRead(x.quote||'');
 const reset=()=>{lock(false);choose('All events');query('');select('');more(10)};
 const reload=()=>{set(null);fail(false);refresh(v=>v+1)};
 return <>
  <div className="td-controls">
   {scope?<strong>{market} · {days} days · selected companies</strong>:<>
    <label>Evidence market<select aria-label="Evidence market" value={market} onChange={e=>{reset();reload();setMarket(e.target.value as 'IN'|'US')}}><option value="IN">India</option><option value="US">USA</option></select></label>
    <Choices label="Event window" options={[7,14,30,60]} suffix=" days" value={days} change={d=>{reload();setDays(d)}}/></>}
   {linked&&<strong>Exact ticker</strong>}
   <input type="search" aria-label="Find a catalyst" placeholder="Company, theme or event" value={q} onChange={e=>{lock(false);query(e.target.value);select('');more(10)}} style={{minWidth:0,maxWidth:'100%',padding:6}}/>
   <Choices label="Margin stress" value={shock} options={[0.5,1,2,3,5]} suffix=" pp" change={setShock}/>
   <StageTwoControl gate={stage}/>
   <button onClick={reset}>Clear tests</button><button onClick={reload}>{error?'Retry evidence':'Refresh evidence'}</button>
  </div>
  {error?<p role="alert">Could not match the two sources. Retry to check the selected market.</p>:stage.loading?<p role="status">Checking Stage 2…</p>:!data?<p role="status">Matching announcements with reported periods…</p>:<>
   <small>Company events · {data.events.from} to {data.events.to} · Results book · {data.book.builtAt} · Independent of the filters below. {data.book.unread?.length?'Partial results coverage.':''}</small>
   <div className="td-controls">{Object.entries(filters).map(([label,f])=><button key={label} aria-pressed={filter===label} onClick={()=>{choose(label);select('');more(10)}}>{label} · {matches.filter(f).length}</button>)}</div>
   {item&&x?<><strong>{x.ticker} · {x.eventDate||'Event date unknown'} · {x.headline}</strong>
    <p>{x.evidence==='official'?'Company disclosure':'Press'} · {x.kind} · {x.eventDate?item.date:'Check date'} {x.sourceUrl&&/^https?:\/\//i.test(x.sourceUrl)&&<a href={x.sourceUrl} target="_blank" rel="noopener noreferrer">Open evidence ↗</a>}</p>
    {item.challenge&&<p className="td-warning">Verify first · {item.challenge}. Confirm the latest filed terms before modeling the change.</p>}
    {amount&&amount.amount&&<p>Quoted order {amount.amount} · delivery {amount.duration} · share of annual sales {fmt(amount.ratio)}. No recognition schedule assumed.</p>}
    {plant&&(plant.commissioned||plant.utilisation||plant.proposed)&&<p>Filing excerpt · “{plant.commissioned||plant.utilisation||plant.proposed}”</p>}
    <p><b>Next evidence</b> · {next[x.kind]} {item.date==='Before event'&&'The reported period cannot validate this later event.'}</p>
    {item.r?<><strong>{item.r.q||'Period unavailable'} · filed {item.r.fd} · {item.r.tier}</strong>
    <EarningsTest r={item.r} shock={shock}/></>:<p>No current result matched this issuer. Verify the filing period in the company library.</p>}
    <div className="td-controls">
     <a href={(market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'view=analytics&ticker='+encodeURIComponent(x.ticker)}>Transformation analytics</a>
     <a href={'/bets?market='+market+'&symbol='+encodeURIComponent(x.ticker)}>Test reinvestment</a>
     <a href={'/command-center?market='+market+'&symbol='+encodeURIComponent(x.ticker)}>Command Center</a>
    </div>
    <div className="td-scroll"><table><thead><tr><th>Company</th><th>Event date</th><th>Type</th><th>Latest result</th><th>Timing</th><th>Operating YoY at −{shock} pp</th></tr></thead>
    <tbody>{list.slice(0,limit).map(e=><tr key={e.key}><td><button aria-pressed={e.key===item.key} onClick={()=>select(e.key)}>{e.report.ticker}</button> <AdrBadge label exchange={venues.get(e.report.ticker.toUpperCase())} ticker={e.report.ticker} market={market}/></td><td>{e.report.eventDate||'—'}</td><td>{e.report.kind}</td><td>{e.r?.q||'—'}</td><td>{e.r?e.date:'No result'}</td><td>{fmt(e.bridge?.stressed)}</td></tr>)}</tbody></table></div>
    {list.length>limit&&<button onClick={()=>more(limit+20)}>Show more events</button>}
   </>:<p role="status">No events match this scope. Try a wider event window or clear the tests.</p>}
   <small>Timing uses the event date and standard April–March Indian fiscal quarters. Verify nonstandard years and US fiscal dates. Timing does not establish causality. Operating growth ≈ (1 + sales growth) × stressed margin / year-ago margin − 1. Fragile economics means no operating growth under stress or a guidance cut.</small>
  </>}
 </>;
}

export default function ChangeProof(){
 const params=useSearchParams();
 const initial=(params?.get('check')||'').trim().slice(0,32);
 return <div style={{marginInline:12}}><Desk key={initial} title="Catalyst check · Could the latest earnings reflect this event?" initial={!!initial} lazy>
   <Checks initial={initial}/>
 </Desk></div>;
}
