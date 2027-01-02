'use client';
import {useState} from 'react';
import { GbFilings } from './GbFilings';
import { sameGuide } from '@/lib/guidance-board/comparison';
import { isNum, mid, showRange } from '@/lib/guidance-board/normalise';
import { KIND_WORD, sourceLink, priorLink, scoreGap, targetText } from '@/lib/guidance-board/view';
import type { GbRow, GbChange } from '@/lib/guidance-board/types';
import { R,tint } from './gu-tokens';
import { displayGrowth,growthEvidence } from '@/lib/guidance-board/growth-display';
import { GbOperatingContext } from './GbOperatingContext';
import { GbDeliveryPanel } from './GbDelivery';

const sign=(n:number|null|undefined,u='%')=>isNum(n)?(n>0?'+':'')+Number(n.toFixed(2))+u:'—';
const mult=(n:number|null|undefined)=>isNum(n)?n.toFixed(1)+'×':'—';
const grid={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,285px),1fr))',gap:20} as const;
const small={color:R.dim,fontSize:12,lineHeight:1.55};
const title={fontSize:15,fontWeight:750,margin:'0 0 7px'};
const line={padding:'7px 0',borderBottom:'1px solid '+R.border};
function delta(c:GbChange){
  if(c.review||!c.b||!isNum(c.d))return 'No comparable revision';
  const d=mid(c.a)-mid(c.b);
  if(c.pct)return sign(c.d,' pp')+' · '+sign(Math.round(100*c.d),' bp')+
    (c.m!=='OP_MARGIN'&&mid(c.b)>0?' · '+sign(100*d/mid(c.b))+' relative to old rate':'');
  return (d>0?'+':'')+showRange([d,d],c)+' · '+sign(c.d);
}
function History({r,all}:{r:GbRow;all:readonly GbRow[]}){
  const c=r.ch[r.head];
  if(!c||c.review)return null;
  const rows=all.filter(o=>o.m===r.m&&o.t===r.t&&o.d<=r.d&&o.k!=='UNSURE')
    .map(o=>({day:o.d,change:o.ch.find(x=>!x.review&&sameGuide(c,x))}))
    .sort((a,b)=>a.day.localeCompare(b.day))
    .flatMap(o=>o.change?[{day:o.day,value:o.change.a,label:targetText(o.change)}]:[]).slice(-8);
  if(c.b&&rows.length===1)rows.unshift({day:c.priorSource?.d||'Prior guide',value:c.b,label:targetText(c,true)});
  if(rows.length<2)return null;
  const vals=rows.map(o=>mid(o.value)), max=Math.max(...vals),min=Math.min(...vals);
  const x=(i:number)=>10+i*280/(vals.length-1),y=(v:number)=>65-55*(v-min)/(max-min||1);
  return <figure style={{margin:0}}>
    <figcaption style={title}>{c.name} · {c.per} target history</figcaption>
    <svg role="img" aria-label="Guidance midpoints in disclosure order" viewBox="0 0 300 75" style={{width:'100%',maxWidth:360}}>
      <path d="M10 65H290 M10 10H290" stroke={R.border} fill="none"/>
      <polyline stroke={R.cyan} fill="none" strokeWidth="2" points={vals.map((v,i)=>x(i)+','+y(v)).join(' ')}/>
      {vals.map((v,i)=><circle key={i} cx={x(i)} cy={y(v)} r={3.5} fill={R.cyan}><title>{rows[i].day} · {rows[i].label}</title></circle>)}
    </svg>
    <div style={small}>Midpoints in disclosure order · original ranges below</div>
    {rows.map((o,i)=><div style={{...line,display:'flex',justifyContent:'space-between'}} key={i}>{o.day}<b>{o.label}</b></div>)}
  </figure>;
}

function ScenarioPrice({currency,eps,price,label}:{currency:string;eps:number;price:number;label:string}){
  const [user,setUser]=useState<string|null>(null);
  const factor=user??(price/eps).toFixed(2);
  const value=Number(factor);
  return <label style={{display:'inline-flex',gap:6,alignItems:'center',flexWrap:'wrap'}}>
    <input type="number" step="0.1" min="0.1" max="1000" value={factor} style={{width:68}} aria-label={label+' assumed P/E'} onChange={e=>setUser(e.target.value)}/>
    × · {value>0&&value<=1000?currency+(value*eps).toFixed(2):'—'}
    {user!=null&&<button type="button" onClick={()=>setUser(null)}>Reset</button>}
  </label>;
}

