import {qualityOf} from '@/lib/bets-quality';
import {stressedMultiple,type Bet,type BetMarket} from '@/lib/bets';

type Props={b:Bet;m:BetMarket};
export function QualityLine({b,m}:Props){
  const {failed,missing,pass,peg}=qualityOf(b,m);
  return <div style={{padding:'6px 12px',fontSize:12,overflowWrap:'anywhere'}}>
    <strong className={failed.length?'dn':pass?'up':''}>{failed.length?'Review · '+failed.map(c=>c.name).join(', '):pass?'Quality checks passed':'Incomplete checks'}</strong>
    {missing.length>0&&<> · {missing.length} unavailable</>} · PEG {peg?.toFixed(2)??'—'}
  </div>;
}

export function QualityDetail({b,m,asOf}:Props&{asOf:string}){
  const {checks,failed,missing,fragile}=qualityOf(b,m), stress=stressedMultiple(b);
  return <section aria-label="Quality and risks" style={{padding:'0 0 16px',overflowWrap:'anywhere'}}>
    <h3>Quality screen · {checks.length-failed.length-missing.length} of {checks.length} pass</h3>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(158px,100%),1fr))',gap:6}}>
      {checks.map(c=><div key={c.name} style={{padding:9,border:'1px solid #879cab66',borderRadius:7}}>
        <div>{c.name}</div>
        <strong className={c.state==='risk'?'dn':c.state==='pass'?'up':''}>{c.state==='risk'?'⚠ ':c.state==='pass'?'✓ ':''}{c.value}</strong>
        <div className="sm mut">{c.rule}</div>
      </div>)}
    </div>
    <h3>Why it could fail</h3>
    {failed.length?<ul>{failed.map(c=><li key={c.name}>{c.risk}</li>)}</ul>:<p>{missing.length?'Incomplete data can hide risks. Check missing inputs before relying on this screen.':'A slowdown in sales or margin pressure can break the compounding assumption.'}</p>}
    {fragile&&<p>PEG withheld. Check for an unusually low earnings base or a one-off gain.</p>}
    <strong>Growth runway</strong> · {b.next?.t??'Guidance unavailable. Check order conversion and repeat demand against trailing growth.'}
    {stress!=null&&<div>Five years at the lower of today’s P/E and 25× · {stress.toFixed(3)}× · {stress>=3?'clears':'below'} 3× before rounding.</div>}
    <small>Stock screener · snapshot {asOf} · {b.quality?.period??'Period unavailable'} · ROCE and ROE use trailing figures or the last fiscal year. PEG divides P/E by positive trailing EPS growth in percentage points. Growth history cannot establish future demand.</small>
  </section>;
}
