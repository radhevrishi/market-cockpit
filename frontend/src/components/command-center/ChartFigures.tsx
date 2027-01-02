'use client';

import type {ScreenRow} from '@/lib/screener/types';
import {AdrBadge,AdrValue,adrReading} from '@/components/AdrBadge';
import { Fragment, useEffect, useId, useState } from 'react';
import { bareSymbol } from '@/lib/thesis/filing-dates';
import { ruleScoreText } from '@/lib/command-center/key-stats';
import type { ChartStat } from '@/lib/command-center/chart-fundamentals';

const fyLabel = 'CFO / PAT · FY';
const threeLabel = 'CFO / PAT · 3Y';

function Metric({ stat }: { stat: ChartStat }) {
  return <span className={`mc-cc-stat ${stat.tone ?? ''}`} title={stat.tip}><span className="mc-cc-label">{stat.k}</span>{' '}<b>{stat.v}</b></span>;
}

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function CashDetails({ stat, loading }: { stat: ChartStat; loading: boolean }) {
  if (loading) return <span role="status">Reading annual filings…</span>;
  const data = stat.cash3;
  const years = data?.years ?? [];
  const ratioAvailable = years.length === 3 && data?.ratio != null && Number.isFinite(data.ratio);
  const locale = data?.unit?.includes('₹') ? 'en-IN' : 'en-US';
  const amount = (n: number) => n.toLocaleString(locale, Math.abs(n) < 0.01 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 3 });
  const sum = (k: 'cfo' | 'pat') => {
    const n = years.reduce((t, y) => t + y[k], 0);
    const scale = years.reduce((t, y) => t + Math.abs(y[k]), 0);
    return Number.isFinite(n) ? amount(Math.abs(n) <= Number.EPSILON * scale ? 0 : n) : null;
  };
  const cfo = sum('cfo'), pat = sum('pat');
  return <>
    <div><strong>Cash conversion</strong>{data?.basis && ' · ' + data.basis}{data?.unit && ' · ' + data.unit}</div>
    <div>FY uses the latest full year. 3Y divides total operating cash flow (CFO) by total profit after tax (PAT) over three consecutive fiscal years.</div>
    {years.length > 0 && years[years.length - 1].pat <= 0 && <div>Latest FY conversion requires positive profit.</div>}
    {!ratioAvailable && <strong>{data?.reason || stat.tip || 'Three comparable years of operating cash flow and profit are unavailable.'}</strong>}
    {!!years.length && <table>
      <thead><tr><th scope="col">Year ended</th><th scope="col">CFO</th><th scope="col">PAT</th></tr></thead>
      <tbody>{years.map(year => <tr key={year.end}>
        <th scope="row">{Number.isFinite(Date.parse(year.end)) ? date.format(new Date(year.end)) : year.label}</th>
        <td>{amount(year.cfo)}</td><td>{amount(year.pat)}</td>
      </tr>)}</tbody>
      {years.length === 3 && cfo && pat && <tfoot><tr><th scope="row">3Y total</th><td>{cfo}</td><td>{pat}</td></tr></tfoot>}
    </table>}
    {ratioAvailable && <div><strong>{cfo} ÷ {pat} = {stat.v}</strong>{years.some(y => y.pat < 0) && ' · Includes a loss year'}</div>}
  </>;
}

