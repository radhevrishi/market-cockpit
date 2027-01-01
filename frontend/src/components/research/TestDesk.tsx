'use client';
import {useState,type ReactNode} from 'react';
import {operatingBridge,profitRun} from '@/lib/research-tests';
import type {ListItem} from '@/lib/results-book';

const netGrowth=(r:ListItem)=>r.turn==='profit'?'loss → profit':r.turn==='toloss'?'profit → loss':r.turn==='loss'?'loss':fmt(r.pg);
const css=`
.test-desk{font-size:13px;line-height:1.48;border:1px solid var(--mc-border-2,#899aae66);background:var(--mc-bg-1,transparent);color:var(--mc-text-1,inherit);border-radius:10px;overflow-wrap:anywhere;white-space:normal;min-width:0;margin:10px 0}
.test-desk>summary{cursor:pointer;padding:11px 13px;font-weight:650}
.test-desk .td-content{padding:0 13px 12px;min-width:0}
.test-desk .td-controls{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:8px 0}
.test-desk .td-controls label{display:flex;gap:5px;align-items:center;flex-wrap:wrap}
.test-desk :is(button,select){background:var(--mc-bg-1,transparent);color:inherit;border:1px solid var(--mc-border-2,#899aae88);border-radius:6px;cursor:pointer;font:inherit;padding:5px 8px;max-width:100%}
.test-desk button[aria-pressed=true]{color:white;background:#116963;border-color:#116963}
.test-desk small{font-size:12px;color:var(--mc-text-2,inherit)}
.test-desk .td-rows{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(126px,100%),1fr));gap:7px;margin:9px 0}
.test-desk .td-rows>div{background:color-mix(in srgb,#258582 8%,transparent);border-radius:7px;padding:8px 10px}
.test-desk .td-rows b{font-size:17px;display:block;font-variant-numeric:tabular-nums}
.test-desk .td-scroll{max-width:100%;overflow:auto;max-height:350px;margin-block:8px}
.test-desk .td-scroll table{border-collapse:collapse;font-size:13px;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums}
.test-desk .td-scroll :is(th,td){padding:7px 10px;text-align:right;border-bottom:1px solid var(--mc-border-2,#899aae44)}
.test-desk .td-scroll th{position:sticky;top:0;background:var(--mc-bg-1,#fafbfc);z-index:1}
.test-desk .td-scroll :is(th,td):first-child{text-align:left;position:sticky;left:0;background:var(--mc-bg-1,#fafbfc);z-index:1}
.test-desk .td-scroll th:first-child{z-index:2}
.test-desk .td-scroll tbody tr:hover{background:#6596c618}
.test-desk a{color:var(--mc-cyan,inherit);text-decoration:underline}
.test-desk .td-warning{border-inline-start:3px solid #d88a23;padding-left:9px}
.test-desk .td-yes{border-inline-start:3px solid #178779;padding-left:9px}
.test-desk p{margin:8px 0}
`;
export function Desk({title,children,initial=false,lazy=false}:{title:ReactNode;children:ReactNode;initial?:boolean;lazy?:boolean}){
 const [open,toggle]=useState(initial);
 return <><style>{css}</style><details className="test-desk" open={open} onToggle={e=>toggle(e.currentTarget.open)}><summary>{title}</summary><div className="td-content">{(!lazy||open)&&children}</div></details></>;
}
export function Choices({label,options,value,change,suffix=''}:{label:string;options:number[];value:number;change:(n:number)=>void;suffix?:string}){
 return <label>{label}<select aria-label={label} value={value} onChange={e=>change(Number(e.target.value))}>{options.map(n=><option key={n} value={n}>{n}{suffix}</option>)}</select></label>;
}
export const fmt=(n:number|null|undefined,u='%',dp=1)=>n==null||!Number.isFinite(n)?'—':n.toFixed(dp)+u;
const pts=(n:number)=>fmt(n,' pp',2);
export function EarningsTest({r,shock}:{r:ListItem;shock:number}){
 const b=operatingBridge(r,shock),run=profitRun(r);
 return <>
  {b?<><div className="td-rows">
   <div><small>Sales effect</small><b>{pts(r.sg!)}</b></div>
   <div><small>Margin effect</small><b>{pts(b.mix)}</b></div>
   <div><small>Implied operating growth</small><b>{fmt(b.growth)}</b></div>
   <div><small>After −{shock} pp</small><b>{fmt(b.stressed)}</b></div>
  </div>
  <div className={b.fragile||b.divergence||b.growth<=0?'td-warning':'td-yes'}>
    {b.divergence?'Net profit rose despite flat or weaker operations. Reconcile other income, tax and interest before extrapolating.':
      b.growth<=0?'Operating profit did not grow. Check pricing, costs and the revenue mix.':
      b.fragile?'The stress erases operating growth. Check whether pricing or temporary input savings lifted margin.':
      'Growth survives the stress. Check whether cash collections kept pace.'}
    {' '}Margin moved {fmt(r.omp)} → {fmt(r.om)}. At reported sales the margin needed to match last year’s operating profit is {fmt(b.limit,'%',2)}.
  </div></>:<p>{r.fin?'Operating margin tests exclude financial issuers.':'Comparable sales growth and two consistent margins with a positive prior margin are required.'}</p>}
  <p>Net profit YoY {netGrowth(r)} · {run==null?'Profit history unconfirmed':run+' consecutive YoY profit increases in supplied quarters'} · CFO/PAT {r.fin?'n/a':fmt(r.cash,'×',2)} · Guidance {r.gd||'unconfirmed'} · Relative move since reaction {fmt(r.sx,' pp')}</p>
  {r.gd==='lowered'||(!r.fin&&r.cash!=null&&r.cash<0.8)?<p className="td-warning">{r.gd==='lowered'?'Guidance was cut. Reconcile the weaker outlook with the reported period. ':''}{!r.fin&&r.cash!=null&&r.cash<0.8?'Cash conversion is below the 0.8× quality screen. Check inventory and receivables.':''}</p>:null}
 </>;
}
export function BridgeDesk({rows,show,at}:{rows:ListItem[];show:(t:string)=>void;at:string}){
 const [shock,setShock]=useState(1),[filter,setFilter]=useState('All comparable'),[selected,select]=useState(''),[limit,more]=useState(15);
 const base=rows.flatMap(r=>{const b=operatingBridge(r,shock);return b?[{r,b}]:[]});
 const filters:Record<string,(x:typeof base[number])=>boolean>={
  'All comparable':()=>true,'Growth at risk':x=>x.b.fragile,'Profit divergence':x=>x.b.divergence,
  'Repeat growth + cash':x=>x.b.stressed>0&&(profitRun(x.r)??0)>=2&&x.r.cash!=null&&x.r.cash>=0.8&&x.r.gd!=='lowered',
 };
 const list=base.filter(filters[filter]).sort((a,b)=>a.b.cushion-b.b.cushion||a.r.t.localeCompare(b.r.t));
 const pick=list.find(x=>x.r.t===selected)??list[0];
 return <Desk title={<>Earnings durability · At risk under −{shock} pp · {base.filter(x=>x.b.fragile).length} · {base.length}/{rows.length} comparable</>}>
  <small>Results book · {at} · Current filters · Stress scenario at unchanged sales. Sorted by margin headroom over flat YoY operating profit, weakest first.</small>
  <div className="td-controls"><Choices label="Margin stress" options={[0.5,1,2,3,5]} suffix=" pp" value={shock} change={setShock}/>
   {Object.entries(filters).map(([k,test])=><button key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);more(15);select('')}}>{k} · {base.filter(test).length}</button>)}
  </div>
  {pick?<><strong>{pick.r.t} · {pick.r.q||'Period unavailable'} · filed {pick.r.fd}</strong>
   <EarningsTest r={pick.r} shock={shock}/>
   <div className="td-controls"><button onClick={()=>show(pick.r.t)}>Review {pick.r.t}</button>
    <a href={'/business-change?view=companies&check='+encodeURIComponent(pick.r.t)}>Check catalysts</a>
    <a href={'/bets?market=IN&symbol='+encodeURIComponent(pick.r.t)}>Test valuation</a></div>
   <div className="td-scroll"><table><thead><tr><th>Company</th><th>Sales YoY</th><th>Margin effect</th><th>Operating YoY</th><th>After shock</th><th>Headroom</th><th>PAT YoY</th><th>CFO/PAT</th></tr></thead>
    <tbody>{list.slice(0,limit).map(({r,b})=><tr key={r.t}><td><button aria-pressed={pick.r.t===r.t} onClick={()=>select(r.t)}>{r.t}</button></td><td>{fmt(r.sg)}</td><td>{pts(b.mix)}</td><td>{fmt(b.growth)}</td><td>{fmt(b.stressed)}</td><td>{pts(b.cushion)}</td><td>{netGrowth(r)}</td><td>{fmt(r.cash,'×',2)}</td></tr>)}</tbody></table></div>
   {list.length>limit&&<button onClick={()=>more(limit+30)}>Show more comparisons</button>}
  </>:<p role="status">No comparable results for this test. Check the list filters and margin history.</p>}
  <small>Operating growth ≈ (1 + sales growth) × current margin / year-ago margin − 1. The margin effect includes the interaction with sales. Financials and nonpositive prior margins excluded. Repeat growth requires at least two consecutive YoY net profit increases, CFO/PAT ≥0.8× and positive stressed operating growth with no known cut. No analyst consensus comparison.</small>
 </Desk>;
}
