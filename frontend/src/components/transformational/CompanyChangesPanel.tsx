import {marginDeltaOf,type TgItem} from '@/lib/transformational/core';
import type {CompanyChanges} from '@/lib/transformational/company-changes';
import {orderRead,type developments} from '@/lib/transformational/investigation';

const pct=(v:number|null,unit='%')=>v==null?'Data unavailable':(v>0?'+':'')+Number(v.toFixed(2))+unit;
function Statement({title,source,item}:{title:string;source:string;item:CompanyChanges['guidance']}){
  return <div><strong>{title}</strong><div>{item?.line??'Data unavailable'}</div>
    <small>{source} {item&&<>· {item.day} {item.url&&<a href={item.url} target="_blank" rel="noopener noreferrer">Original ↗</a>}</>}</small></div>;
}

export default function CompanyChangesPanel({history,extra,signals,asOf}:{history:ReturnType<typeof developments>;extra?:CompanyChanges;signals:string[];asOf:string}){
  const events=[...history].reverse(),x=events[0]?.report;
  if(!x)return null;
  const f=x.facts, delta=marginDeltaOf(f), h=extra?.holdings;
  const award=events.find(e=>e.report.kind==='ORDERS'&&!e.issue&&!e.review&&e.report.evidence==='official'&&orderRead(e.report).amount);
  const order=award&&orderRead(award.report);
  const backup=(item?:TgItem,line?:string|null)=>item&&line?{day:item.eventDate??item.sessionDate,line,url:/^https?:\/\//i.test(item.sourceUrl??'')?item.sourceUrl:null}:null;
  const cap=events.find(e=>e.report.kind==='CAPACITY')?.report;
  return <section aria-label="Business changes" style={{whiteSpace:'normal',overflowWrap:'anywhere',lineHeight:1.55,fontSize:13,paddingBlock:12}}>
    <strong>What moved · {signals.length} material changes</strong>
    <div>{signals.join(' · ')||'No material change established by the available data.'}</div>
    <small>Company history, including events outside the active filters · board updated {asOf}</small>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(255px,100%),1fr))',gap:16,marginTop:12}}>
      <div><strong>Reported earnings</strong>
        <div>Sales YoY {pct(f.revenueYoY)} · {x.factsSource==='screener'?'EPS':'Profit'} YoY {pct(f.patYoY)}</div>
        <div>Margin {delta!=null?f.marginPrior+'% → '+f.marginNow+'% ('+pct(delta,' pp')+')':'comparison unavailable'}</div>
        {x.factsNote&&<div>{x.factsNote}</div>}
        <small>{x.factsSource??'Source unavailable'} · {x.factsPeriod??'period unavailable'} · session {x.sessionDate}</small>
      </div>
      {x.market==='IN'&&<div><strong>Ownership · quarter over quarter</strong>
        {h?h.values.map(v=><div key={v.name}>{v.name} {v.now==null?'Data unavailable':v.now+'%'} · {pct(v.delta,' pp')}</div>):<div>Promoter, FII, DII data unavailable</div>}
        <small>Screener shareholding {h&&<>· {h.prior??'prior unavailable'} → {h.asOf}</>}</small>
      </div>}
      <Statement title="Management outlook" source={extra?.guidance?'Guidance ledger':'Event excerpt'} item={extra?.guidance??backup(x,f.guidance)}/>
      <Statement title="Latest quantified order" source="Company filing · check subsequent updates" item={award&&order?backup(award.report,[order.amount,order.ratio!=null?'≈ '+order.ratio+'% of estimated annual sales':null,order.duration].filter(Boolean).join(' · ')):null}/>
      <Statement title="Investment and capacity" source={extra?.capex?'Capex tracker':'Event excerpt'} item={extra?.capex??backup(cap,cap?.quote||cap?.headline)}/>
      {x.market==='IN'&&<Statement title={'Credit rating'+(extra?.rating?' · '+extra.rating.action:'')} source="Exchange filings · 12 months" item={extra?.rating??null}/>}
    </div>
  </section>;
}