export function GbResearchPanel({r,all}:{r:GbRow;all:readonly GbRow[]}){
  const a=r.research,c=r.ch[r.head],p=r.px;
  if(!a)return null;
  const growth=growthEvidence(r);
  const base=r.delivery?.bases?.[r.id+':'+r.head];
  const scenario=a.scenarios,peer=a.peer;
  const h=r.delivery?.history;
  const peak=h&&Math.max(...h.rows.map(x=>x.rev));
  const validLink=sourceLink(r),prior=priorLink(c),reason=scoreGap(r)??a.reason;
  if(r.k==='CONTEXT')return <section style={{fontSize:14,lineHeight:1.55,overflowWrap:'anywhere'}}>
    <strong>{r.audit?.category??r.review?.[0]??'Reviewed context'}</strong>
    <p>{r.why}</p>
    {r.text?.map((t,i)=><blockquote key={i} style={{paddingLeft:12,borderLeft:'2px solid '+R.border,margin:'10px 0'}}>{t}</blockquote>)}
    {validLink&&<a style={{color:R.cyan}} href={validLink} target="_blank" rel="noreferrer">{r.src.n} ↗</a>}
    {r.audit&&<div style={small}>Public date {r.d} · Filed {r.audit.filed} · <a href={r.audit.original} target="_blank" rel="noreferrer">Original index entry {r.audit.indexed} ↗</a></div>}
    <div style={small}>No comparable revision scored.{r.src.primary===false?' Primary filing could not be verified directly.':''}</div>
  </section>;
  return <div style={{fontSize:13,lineHeight:1.55,display:'grid',gap:18,overflowWrap:'anywhere'}}>
    <section>
      <div style={{...small,display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}>
        <span>{r.d} · {KIND_WORD[r.k]}{r.newer?' · Superseded '+r.newer:''}{a.expired?' · Period ended':''}</span>
        {validLink?<a style={{color:R.cyan}} href={validLink} target="_blank" rel="noreferrer">{r.src.n || 'Original disclosure'} ↗</a>:<span>Original document unavailable</span>}
      </div>
      {validLink&&r.src.primary===false&&<div style={small}>Primary source unconfirmed. Verify the figures against the issuer’s disclosure.</div>}
      {prior&&<a href={prior} target="_blank" rel="noreferrer" style={{color:R.cyan}}>Prior disclosure · {c.priorSource?.d} ↗</a>}
      {c&&<h3 style={{fontSize:18,margin:'5px 0'}}>{c.name} · {c.per} · {c.b&&<>{targetText(c,true)} → </>}{targetText(c)}</h3>}
      {c&&<div>{c.review?<strong style={{color:R.amber}}>{c.review}</strong>:<>
        <b>{delta(c)}</b>{a.streak>1?' · '+a.streak+' consecutive raises':''}{a.afterCut?' · First raise after a cut':''}
        {!!a.dual&&' · Revenue and margin raised together'}
      </>}<div style={small}>{c.basis?.replace(/_/g,' ')||'Basis unspecified'} · {c.scope??'Scope unspecified'} · {c.pct?'Rate changes in percentage points':'Amounts compared at the midpoint'}</div></div>}
      {growth&&c&&<p style={{margin:'6px 0'}}>Guided growth <b>{displayGrowth(r)}</b> {growth.method==='calculated'&&base?<>against {showRange([base.value,base.value],c)} reported in {base.period} · {base.url&&/^https?:/.test(base.url)?<a href={base.url} target="_blank" rel="noreferrer">{base.source} ↗</a>:base.source}</>:growth.constant?'at constant currency':growth.method==='annual'?'annual target stated by management':'YoY stated by management'}.</p>}
      {r.why?<p style={{margin:'6px 0'}}>{r.why}</p>:!r.context?.length&&<div style={small}>No separate management explanation was captured.</div>}
      {r.k==='RAISE'&&!a.reason&&<div style={{color:R.cyan,fontWeight:700}}>{a.limited?'Limited price reaction. Check execution and the starting valuation.':a.stalePrice?'Price response cannot be assessed.':'Compare the announcement return with the change in guidance and sector valuation.'}</div>}
    </section>
    <GbOperatingContext r={r}/>
    <GbDeliveryPanel delivery={r.delivery} recordId={r.id} part="execution"/>
    <div style={grid}>
      <section>
        <h4 style={title}>Guidance Upgrade Score · {a.score==null?'Unranked':a.score+' of 100'}</h4>
        {reason&&<div>{reason}</div>}
        {r.k==='RAISE'&&!r.newer&&!a.expired&&<>
          <div style={small}>{a.confidence} confidence · {a.known} of 100 points covered. Unmeasured factors earn no points. Compare similar coverage.</div>
          {r.usEvidence&&/^https:\/\/(?:www\.)?sec\.gov\/Archives\//i.test(r.usEvidence.url)&&
            <a style={{color:R.cyan}} href={r.usEvidence.url} target="_blank" rel="noreferrer">Reported quarter ending {r.usEvidence.end} · SEC filing ↗</a>}
          {a.quarterSupport&&/^https:\/\/data\.sec\.gov\/api\/xbrl\/companyfacts\/CIK\d{10}\.json$/.test(a.quarterSupport.url)&&
            <div style={small}><a style={{color:R.cyan}} href={a.quarterSupport.url} target="_blank" rel="noreferrer">SEC reported quarters · {a.quarterSupport.priorEnd} → {a.quarterSupport.end} ↗</a> · Current score only</div>}
          {c?.usPrior&&[c.usPrior.origin,c.usPrior].map(v=>v&&v.u.startsWith('https://www.sec.gov/Archives/edgar/data/')&&
            <div style={small} key={v.u}><a style={{color:R.cyan}} href={v.u} target="_blank" rel="noreferrer">Earlier guidance · {v.d} ↗</a> · {v.quote}</div>)}
          {a.parts.map(v=><div key={v.name} style={line}>
            <div style={{display:'grid',gridTemplateColumns:'95px 1fr 57px',alignItems:'center',gap:10}}>
              <b>{v.name}</b>
              <span style={{background:R.border,borderRadius:3,height:6,overflow:'hidden'}}>{v.points!=null&&<span style={{display:'block',width:100*v.points/v.max+'%',background:R.cyan,height:6}}/>}</span>
              <strong style={{textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{v.points??'—'} / {v.max}</strong>
            </div><div style={small}>{v.why}</div>
          </div>)}
          <details style={small}><summary>How to read this score</summary>Research priority only. At least 50 points of evidence are required. High confidence requires at least 80 points and four matched reporting periods. Moderate requires 65 points. Current earnings, valuation and delivery enter today’s score only. The historical study tests announcement factors separately.</details>
        </>}
      </section>
      <div>
        <section>
          <h4 style={title}>How much has the price moved?</h4>
          {p&&<div style={line}>
            <div style={small}>Prior close {p.pre} · first session {p.announcement&&p.pre>0?sign((p.announcement/p.pre-1)*100):'—'}</div>
            <b>{p.announcementDate||'Announcement close'} · {p.announcement??'—'} → {p.lastD} · {p.last}</b>
            <div>From first close · {sign(p.returnSince)} &nbsp; {p.benchmark??'Index'} · {sign(p.indexSince)}</div>
            {isNum(p.returnSince)&&isNum(p.indexSince)&&<div>Relative return · {sign(p.returnSince-p.indexSince,' pp')}</div>}
            {p.sectorReturn&&isNum(p.returnSince)&&<div>{p.sectorReturn.sector} · {sign(p.returnSince-p.sectorReturn.median,' pp')} vs median return of {sign(p.sectorReturn.median)} across {p.sectorReturn.n} other issuers with guidance and both closes.</div>}
            <div style={small}>Two-session reaction {sign(p.react)} from the prior close. First close uses the announcement day or next trading day.</div>
          </div>}
          <div style={line}>Trailing P/E <b>{mult(a.pe)}</b>{peer&&<> · {peer.group} median <b>{mult(peer.pe)}</b> ({peer.n} profitable peers)</>}
            {r.initialPe&&r.initialPe.at!==a.asOf?.slice(0,10)&&<div style={small}>First observed {r.initialPe.at} · {mult(r.initialPe.value)}</div>}
          </div>
          <div style={line}>{a.earningsBasis&&<div style={small}>{a.earningsBasis}</div>}Quarterly sales YoY <b>{sign(a.sales)}</b> · EPS YoY <b>{sign(a.eps)}</b><br/>Trailing operating margin <b>{a.margin==null?'—':a.margin.toFixed(1)+'%'}</b> · CFO/PAT <b>{mult(a.cash)}</b>
            <div style={small}>{a.earningsBasis?'Trailing ratios from company snapshot':'Latest available fundamentals'}{a.asOf&&' · snapshot '+a.asOf.slice(0,10)}</div>
          </div>
          {scenario?<div style={line}>
            <b>{scenario.period} {scenario.metric} · sensitivity</b>
            {scenario.values.map((v,i)=><div key={i}>{['Bear','Base','Bull'][i]} · {scenario.currency}{Number(v.toFixed(3))} · {mult(scenario.multiples[i])}{scenario.prices[i]!=null&&<div>Assumed P/E · <ScenarioPrice key={r.id+':'+i} label={['Bear','Base','Bull'][i]} currency={scenario.currency} eps={v} price={scenario.prices[i]}/></div>}</div>)}
            <div style={small}>Guidance low, midpoint and high with implied P/E at the latest close. {scenario.prices.length?'Editable illustrations start at 80%, 100% and 120% of peer median P/E. They do not affect ranking.':'No comparable peer multiple applied.'}</div>
          </div>:<div style={small}>Forward P/E requires a positive full-year EPS guide in the listing currency and a recent close.</div>}
        </section>
        <section style={{marginTop:16}}>
          <h4 style={title}>Risks and next checks</h4>
          {a.risks.map(x=><div key={x} style={{padding:'6px 9px',marginBottom:5,background:tint(R.amber,9),borderLeft:'2px solid '+R.amber}}>{x}</div>)}
          <ul style={{paddingLeft:18,margin:'6px 0'}}>{a.watch.map(x=><li key={x}>{x}</li>)}</ul>
        </section>
      </div>
    </div>
    {h&&peak&&<details>
      <summary style={{...title,cursor:'pointer'}}>Reported sales and operating margin · {h.rows.length} quarters</summary>
      <div style={small}>{h.scope} · {r.m==='IN'?'₹ crore':'$ million'} · {h.url?<a href={h.url} target="_blank" rel="noreferrer">{h.source} ↗</a>:h.source} · observed {h.asOf}</div>
      {h.rows.map(x=><div key={x.label} style={{...line,display:'grid',gridTemplateColumns:'68px minmax(30px,1fr) 88px 50px',gap:6,alignItems:'center',textAlign:'right',fontVariantNumeric:'tabular-nums'}}>
        <span>{x.label}</span>
        <span style={{background:R.cyan,height:6,width:100*x.rev/peak+'%'}}/>
        <strong>{x.rev.toLocaleString('en-US',{maximumFractionDigits:2})}</strong>
        <span>{x.margin==null?'—':x.margin+'%'}</span>
      </div>)}
      <div style={small}>Bars show sales. Operating margin equals operating profit divided by sales. Only quarters with reported sales are shown.</div>
    </details>}
    {r.m==='IN'&&<GbFilings query={r.t} exact/>}
    <GbDeliveryPanel delivery={r.delivery} recordId={r.id} part="history"/>
    <div style={grid}>
      <History r={r} all={all}/>
      <section>
        <h4 style={title}>Guidance by measure</h4>
        {r.ch.map((x,i)=><div style={line} key={i}>
          <b>{x.name} · {x.per}</b> · {x.scope??'Scope unknown'} · {x.basis??'Basis unknown'}
          <div>{x.b?targetText(x,true)+' → ':''}<strong>{targetText(x)}</strong> · {x.review??delta(x)}</div>
          {!x.review&&x.b&&(x.b[0]!==x.b[1]||x.a[0]!==x.a[1])&&<div style={small}>
            Midpoints {showRange([mid(x.b),mid(x.b)],x)} → {showRange([mid(x.a),mid(x.a)],x)} ·
            {[' Low ',' High '].map((k,j)=><span key={j}>{k}{x.pct?sign(x.a[j]-x.b![j],' pp'):x.b![j]>0?sign(100*(x.a[j]/x.b![j]-1)):'—'}</span>)}
            {' · '+(Math.abs((x.a[1]-x.a[0])-(x.b[1]-x.b[0]))<0.00001?'Same width':x.a[1]-x.a[0]>x.b[1]-x.b[0]?'Wider range':'Narrower range')}
          </div>}
          {isNum(x.est)&&<div style={small}>Analyst estimate at first observation · {showRange([x.est,x.est],x)}</div>}
          {x.quote&&<blockquote style={{margin:'6px 0',paddingLeft:10,borderLeft:'2px solid '+R.border,color:R.dim}}>“{x.quote}”</blockquote>}
          {i!==r.head&&priorLink(x)&&<a href={priorLink(x)!} target="_blank" rel="noreferrer" style={{color:R.cyan}}>Prior disclosure · {x.priorSource?.d} ↗</a>}
          {x.priorQuote&&x.priorQuote!==x.quote&&<details><summary>Earlier statement</summary>“{x.priorQuote}”</details>}
        </div>)}
        {!r.ch.length&&r.also.map(x=><div key={x}>{x}</div>)}
        {!r.ch.some(x=>x.quote)&&r.text?.map(x=><blockquote key={x}>{x}</blockquote>)}
      </section>
    </div>
  </div>;
}