/** Both ratios stay together. Tap or use the keyboard to check their periods and evidence. */
export function ChartFigures({ ticker, market, snapshotRow, stats, loading, onCheckRule, onRetryFilings, cashBasis }: { ticker: string; market?:'IN'|'US'; snapshotRow?:ScreenRow|null; cashBasis?:string; stats: ChartStat[]; loading: boolean; onRetryFilings?:()=>void; onCheckRule?:(signal:AbortSignal)=>Promise<void> }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const [detail,setDetail]=useState<string|null>(null);
  const [cashCheck,setCashCheck]=useState<'idle'|'reading'|'done'|'failed'>('idle');
  const [retry,setRetry]=useState(0);
  const metricKey=(x:ChartStat)=>x.k.split(' · ')[0];
  const focused=stats.find(x=>x.quality&&metricKey(x)===detail);
  // The missing line can be checked once for a settled, visible selection.
  // Never run this for the whole watchlist or on each keypress.
  const needsCash=stats.some(x=>x.quality&&x.k==='Rule of 40'&&x.v==='—'&&!x.tip?.includes('not comparable'));
  useEffect(()=>{
    if(!needsCash||!onCheckRule)return;
    const ctl=new AbortController();
    let started=false;
    let timer:ReturnType<typeof setTimeout>;
    const schedule=()=>{
      clearTimeout(timer);
      if(started||document.hidden||navigator.onLine===false)return;
      timer=setTimeout(()=>{
        if(ctl.signal.aborted||document.hidden||navigator.onLine===false)return;
        started=true;
        setCashCheck('reading');
        void onCheckRule(ctl.signal).then(()=>{
          if(!ctl.signal.aborted)setCashCheck('done');
        },()=>{
          if(!ctl.signal.aborted)setCashCheck('failed');
        });
      },retry?0:600);
    };
    document.addEventListener('visibilitychange',schedule);
    window.addEventListener('online',schedule);
    schedule();
    return ()=>{
      ctl.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',schedule);
      window.removeEventListener('online',schedule);
    };
  },[needsCash,onCheckRule,retry]);
  const cashSource=(cashBasis==='consolidated'||cashBasis==='standalone')&&/^[A-Z0-9][A-Z0-9.&-]*$/.test(ticker)
    ?'https://www.screener.in/company/'+encodeURIComponent(bareSymbol(ticker))+'/'+(cashBasis==='consolidated'?'consolidated/':'')+'#cash-flow':null;
  const pending=needsCash&&!!onCheckRule&&(cashCheck==='idle'||cashCheck==='reading');
  // The strip shows the score only. Source periods, missing-data reasons
  // and retries stay available on click or keyboard activation.
  const shownRule=(x:ChartStat):ChartStat=>({
    ...x,k:'Rule of 40',tip:undefined,v:ruleScoreText(x.v),
  });
  const ruleIssue=focused?.ruleIssue==='Not comparable'?focused.ruleIssue:loading||pending?'Checking…':
    onRetryFilings||cashCheck==='failed'?'Load failed':focused?.ruleIssue??'FCF unavailable';
  const fy = stats.find(x => x.k === fyLabel);
  const three = stats.find(x => x.k === threeLabel);
  return <div className="mc-cc-stats mc-cc-chart-fund" aria-label={ticker + ' chart fundamentals'}>
    {stats.map(x => {
      if (market&&metricKey(x)==='Daily change') return <Fragment key={x.k}>
        <Metric stat={x}/>
        <span className="mc-cc-stat" data-cc-adr=""><span className="mc-cc-label">ADR% · 20D</span>
          <b>{snapshotRow?<AdrValue {...adrReading(snapshotRow,market)}/>:<AdrBadge ticker={ticker} market={market} label={false}/>}</b>
        </span>
      </Fragment>;
      if (x.quality) return <button key={metricKey(x)} type="button" className="mc-cc-cash-pair mc-cc-quality" aria-expanded={focused===x}
        aria-controls={id+'-quality'} onClick={()=>{setOpen(false);setDetail(focused===x?null:metricKey(x))}}>
        <Metric stat={metricKey(x)==='Rule of 40'?shownRule(x):x}/>
        {metricKey(x)!=='Rule of 40'&&<span aria-hidden="true">{focused===x?'▴':'▾'}</span>}
      </button>;
      if (!fy || !three || (x !== fy && x !== three)) return <Metric stat={x} key={x.k} />;
      if (x === three) return null;
      return <button key={x.k} className="mc-cc-cash-pair" type="button" aria-expanded={open} aria-controls={id}
        onClick={() => {setDetail(null);setOpen(v => !v)}}>
        <Metric stat={fy} /><Metric stat={three} />
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>;
    })}
    <section id={id+'-quality'} hidden={!focused} aria-live="polite" className="mc-cc-cash-detail">
      {focused&&<><strong>{detail==='Rule of 40'?'Rule of 40':focused.k} · {detail==='Rule of 40'?(focused.v==='—'?ruleIssue:shownRule(focused).v):focused.v}</strong><div>{focused.tip}</div>
        {detail==='Rule of 40'&&onRetryFilings&&<button type="button" onClick={onRetryFilings}>Retry filings</button>}
        {detail==='Rule of 40'&&needsCash&&onCheckRule&&<small>
          {pending?'Checking the original cash flow table…':cashCheck==='failed'?
            <>Could not load the cash flow statement. <button type="button" onClick={()=>setRetry(x=>x+1)}>Retry</button></>:
            <>The statement did not confirm matching cash flow, annual sales and quarterly growth. <button type="button" onClick={()=>setRetry(x=>x+1)}>Check again</button></>}
        </small>}
        {detail==='Rule of 40'&&cashSource&&<div><a className="mc-mlink" href={cashSource} target="_blank" rel="noopener noreferrer">Cash flow statement · {cashBasis} ↗</a></div>}</>}
    </section>
    {loading && <small className="dim">Loading filings…</small>}
    {three && <section id={id} hidden={!open} className="mc-cc-cash-detail" aria-label={ticker + ' cash conversion'}>
      {open && <CashDetails stat={three} loading={loading} />}
    </section>}
  </div>;
}
