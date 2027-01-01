import type {BookMarket,ListItem} from '@/lib/results-book';
import {earningsGaps,isResultsSearch,filingClock,resultDayText,resultLinks} from '@/lib/result-display';

export function ResultEvidence({row:r,market,exclusion,detail=false}:{row:ListItem;market:BookMarket;exclusion?:string;detail?:boolean}){
  const ev=r.growthEvidence, reviewed=r.filingPrecision??r.salesEvidence;
  const filing=resultLinks(reviewed?.source?reviewed.source+'#page='+reviewed.page:r.url);
  const source=resultLinks(ev?.source);
  const evidenceLabel=r.cadence==='half-yearly'?'Half-year figures':r.cadence==='quarterly'?'Quarterly figures':'Reported figures';
  const calc=[ev?.amounts?'sales and PAT':'',ev?.sg!=null?'sales':'',ev?.pg!=null&&!r.turn?'profit':'',ev?.profitHistory?'profit history':''].filter(Boolean);
  const missing=earningsGaps(r),clock=filingClock(r,market);
  const money=(v:number)=>market==='IN'?'₹'+v.toLocaleString('en-IN',{maximumFractionDigits:2})+' Cr':'$'+v.toLocaleString('en-US',{maximumFractionDigits:2})+'M';
  const reported=[r.sg==null&&r.reportedSales!=null?'Sales '+money(r.reportedSales):'',
    r.pg==null&&r.reportedPat!=null?'PAT '+money(r.reportedPat):''].filter(Boolean).join(' · ');
  const issue=r.cadence==='half-yearly'&&missing?'Half-year amounts shown separately from quarter growth':missing?missing+' YoY unavailable':null;
  const next=r.cadence==='half-yearly'?null:missing?'Compare the same period last year.':r.turn==='profit'?'Check whether the recovery can last.':r.turn?'Check cash and the path to break-even.':
    r.sg!=null&&r.pg!=null&&r.sg>0&&r.pg<=0?'Check costs and one-off gains.':null;
  const timing=[clock,r.rd?'Reaction '+resultDayText(r.rd,r.rd.slice(0,4)!==r.fd.slice(0,4)):r.x==null?'Reaction unavailable':'',
    r.sn==null&&r.rd?'Latest price comparison unavailable':''].filter(Boolean).join(' · ');
  return <div className="rb-evidence sm" aria-label={'Evidence for '+r.t}>
    {exclusion&&<span className="rb-excluded">{exclusion}</span>}
    {r.cadence==='half-yearly'?<span>Half-year results</span>:r.cadence==='unverified'?<span>Period length unverified</span>:null}
    {r.issuerQuarter&&r.issuerQuarter!==r.q&&<span>{r.issuerQuarter} (issuer){r.q&&' · '+r.q+(market==='IN'?' (India season)':' (US season)')}</span>}
    {timing&&<span>{timing}</span>}
    {r.precisionExcluded&&<span>Filing details need verification</span>}
    {reported&&<strong>{reported}</strong>}
    {issue&&<span>{issue}</span>}
    {next&&<span>{next}</span>}
    {ev&&calc.length>0&&<span>
      {source?<a href={source} target="_blank" rel="noopener noreferrer">{source.includes('.pdf#page=')?'Filing p. '+source.split('#page=')[1]:evidenceLabel} ↗</a>:evidenceLabel}
      {' · '+(ev.sg!=null||ev.pg!=null?'Calculated ':'')+calc.join(', ')}
      {detail&&ev.period&&' · '+[ev.period,ev.prior].filter(Boolean).join(' vs ')}
      {ev.basis&&' · '+ev.basis}
    </span>}
    {filing&&filing===source?null:filing?<a href={filing} target="_blank" rel="noopener noreferrer">{isResultsSearch(filing)?'Exchange search':'Filing'}{reviewed?' p. '+reviewed.page:''} ↗</a>:
      <span>No filing linked · <a href={'/stock-sheet?market='+market+'&ticker='+encodeURIComponent(r.t)}>Company page ↗</a></span>}
    {detail&&resultLinks(r.guidanceSource)&&<a href={resultLinks(r.guidanceSource)} target="_blank" rel="noopener noreferrer">Outlook source ↗</a>}
  </div>;
}
