'use client';
import {AdrBadge} from '@/components/AdrBadge';
import {useState} from 'react';
import {QUESTIONS,type BetsAnswer} from '@/lib/bets';

export default function CheckedCompanies({d,select,stageOnly}:{d:BetsAnswer;stageOnly?:boolean;select:(ticker:string)=>void}){
  const [query,search]=useState(''),[status,filter]=useState('all'),[limit,show]=useState(40);
  const names={listed:'Listed',thin:'Insufficient evidence',fail:'Company failed'};
  const list=d.checked??d.bets.map(b=>({t:b.t,n:b.n,core:b.core,state:'listed' as const,gaps:[]}));
  const q=query.toLowerCase().trim();
  const matches=list.filter(b=>(status==='all'||b.state===status)&&(!q||(b.t+' '+b.n).toLowerCase().includes(q)));
  return <section aria-label="Companies checked" className="bx-compare">
    <h3>Screen coverage · {d.market} · {d.session}{stageOnly?' · Stage 2 only':''}</h3>
    <p>{d.scored.toLocaleString('en-US')} checked · {d.bets.length} listed · {d.thin} with too little evidence · {d.scored-d.thin-d.bets.length} other exclusions. {!stageOnly&&d.charts+' charts read.'}</p>
    {!d.checked&&<p role="status">This earlier snapshot includes only the listed names. Excluded names will appear after the next completed scan.</p>}
    <div className="bx-line">
      <input type="search" aria-label="Search checked companies" placeholder="Ticker or company" value={query} onChange={e=>{search(e.target.value);show(40)}}/>
      <select aria-label="Screen outcome" value={status} onChange={e=>{filter(e.target.value);show(40)}}>
        <option value="all">All available names</option>
        {Object.entries(names).map(([v,n])=><option key={v} value={v}>{n} ({list.filter(b=>b.state===v).length})</option>)}
      </select>
      <span role="status">{matches.length} matches</span>
    </div>
    <div style={{overflow:'auto',maxHeight:'49vh'}}><table>
      <thead><tr>{['Company','Outcome','Core','Company checks to review','Open'].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{matches.slice(0,limit).map((b,i)=><tr key={b.t+i}>
        <th>{b.t} <AdrBadge label ticker={b.t} market={d.market}/> <small>{b.n}</small></th><td>{names[b.state]}</td><td>{b.core}/4</td>
        <td>{b.gaps.map(id=>QUESTIONS.find(q=>q.id===id)?.short).join(', ')||'—'}</td>
        <td>{b.state==='listed'?<button onClick={()=>select(b.t)}>Evidence</button>:<a href={'/command-center?market='+d.market+'&symbol='+encodeURIComponent(b.t)}>Chart ↗</a>}</td>
      </tr>)}</tbody>
    </table>{matches.length>limit&&<button onClick={()=>show(n=>n+60)}>Show more · {matches.length-limit} remaining</button>}</div>
    {!stageOnly&&<details><summary>Excluded before scoring · {d.seen-d.scored}</summary>{Object.entries(d.out).map(([k,v])=><p key={k}>{k} · {v}</p>)}</details>}
  </section>
}
