'use client';
import {AdrBadge} from '@/components/AdrBadge';
import {Fragment} from 'react';
import type {Best} from '@/lib/bets-overall';
import {riskBlock} from '@/lib/bets-risk';
import {CORE,QUESTIONS,waitFor,type Bet,type BetMarket} from '@/lib/bets';
import {catalystStatus,fiveYears,lane,projectStats,projectsOf} from '@/lib/decision-review';
import {catName,catWhen,filingsUrl,sizeWord} from '@/lib/bets-catalyst';

const pct=(v:number|null|undefined)=>v==null?'—':(v>0?'+':'')+v+'%';
export function EvidenceRow({lead,b,m,open,expand,pinned,pin,chosen,full,toggle}:{
  lead?:Best;b:Bet;m:BetMarket;open:boolean;expand:()=>void;pinned:boolean;pin:()=>void;chosen:boolean;full:boolean;toggle:()=>void;
}){
  const c=b.ch,cat=b.cats[0],slot=lane(b,m),five=fiveYears(b),stats=projectStats(b);
  const x=b.fig;
  const chart=b.qs.filter(q=>['trend','base','break'].includes(q.id)&&q.s==='yes').length;
  const next=CORE.filter(id=>!b.qs.some(q=>q.id===id&&q.s==='yes')).map(id=>QUESTIONS.find(q=>q.id===id)?.short);
  const money=(v:number|undefined)=>v==null?'—':(m==='IN'?'₹':'$')+v.toLocaleString(m==='IN'?'en-IN':'en-US',{maximumFractionDigits:2});
  const label=slot==='reset'||slot==='avoid'?waitFor(b):c?.buy==='yes'&&slot==='signal'&&c.baseState==='yes'&&c.trend==='yes'?'Chart is ready. A company check is still open.':waitFor(b);
  return <article className="eb-row" data-ticker={b.t} data-market={m}>
    <div><button className="eb-name" aria-expanded={open} onClick={expand}>{b.t} {open?'−':'+'}</button> <AdrBadge label ticker={b.t} market={m}/>
    <small>{b.n}</small><small>{b.theme||b.ind} · {b.mc==null?'—':m==='IN'?'₹'+Math.round(b.mc).toLocaleString('en-IN')+' Cr':'$'+Math.round(b.mc).toLocaleString('en-US')+'M'}</small>
    <div className="eb-actions"><button aria-label={'Pin '+b.t} aria-pressed={pinned} onClick={pin}>{pinned?'★':'☆'}</button>
    <button disabled={full&&!chosen} aria-pressed={chosen} onClick={toggle}>{chosen?'− Compare':'+ Compare'}</button>
    <a href={'/command-center?market='+m+'&symbol='+encodeURIComponent(b.t)}>Chart ↗</a></div></div>
    <div><b>Must-haves {b.core} of 4 · Chart {chart} of 3</b>
      <div className="eb-bars">{b.qs.map(q=>{
        const title=QUESTIONS.find(a=>a.id===q.id)?.short+' · '+q.s;
        return <span key={q.id} data-s={q.s} aria-label={title} title={title}>{q.s==='yes'?'✓':q.s==='no'?'×':q.s==='part'?'~':'?'}</span>
      })}</div>
      <small>{next.length?'Not proven: '+next.join(', '):'All four must-haves met'} · {b.yes} of 10 yes</small>
      <small>Quarter: sales {pct(x.sales)}, profit a share {x.low?'from a low base':pct(x.eps)}</small></div>
    <div><b>{cat?catName(cat):catalystStatus(b)}</b>
    {lead?.quote&&<><small>Found by the AI, not by our rules</small>
      <span className="eb-clip" title={lead.change}>{lead.change}</span>
      {open&&<small>“{lead.quote.text}” · {lead.quote.src} {lead.quote.url&&/^https?:\/\//i.test(lead.quote.url)&&<a href={lead.quote.url} target="_blank" rel="noopener noreferrer">Source ↗</a>}</small>}</>}
    {cat&&<><small>{catalystStatus(b)} · {catWhen(cat)}</small><span className="eb-clip" title={cat.t}>{cat.t}</span>
    <small>{[cat.amt,sizeWord(cat)].filter(Boolean).join(' · ')} {cat.url&&/^https?:\/\//.test(cat.url)?<a href={cat.url} target="_blank" rel="noopener noreferrer">Source ↗</a>:<a href={filingsUrl(b.t,m)} target="_blank" rel="noopener noreferrer" title="This sentence came without its own link">All its filings ↗</a>}</small></>}
    {!cat&&b.goal&&<><p>Its own goal: “{b.goal.t}”</p><small>{b.goal.src}{b.goal.d?`, ${b.goal.d}`:''}. A goal, not an event. {b.goal.url&&/^https?:\/\//.test(b.goal.url)&&<a href={b.goal.url} target="_blank" rel="noopener noreferrer">Source ↗</a>}</small></>}
    {!cat&&<small>{b.next&&<>The company guides {b.next.t}. </>}{b.missed?.length?'Its newest '+b.missed.join(' and ')+' could not be opened yet. ':''}<a href={filingsUrl(b.t,m)} target="_blank" rel="noopener noreferrer">Its filings ↗</a></small>}
    {b.notice?.map(x=><small key={x} className="eb-warn">⚠ {x}</small>)}
    {stats.count>0&&<small>{stats.count} plant project{stats.count===1?'':'s'}{stats.known?', '+stats.utilisation+' used':''}</small>}</div>
    <div><b>{c?.base?.name||'No base'} {c?.base&&'· '+money(c.base.pivot)}</b>
    <small>{c?.base&&c.toPivot!=null?Math.abs(c.toPivot)+'% '+(c.toPivot<0?'below':'above')+' the buy point':''}{c?.base&&c.toPivot!=null&&c.sig?.score!=null?' · ':''}{c?.sig?.score!=null?'Volume '+c.sig.score+' of 100':''}</small>
    <span className={slot==='reset'||slot==='avoid'||riskBlock(c)?'eb-warn':''}>{slot==='avoid'?'Company failed a required check.':label}</span>
    {slot==='ready'&&c?.entry&&<small>Trigger {money(c.entry.trigger)} · Stop {money(c.entry.stop)} ({c.entry.risk}%)</small>}</div>
    <div><b>{five?five.big:'Five years: not known'}</b>
    {five&&<small>{five.small}</small>}
    {x.g5!=null&&<small>if profit a share grows {x.g5}% a year ({x.g5Src==='guided'?'guidance':'recent pace'})</small>}
    {x.once&&<small className="eb-warn">A one-time gain lifts the profit, so the P/E looks too low</small>}
    <small>Return on capital {x.roce==null?'—':Math.round(x.roce)+'%'} {x.cash==null?'':' · cash '+x.cash.toFixed(1)+' per 1 of profit'}</small>
    <button className="eb-more" onClick={expand} aria-expanded={open}>{open?'Close':'Evidence'} {open?'↑':'↓'}</button></div>
  </article>
}
export function ProjectList({b}:{b:Bet}){
  const list=projectsOf(b);if(!list.length&&!b.util)return null;
  // only what the papers state; an empty field is not printed (zzz1506)
  const facts=(p:(typeof list)[number])=>([['Cost',p.amount],['Size',p.size],['Used',p.use==null?null:p.use+'%'],['Due',p.due],['Delays',p.delays?String(p.delays):null],['Paid by',p.funding?.length?p.funding.join(', ').toLowerCase():null]] as const).filter(x=>x[1]);
  const told=b.cats.find(c=>c.k==='PLANT'&&c.src!=='capex tracker');
  return <><h3>{list.length>1?'New plants':'New plant'}</h3>{list.map((p,i)=>{const f=facts(p);return <div key={i} style={{borderLeft:'3px solid #28978b',paddingLeft:10,marginBottom:12}}>
    <p style={{margin:0}}><b>{p.product||(list.length>1?`Plant ${i+1}`:'Capacity project')}</b>: {p.stage.toLowerCase()}{p.date?`, ${new Date(p.date.slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}`:''} {p.url&&/^https?:\/\//.test(p.url)&&<a href={p.url} target="_blank" rel="noopener noreferrer">Source ↗</a>}</p>
    {f.length>0?<dl className="rb-kv" style={{marginTop:6}}>{f.map(([k,v])=><Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>:!(told&&list.length===1)&&<p className="sm mut" style={{margin:'4px 0 0'}}>The filing gives no cost, size or date.</p>}
    {told&&list.length===1&&<p className="sm" style={{margin:'6px 0 0'}}>“{told.t}” {told.src}</p>}
  </div>})}
  {b.util&&<p className="sm" style={{margin:'0 0 12px'}}><b>How full its plants are:</b> “{b.util.t}” {b.util.src}{b.util.d?`, ${new Date(b.util.d+'T00:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'})}`:''} {b.util.url&&/^https?:\/\//.test(b.util.url)&&<a href={b.util.url} target="_blank" rel="noopener noreferrer">Source ↗</a>}</p>}</>
}
export const evidenceCSS=`
.eb-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:12px 0}
.bt .eb-kpis button{cursor:pointer;text-align:left;background:var(--mc-bg-1);color:var(--mc-text-0);border-radius:11px;padding:13px;border:1px solid #90a9bb77;display:grid;gap:4px}
.eb-kpis strong{font:650 26px system-ui;font-variant-numeric:tabular-nums}.eb-kpis small{font:600 13px system-ui}.eb-kpis span{font:12px system-ui}
.bt .eb-kpis button:hover,.bt .eb-kpis button:focus-visible{border-color:#128078;box-shadow:inset 0 0 0 1px #128078}
.bt .eb-kpis button[aria-pressed=true]{background:#114f58;color:white}
@media(max-width:680px){.eb-kpis{grid-template-columns:1fr 1fr}.bt .eb-kpis button{padding:9px}}
.bt .eb-row{display:grid;grid-template-columns:1.04fr 1.17fr 1.32fr 1.23fr 1fr;gap:18px;border-bottom:1px solid #93adbc45;padding:14px 12px;font:13px/1.45 system-ui;font-variant-numeric:tabular-nums;color:var(--mc-text-0)}
.bt .eb-row:hover{background:#319c9509}.eb-row>div{min-width:0;overflow-wrap:anywhere}
.eb-row small,.eb-clip{display:block;color:var(--mc-text-2);font-size:12px;margin:3px 0}
.eb-clip{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.eb-row .eb-warn{color:#c14e2e}.eb-row button,.eb-row a{font:600 12px system-ui;cursor:pointer;background:transparent;color:var(--mc-accent,#087470);padding:3px 0;border:none}
.eb-row .eb-name{font-size:15px}.eb-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.eb-actions button{border:1px solid #89a1aa66;padding:4px;border-radius:6px}
.eb-actions button[aria-pressed=true]{background:#106660;color:white}.eb-actions button:disabled{opacity:.5}
.eb-bars{display:flex;gap:2px;margin:7px 0}.eb-bars span{flex:1;max-width:22px;text-align:center;border-radius:4px;background:#a0aebb29;font-size:12px}
.eb-bars span:nth-child(8){margin-left:5px}.eb-bars span[data-s=yes]{background:#d6f5eb;color:#096250}.eb-bars span[data-s=no]{background:#fde8e2;color:#952e19}.eb-bars span[data-s=part]{background:#f9edcb;color:#714f09}
.eb-lanes{display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:6px;margin:10px 0}
.eb-lanes button{cursor:pointer;background:var(--mc-bg-1);color:inherit;text-align:left;border:1px solid #8da7b866;border-radius:9px;padding:9px;font:12px system-ui}
.eb-lanes b{font-size:21px;display:block;font-variant-numeric:tabular-nums}.eb-lanes button[aria-pressed=true]{background:#14465b;color:white}
.eb-lanes button[data-lane=reset]{border-bottom:3px solid #d87554}.eb-lanes button[data-lane=ready]{border-bottom:3px solid #28a993}
@media(max-width:1050px){.bt .eb-row{grid-template-columns:1fr 1fr 1fr;gap:10px}}
@media(max-width:680px){.bt .eb-row{grid-template-columns:1fr 1fr;gap:12px;padding:12px 6px}.eb-row>div:first-child{grid-column:1/-1}.eb-lanes{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;
