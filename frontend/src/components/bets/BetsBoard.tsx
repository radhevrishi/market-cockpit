'use client';
import {AdrBadge} from '@/components/AdrBadge';
import {StageTwoControl,useStageTwo} from '@/components/StageTwoFilter';
import { DecisionStrip } from '@/components/research/DecisionStrip';
import { betFocus } from '@/lib/bets-decisions';
import {sameList,type Overall} from '@/lib/bets-overall';
import {reviewGet} from '@/lib/review-fetch';
import ReviewBoundary from '@/components/ReviewBoundary';

// zzz1490 — "Multibagger Bets" (owner, 29 Dec 2026): his strategy text and entry playbook asked of every small and mid cap. Three views: the list,
// what the rules did on past prices, and the rules themselves. All answers come from /api/v1/bets; his own ticks stay in his own store.
import { useAskScope } from '@/components/useAskScope';
import { openChartList } from '@/lib/command-center/chart-list';
import CompoundingDesk from './CompoundingDesk';
import { QuestionMatrix, DilutionCase } from './QuestionMatrix';
import { originalAnswers, readMarks } from '@/lib/bets-saved-proof';
import { ReviewDirectory, OutsideListReviews, CatalystSources } from '@/components/company-library/PassageReview';
import { libraryLink } from '@/lib/bets-passage-review';
import { evidenceRule } from '@/lib/bets-evidence';
import {EvidenceRow,ProjectList,evidenceCSS} from './EvidenceBoard';
import CheckedCompanies from './CheckedCompanies';
import {partition,summary,lane,lanes,projectStats,projectsOf} from '@/lib/decision-review';
import {useReviewPins} from '@/lib/use-review-pins';
import { hurdle, nearPivot, refreshMs } from '@/lib/review-tools';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {entryRange,riskBlock} from '@/lib/bets-risk';
import { qualityOf } from '@/lib/bets-quality';
import { QualityDetail, QualityLine } from './Quality';
import { BETS_V, stageBets, stressedMultiple, above200, DEAD, falls, HAND, missing, OWN_KEY, QUESTIONS, signalNow, STAGES, waitFor, withMarks, type Bet, type BetMarket, type BetsAnswer, type Group, type OwnMark, type OwnMarks, type QId, type St } from '@/lib/bets';
import { RESULTS_CSS } from '@/components/results/results-css';
import { useKept } from '@/lib/use-kept';
import { BETS_CSS } from './bets-css';
import { catName, catStand, catWhen, sizeWord } from '@/lib/bets-catalyst';
import { chanceStudy } from '@/lib/bets-chance';
import dynamic from 'next/dynamic';
const OverallReview=dynamic(()=>import('./OverallReview'));
const AIReview=dynamic(()=>import('./AIReview'));
const BetsProof=dynamic(()=>import('./BetsProof').then(x=>x.BetsProof),{loading:()=> <div role="status">Loading study…</div>});
const BetsRules=dynamic(()=>import('./BetsProof').then(x=>x.BetsRules));

type View = 'list' | 'proof' | 'rules';
type Show = 'all' | 'cat' | 'pass' | 'up' | 'near' | 'early';
const MARK: Record<St, string> = { yes: '✓', part: '~', no: '✕', '?': '?' }, WORD: Record<St, string> = { yes: 'yes', part: 'partly', no: 'no', '?': 'not known' };
const GROUPS=lanes.map(([id,name,what])=>({id,name,what,of:(b:Bet,m:BetMarket)=>lane(b,m)===id}));
const SHOWS: Array<[Show, string]> = [['all', 'All companies'], ['cat', 'With a catalyst'], ['pass', 'Company passes'], ['up', 'In an uptrend'], ['near', 'Base within 10% of the pivot'], ['early', 'Stage 3 or 4']];
const sg = (v: number | null | undefined) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 10 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(1)}%`);
const tone = (v: number | null | undefined) => (v == null || v === 0 ? '' : v > 0 ? 'up' : 'dn');
const cap = (v: number | null, m: BetMarket) => (v == null ? '' : m === 'IN' ? `₹${Math.round(v).toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`);
const px = (v: number | null | undefined, m: BetMarket) => (v == null ? '–' : `${m === 'IN' ? '₹' : '$'}${v.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 100 ? 1 : 2 })}`);
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const checkedAt:Partial<Record<BetMarket,number>>={};
const kept: Partial<Record<BetMarket, BetsAnswer>> = {};
function validBoard(j:BetsAnswer,m:BetMarket){
 const state=(v:string)=>['yes','no','part','?'].includes(v);
 return j?.ok&&j.market===m&&Number.isFinite(Date.parse(j.at))&&Number.isInteger(j.seen)&&Array.isArray(j.failed)&&
  (!j.checked||(Array.isArray(j.checked)&&j.checked.every(c=>typeof c?.t==='string'&&typeof c.n==='string'&&Array.isArray(c.gaps))))&&
  Array.isArray(j.bets)&&j.bets.every(b=>typeof b?.t==='string'&&b.t.trim()&&typeof b.n==='string'&&b.fig&&
  [b.px,b.mc,b.chg,b.fig.sales,b.fig.eps,b.fig.pe,b.fig.cash,b.fig.roce,b.fig.g5,b.fig.debt,b.adv,b.quality?.roe,b.quality?.pledge,b.quality?.promoter,b.quality?.epsTtm,b.quality?.salesTtm,b.ch?.toPivot,b.ch?.base?.pivot].every(x=>x==null||Number.isFinite(x))&&
  Array.isArray(b.cats)&&b.cats.every(c=>typeof c?.t==='string'&&typeof c.src==='string')&&
  (!b.projects||Array.isArray(b.projects)&&b.projects.every(p=>p&&Array.isArray(p.funding)))&&
  Array.isArray(b.qs)&&b.qs.length===QUESTIONS.length&&b.qs.every((q,i)=>q?.id===QUESTIONS[i].id&&state(q.s)&&Array.isArray(q.lines)&&q.lines.every(l=>typeof l?.t==='string')));
}
function useBets(m: BetMarket) {
  const [got,setGot]=useState({...kept}), [err,setErr]=useState<string|null>(null);
  const [retry,load]=useState(0);
  useEffect(()=>{
    let cancelled=false, timer: ReturnType<typeof setTimeout>;
    const controller=new AbortController();
    queueMicrotask(()=>{if(!cancelled)setErr(null)});
    let pending=false;
    const run=async()=>{
      if(pending||cancelled)return;
      pending=true;
      let failed=false;
      try {
        if(document.visibilityState==='hidden') return;
        const r=await reviewGet(`/api/v1/bets?market=${m}`,controller.signal,'no-cache',{timeoutMs:30000});
        const j=await r.json();
        if(!r.ok||!validBoard(j,m)) throw new Error(j?.error||'Invalid market response');
        if(!cancelled){checkedAt[m]=Date.now();if(kept[m]?.at!==j.at||!kept[m]){kept[m]=j;setGot({...kept});}setErr(null)}
      }catch(e:any){failed=true;if(!cancelled)setErr(e?.name==='TimeoutError'?'The server took too long.':String(e?.message||e))}
      finally{pending=false;if(!cancelled&&document.visibilityState!=='hidden')timer=setTimeout(run,refreshMs(!!kept[m]&&!failed))}
    };
    const schedule=()=>{
      clearTimeout(timer);
      if(!pending&&document.visibilityState!=='hidden'){
        const remaining=(checkedAt[m]??0)+refreshMs(true)-Date.now();
        timer=setTimeout(run,retry===0&&kept[m]?Math.max(0,remaining):0);
      }
    };
    document.addEventListener('visibilitychange',schedule);
    window.addEventListener('online',schedule);
    schedule();
    return ()=>{window.removeEventListener('online',schedule);document.removeEventListener('visibilitychange',schedule);cancelled=true;clearTimeout(timer);controller.abort()};
  },[m,retry]);
  return {data:got[m]??null,err,load:()=>load(x=>x+1)};
}
const readOwn = (): OwnMarks => readMarks(localStorage.getItem(OWN_KEY));
function useOwn(m: BetMarket) {
  const [failed,setFailed]=useState(false);
  const [own, setOwn] = useState<OwnMarks>({});
  useEffect(() => { const go = () => {try { setOwn(readOwn()); setFailed(false); } catch {setFailed(true);} }, t = setTimeout(go, 0); window.addEventListener('storage', go); return () => { clearTimeout(t); window.removeEventListener('storage', go); }; }, []);
  const save = useCallback((t: string, f: (x: OwnMark) => OwnMark) => {
    try {
      const all = readOwn(), k = `${m}:${t}`, x = f(all[k] ?? { ok: [], at: '' });
      if (!x.snapshot && !x.ok.length && !x.note?.trim()) delete all[k]; else all[k] = { ...x, at: new Date().toISOString() };
      localStorage.setItem(OWN_KEY, JSON.stringify(all));
      setOwn(all); setFailed(false);
    } catch { setFailed(true); }
  }, [m]);
  return { failed, own, of: (t: string) => own[`${m}:${t}`], save };
}

export function Strip({ b, own }: { b: Bet; own?: OwnMark }) {
  return <span className="bt-s" role="img" aria-label={b.qs.map((q, i) => `${QUESTIONS[i].short}: ${WORD[q.s]}`).join(', ')}>
    {b.qs.map((q, i) => <i key={q.id} data-s={q.s} title={`${QUESTIONS[i].q} ${WORD[q.s][0].toUpperCase()}${WORD[q.s].slice(1)}${own?.ok.includes(q.id) ? ', your tick' : ''}.`}>{MARK[q.s]}</i>)}
  </span>;
}

function Detail({ asOf, b, m, own, save, onClose }: { asOf:string; b: Bet; m: BetMarket; own?: OwnMark; save: (f: (x: OwnMark) => OwnMark) => void; onClose: () => void }) {
  const [note, setNote] = useState(own?.note ?? ''), c = b.ch;
  const qs = (side: 'company' | 'chart') => <>{QUESTIONS.map((Q, i) => { const q = b.qs[i]; return Q.side !== side ? null : <div className="bt-q" tabIndex={-1} id={'evidence-'+Q.id} key={Q.id} data-s={q.s}><span className="k" aria-hidden>{MARK[q.s]}</span><div>
    <b>{Q.q}</b><span className="mut sm"> {WORD[q.s]}</span>
    <p className="mut sm">{evidenceRule[Q.id]}</p>
    {!!q.unchecked?.length&&<p className="sm">Missing evidence · {q.unchecked.join(', ')}</p>}
    {q.lines.map((l, k) => <p key={k} data-s={l.s}>{l.t}{l.url && /^https?:\/\//.test(l.url) ? <> <a href={l.url} target="_blank" rel="noopener noreferrer">Source</a></> : null}</p>)}
    {!q.lines.length && <p>We have no data for this.</p>}
    {Q.side==='company' && <a className="sm" href={libraryLink(m,b.t,Q.id)}>Check {Q.short} in the Library</a>}
    {Q.id==='edge' && <button className="rb-b" type="button" onClick={()=>openChartList(m,[b.t],b.t,'Bets · catalyst','/business-change?view=companies')}>Check Business Change</button>}
    {Q.id==='edge' && <CatalystSources market={m} ticker={b.t} cats={b.cats}/>}
    {q.hand && <p className="hand">By hand: {q.hand}</p>}
    {HAND.includes(Q.id) && q.s !== 'no' && (q.s !== 'yes' || own?.ok.includes(Q.id)) && <label><input type="checkbox" checked={!!own?.ok.includes(Q.id)} onChange={(e) => save((x) => ({ ...x, ok: e.target.checked ? [...x.ok.filter((z) => z !== Q.id), Q.id] : x.ok.filter((z) => z !== Q.id) }))} />I checked it: yes</label>}
  </div></div>; })}</>;
  return <div className="rb-x">
    <QualityDetail asOf={asOf} b={b} m={m}/>
    <QuestionMatrix b={b} m={m} own={own} snapshot={()=>save(x=>x.snapshot?x:{...x,snapshot:originalAnswers(b,x,new Date().toISOString())})}/>
    <div className="rb-x3">
    <div><h3>The company</h3>{b.notice?.map((x) => <p key={x} className="dn">⚠ {x}</p>)}{qs('company')}</div>
    <div>
      <h3>The chart</h3>{qs('chart')}
      <h3>Entry plan</h3>
      {c?.entry && c.base && !['reset','avoid'].includes(lane(b,m)) && !riskBlock(c) && entryRange(c.entry) ? <><dl className="rb-kv num">
        <dt>Price now</dt><dd>{px(c.c, m)}</dd>
        <dt>Pivot ({c.base.name.toLowerCase()})</dt><dd>{px(c.base.pivot, m)}</dd>
        {(c.setup === 'RETEST' || c.setup === 'EMA50') && <><dt>Buy above the high of that day</dt><dd>{px(c.entry.trigger, m)}</dd></>}<dt>Buy only up to</dt><dd>{px(entryRange(c.entry)!.to, m)}</dd>
        <dt>Stop, low of the four days before</dt><dd className={c.entry.risk > 8 ? 'dn' : ''}>{px(c.entry.stop, m)} ({c.entry.risk}%)</dd>
        <dt>Position at trigger · 0.5% risk</dt><dd>{c.entry.risk > 8 ? 'none, stop too far' : `${c.entry.size}% of your money`}</dd>
        <dt>Volume Score</dt><dd>{c.sig?.score ?? '–'}</dd>
      </dl><p className="sm mut" style={{ margin: '0 0 12px' }}>{c.setup === 'FORMING' ? 'The stop will move with the days before the breakout. ' : ''}Without a signal this is a plan, not an order.</p></> : <p className="sm">{riskBlock(c) || 'No valid plan for this setup.'}</p>}
      {c && <><h3>If you own it</h3><p className="sm" style={{ margin: '0 0 12px' }}>Exit line now: {c.line.ema}-day EMA at {px(c.line.v, m)}, price {sg(c.line.pct)} from it.{c.ext >= 25 ? ' More than 25% above the 200-day EMA, so the faster line counts.' : ''} The Exits page watches it with your sell rule.</p></>}
    </div>
    <div>
      <h3>Stage of the change</h3>
      <div className="bt-st" role="img" aria-label={b.stage ? `Stage ${b.stage} of 6` : 'Stage not known'}>{[1, 2, 3, 4, 5, 6].map((k) => <i key={k} data-on={b.stage == null ? '0' : k === b.stage ? '2' : k < b.stage ? '1' : '0'} />)}</div>
      <p className="sm" style={{ margin: '0 0 14px' }}>{b.stage ? `${b.stage} of 6: ${STAGES[b.stage]}. ${b.stage === 3 ? 'The step to stage 4 is what you look for.' : b.stage >= 6 ? 'Most of the change may be known already.' : ''}` : 'Nothing on file shows a change yet.'}</p>
      {b.mult && <><h3>Price in five years</h3><dl className="rb-kv num"><dt>Growth used ({b.fig.g5Src === 'guided' ? 'low end of guidance' : 'pace of 12 months'})</dt><dd>{Number(b.fig.g5?.toFixed(2))}% a year</dd><dt>At today’s P/E of {Math.round(b.fig.pe!)}</dt><dd>{b.mult.same}x</dd>{falls(b.mult, b.fig.pe) && <><dt>If the P/E falls to 25</dt><dd>{b.mult.stress}x</dd></>}</dl><p className="sm mut" style={{ margin: '0 0 12px' }}>Arithmetic, not a forecast. Growth above 40% is counted as 40%, because very few companies keep more for five years.</p></>}
      <DilutionCase b={b} m={m}/>
      <ProjectList b={b}/>
      <h3>Your note</h3>
      <textarea className="bt-note" aria-label={`Your note on ${b.t}`} placeholder="What would prove you wrong?" value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note !== (own?.note ?? '')) save((x) => ({ ...x, note })); }} />
      <div className="rb-lk" style={{ marginTop: 10 }}>
        <a className="rb-b" href={`/stock-sheet?ticker=${encodeURIComponent(b.t)}&market=${m}`}>Company page</a>
        <a className="rb-b" href={`/command-center?symbol=${encodeURIComponent(b.t)}&market=${m}`}>Chart</a>
        <button className="rb-b" onClick={onClose}>Close</button>
      </div>
    </div>
  </div></div>;
}

function CatCell({ b }: { b: Bet }) {
  const c = b.cats[0]; if (!c) return <span className="bt-w mut"><b className="mut">{b.read ? 'No event found' : 'Not all papers read'}</b>{b.read ? 'Open the row to see where we looked.' : b.missed?.length ? `Its newest ${b.missed.join(' and ')} could not be opened yet.` : 'Its own papers are not read yet.'}</span>;
  const size = [c.amt, sizeWord(c)].filter(Boolean).join(', ');
  return <span className="bt-w"><b>{catName(c)}{size ? `, ${size}` : ''}</b><span className="bt-c">{c.t}</span><span className="mut sm">{catWhen(c)}{c.sum ? ', total of several orders' : ''}{c.done ? '' : `, ${catStand(c).toLowerCase()}`}{b.cats.length > 1 ? `, ${b.cats.length - 1} more` : ''}</span></span>;
}
function Row({ asOf, b, m, open, onOpen, own, save }: { asOf:string; b: Bet; m: BetMarket; open: boolean; onOpen: () => void; own?: OwnMark; save: (f: (x: OwnMark) => OwnMark) => void }) {
  const c = b.ch, sub = `${b.t} · ${cap(b.mc, m)}${b.theme ? ` · ${b.theme}` : b.ind ? ` · ${b.ind}` : ''}`, name = <span className="rb-nm"><b>{b.n}</b> <AdrBadge label ticker={b.t} market={m}/><span>{sub}</span></span>, sig = signalNow(b), miss = missing(b);
  const live = c?.base && c.toPivot != null && !c.heavyBreak && c.trend !== 'no' && !DEAD.includes(c.setup), pc = (v: number) => (v < 1 ? 'under 1%' : `${v}%`);
  const wait = <span className="bt-w"><b className={sig ? 'up' : ''}>{sig ? `Entry signal, up to ${px(entryRange(c!.entry)?.to, m)}` : live ? `${c!.base!.name}, ${Math.abs(c!.toPivot!)}% ${c!.toPivot! < 0 ? 'below' : 'above'} ${px(c!.base!.pivot, m)}` : c?.base && c.toPivot == null ? 'Pivot distance unavailable' : c ? (c.trend === 'no' ? 'No uptrend' : 'No base to buy from') : 'No chart read'}</b>{b.g === 'ignore' ? b.qs.filter((q) => q.s === 'no').map((q) => QUESTIONS.find((z) => z.id === q.id)!.short).join(', ') + ': no.' : waitFor(b)}</span>;
  const ten = <span className="bt-t"><Strip b={b} own={own} /><span className="sm mut">{b.yes} of 10 yes{miss.length ? `. Missing: ${miss.slice(0, 4).join(', ')}${miss.length > 4 ? ` +${miss.length - 4}` : ''}` : ''}</span></span>;
  const ch = sig ? <span className="num bt-p"><b className="up">now</b></span> : <span className="num bt-p" title={b.chance ? `${b.chance.state}: ${pc(b.chance.p20)} of ${b.chance.n.toLocaleString('en-US')} past cases gave an entry signal within 20 trading days${b.chance.p60 != null ? `, ${b.chance.p60}% within 60` : ''}.` : 'Too few past cases.'}><b>{b.chance ? pc(b.chance.p20) : '–'}</b>{b.chance?.p60 != null && <span className="mut sm">{pc(b.chance.p60)} in 60</span>}</span>;
  return <div>
    <div className="bt-g rb-r" data-ticker={b.t} data-market={m} role="button" tabIndex={0} aria-expanded={open} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}>
      {name}{ch}{wait}<CatCell b={b} />{ten}
      <span className={`num c2 ${tone(b.fig.sales)}`}>{sg(b.fig.sales)}</span><span className={`num c2 ${b.fig.low ? '' : tone(b.fig.eps)}`}>{b.fig.low ? <span className="sm mut" title={`${sg(b.fig.eps)} from a very small profit a year ago`}>from a low base</span> : sg(b.fig.eps)}</span>
      <span className="rb-m">{name}<span className="bt-mc">{ch}{wait}</span><CatCell b={b} />{ten}
        <span className="fig num" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}><span>Sales<br /><b className={tone(b.fig.sales)}>{sg(b.fig.sales)}</b></span><span>Profit a share<br /><b className={b.fig.low ? '' : tone(b.fig.eps)}>{b.fig.low ? 'low base' : sg(b.fig.eps)}</b></span><span>Return on capital<br /><b>{b.fig.roce == null ? '–' : `${Math.round(b.fig.roce)}%`}</b></span></span></span>
    </div>
    {open && <Detail asOf={asOf} b={b} m={m} own={own} save={save} onClose={onOpen} />}
  </div>;
}

function Comparison({items,m,remove}:{items:Bet[];m:BetMarket;remove:(t:string)=>void}){
  const [target,setTarget]=useState(3),[years,setYears]=useState(5),[ceiling,setCeiling]=useState(25);
  const num=(v:number|null|undefined,suffix='')=>v==null?'—':v.toFixed(1)+suffix;
  const measures:[string,(b:Bet)=>string][]=[
    ['Company',b=>b.co],['Catalyst',b=>b.cats[0]?catName(b.cats[0]):'—'],
    ['Stage',b=>b.stage?STAGES[b.stage]:'—'],['Sales growth',b=>sg(b.fig.sales)],
    ['Profit a share',b=>b.fig.low?'Low base':sg(b.fig.eps)],['Return on capital',b=>num(b.fig.roce,'%')],
    ['Cash per 1 of profit',b=>b.fig.cash?.toFixed(2)??'—'],['Debt / equity',b=>b.fig.debt?.toFixed(2)??'—'],
    ['P/E now',b=>num(b.fig.pe,'×')],['Exit P/E',b=>b.fig.pe&&b.fig.pe>0?num(Math.min(ceiling,b.fig.pe),'×'):'—'],
    ['Growth a year needed',b=>num(hurdle(b.fig.pe,target,years,Math.min(ceiling,b.fig.pe??0)),'%')],
    ['Growth used for five years',b=>num(b.fig.g5,'%')],['Stop distance',b=>num(b.ch?.entry?.risk,'%')],
    ['Assumption source',b=>b.fig.g5Src==='guided'?'Guidance-based':b.fig.g5Src==='pace'?'Recent pace':'—'],
    ['Projects',b=>String(projectStats(b).count)],['First project stage',b=>b.plant?.stage||'—'],['First project capex',b=>b.plant?.amount||'—'],
    ['First project size',b=>b.plant?.size||'—'],['Known utilisation',b=>projectStats(b).utilisation],
    ['First due date',b=>b.plant?.due||'—'],['Projects with delays',b=>b.plant?String(projectStats(b).delayed):'—'],
    ['First project date',b=>b.plant?.date||'—'],['Forensic score',b=>num(b.fig.fsc)],
    ['Company papers',b=>b.read?'Read':'Pending'],['Evidence to find',b=>missing(b).join(', ')||'—'],
  ];
  return <section className="bx-compare"><div className="bx-line"><strong>Compare · {items.length}/3</strong>
    <label>Target <select value={target} onChange={e=>setTarget(+e.target.value)}>{[2,3,5,10].map(v=><option key={v} value={v}>{v}×</option>)}</select></label>
    <label>Years <select value={years} onChange={e=>setYears(+e.target.value)}>{[3,5,7,10].map(v=><option key={v}>{v}</option>)}</select></label>
    <label>Exit P/E ceiling <select value={ceiling} onChange={e=>setCeiling(+e.target.value)}>{[15,20,25,30,40,60].map(v=><option key={v}>{v}</option>)}</select></label></div>
    <p className="mut sm">Exit P/E is capped at today’s multiple. Required growth excludes dividends. The five-year assumption stays fixed.</p>
    <div style={{overflowX:'auto'}}><table><thead><tr><th>Measure</th>{items.map(b=><th key={b.t}><a href={`/command-center?market=${m}&symbol=${encodeURIComponent(b.t)}`}>{b.t} ↗</a> <button aria-label={'Remove '+b.t} onClick={()=>remove(b.t)}>×</button></th>)}</tr></thead>
    <tbody>{measures.map(([label,fn])=><tr key={label}><th>{label}</th>{items.map(b=><td key={b.t}>{fn(b)}</td>)}</tr>)}</tbody></table></div></section>
}
const BX=`
.bt .bx-line{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}
.bt .bx-line :is(select,button),.bt .bx-compare button{max-width:100%;font:inherit;border:1px solid #879cab66;border-radius:7px;padding:5px 9px;background:var(--mc-bg-1);color:var(--mc-text-0)}
.bt .bx-line button[aria-pressed=true]{color:white;background:#115f64}
.bt .bx-compare{padding:10px 16px;border:1px solid #6b9f9e66;border-radius:12px;margin:12px 0;font-size:13px}
.bt .bx-compare table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.bt .bx-compare :is(td,th){border-bottom:1px solid #899dac40;text-align:right;padding:6px;min-width:120px;max-width:250px;white-space:normal}
.bt .bx-compare th:first-child{text-align:left;position:sticky;left:0;background:var(--mc-bg-1)}
.bt .bx-compare tbody tr:nth-child(11){background:#13998a17;font-weight:700}
.bt .bx-themes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(158px,100%),1fr));gap:8px;margin:10px 0 16px}
.bt .bx-themes button{display:grid;gap:5px;text-align:left;background:var(--mc-bg-1);color:var(--mc-text-0);border-radius:10px;border:1px solid #909dab50;padding:10px;font-size:13px}
.bt .bx-themes button[aria-pressed=true],.bt .bx-themes button:hover{border-color:#12867d;box-shadow:inset 0 0 0 1px #12867d}
.bt .bx-themes span{height:5px;display:flex;background:#8597a633;border-radius:5px;overflow:hidden}
.bt .bx-themes small{color:var(--mc-text-2)}
.bt .bt-g:focus-visible{outline:2px solid #148378;outline-offset:-3px}
.bt .bx-line button:disabled{opacity:.55}.bt .bx-line .bx-back{background:#115f64;color:#fff;font-weight:600;padding:8px 14px}
@media(max-width:600px){.bt .bx-themes{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;

function List({ d: full, m }: { d: BetsAnswer; m: BetMarket }) {
  // owner, 30 Dec 2026: only shares above their 200-day EMA; the rest stays one click away and pinned or linked names are always found
  const [line,setLine]=useKept<'above'|'all'>('mc:kept:bets:ema200','above',v=>v==='above'||v==='all');
  const stage=useStageTwo(m,'bets');
  const staged=useMemo(()=>stageBets(full,stage),[full,stage]);
  const over=useMemo(()=>staged.bets.filter(above200),[staged]);
  const d=useMemo(()=>line==='all'?staged:{...staged,bets:over},[staged,over,line]);
  const [show, setShow] = useKept<Show>('mc:kept:bets:show', 'all'), [q, setQ] = useState(''), [open, setOpen] = useState<string | null>(null), [more, setMore] = useState<Record<string, number>>({}), own = useOwn(m);
  const [quality,setQuality]=useState('');
  const qualityMap=useMemo(()=>new Map(full.bets.map(b=>[b.t,qualityOf(b,m)])),[full,m]);
  const [lens,setLens]=useState<string[]>([]),[metric,setMetric]=useState(''),[section,setSection]=useState(''),[classic,setClassic]=useState(false);
  const {pin,pins,error}=useReviewPins(m);
  const [pinned,onlyPins]=useState(false);
  const totals=useMemo(()=>summary(d.bets.map(b=>withMarks(b,own.own[m+":"+b.t])),m),[d,m,own.own]);
  const cards:[string,string,number,string][]=[
    ['ready','Buy signal',totals.ready,'must-haves and chart met'],
    ['close','Closest to an entry',totals.close,totals.signals+' with a signal today'],
    ['cat','With a catalyst',totals.cat,'of '+d.bets.length+' listed'],
    ['checked','Companies checked',d.scored,'see who is in and who is out']
  ];
  const bySymbol=useMemo(()=>new Map(full.bets.map(b=>[b.t,b])),[full]);
  const lookup=useMemo(()=>new Map(full.bets.map(b=>[b.t,[b.t,b.n,b.theme,b.ind,...b.cats.map(c=>c.t)].join(' ').toLowerCase()])),[full]);
  const absent=pins.filter(t=>!bySymbol.has(t));
  const shownPins=pins.filter(t=>bySymbol.has(t)&&stage.pass(t,m)).length;

  const [review,report]=useState<Overall|null>(null);
  const leads=useMemo(()=>{
    const map=new Map<string,Overall['best'][number]>();
    if(review&&sameList(review,full)&&review.market===m)for(const item of review.best){
      if(item.quote?.text&&bySymbol.get(item.t)?.cats.length===0)map.set(item.t,item);
    }
    return map;
  },[review,full,m,bySymbol]);
  const lenses=useMemo<[string,(b:Bet)=>boolean][]>(()=>[
    ['Found by the AI only',b=>leads.has(b.t)],['Stop too far away',b=>!!riskBlock(b.ch)],['Large catalyst',b=>b.qs[1].s==='yes'],['Catalyst open or small',b=>b.qs[1].s==='part'],['No event found',b=>!b.cats.length&&b.read],['No event, papers missing',b=>!b.cats.length&&!b.read],
    ['New plant on file',b=>projectsOf(b).length>0],['Plant delayed',b=>projectStats(b).delayed>0],['Profit is cash, return 18%+',b=>(b.fig.cash??-1)>=0.8&&(b.fig.roce??-1)>=18],
    ['3x even if the P/E falls to 25',b=>(stressedMultiple(b)??0)>=3],['One-time gain in the profit',b=>!!b.fig.once],['Papers not read yet',b=>!b.read]
  ],[leads]);
  const [theme,setTheme]=useState(''),[order,setOrder]=useState('default'),[picks,setPicks]=useState<string[]>([]);
  const [linked,setLinked]=useState('');
  const [detailStarted,setDetailStarted]=useState(false);
  useEffect(()=>{const timer=setTimeout(()=>{if(new URLSearchParams(location.search).get('pinned')==='1'){onlyPins(true);setShow('all')}const t=new URLSearchParams(location.search).get('symbol')?.trim().toUpperCase();if(t){setLinked(t);setOpen(t)}},0);return ()=>clearTimeout(timer)},[setShow]);
  const st=chanceStudy(m), s=q.trim().toLowerCase();
  const themes=useMemo(()=>{
    const map=new Map<string, {count:number;pass:number;cat:number}>();
    for(const b of d.bets){const key=b.theme||b.ind;if(!key)continue;
      const v=map.get(key)??{count:0,pass:0,cat:0};v.count++;if(b.co==='pass')v.pass++;if(b.cats.length)v.cat++;map.set(key,v)}
    return [...map.entries()].sort((a,b)=>b[1].count-a[1].count||a[0].localeCompare(b[0]));
  },[d]);
  const baseRows=useMemo(()=>{
    const matchesQuality=(b:Bet)=>{
      const q=qualityMap.get(b.t);
      return !quality || (q && (quality==='pass'?q.pass:quality==='core'?q.core:quality==='growth'?q.runway:quality==='risks'?q.failed.length>0:q.missing.length>0));
    };
    const out=(linked?full.bets:pinned?staged.bets:d.bets).map(b=>withMarks(b,own.own[m+":"+b.t])).filter(b=>linked?b.t.toUpperCase()===linked:
      matchesQuality(b) && (!metric||(metric==='cat'?b.cats.length>0:metric==='close'?['signal','near'].includes(lane(b,m)):metric==='ready'?lane(b,m)==='ready':true))&&(!pinned||pins.includes(b.t))&&(!theme||(b.theme||b.ind)===theme)&&(!s||lookup.get(b.t)?.includes(s))
      && (show==='all'||(show==='cat'?b.cats.length>0:show==='pass'?b.co==='pass':show==='up'?b.ch?.trend==='yes':show==='early'?b.stage===3||b.stage===4:nearPivot(b.ch?.setup,b.ch?.toPivot))));
    const value=(b:Bet)=>order==='sales'?b.fig.sales:order==='roce'?b.fig.roce:order==='cash'?b.fig.cash:order==='peg'?qualityMap.get(b.t)?.peg:order==='stress'?stressedMultiple(b):order==='risk'?b.ch?.entry?.risk:order==='yes'?b.yes:null;
    if(order!=='default')out.sort((a,b)=>{const x=value(a),y=value(b);return x==null?(y==null?0:1):y==null?-1:order==='risk'||order==='peg'?x-y:y-x});
    return out;
  },[d,full,staged,m,own.own,linked,metric,pinned,pins,theme,s,lookup,show,order,qualityMap,quality]);
  const {scoped,counts,groups}=useMemo(()=>{
    const active=lenses.filter(([k])=>lens.includes(k));
    const scoped=active.length?baseRows.filter(b=>active.every(([,fn])=>fn(b))):baseRows;
    const counts=lenses.map(([,fn])=>scoped.filter(fn).length);
    return {scoped,counts,groups:partition(scoped,m)};
  },[baseRows,lens,lenses,m]);
  const rows=section?groups[section]:scoped;
  const ordered=useMemo(()=>GROUPS.filter(g=>!section||section===g.id).flatMap(g=>groups[g.id]),[groups,section]);
  useAskScope(m,ordered,open&&ordered.some(b=>b.t===open)?open:undefined,metric==='checked'?null:{
    label:['Multibagger Bets',linked,pinned?'Pinned':'',section,metric,theme,s,show,quality,...lens,order,!linked&&stage.enabled?'Stage 2 only':'',!linked&&!pinned&&line==='above'?'Above 200 EMA':''].filter(Boolean).join(' · '),
    asOf:full.at
  });
  const clear=()=>{setQuality('');setMetric('');setSection('');onlyPins(false);setLens([]);setQ('');setShow('all');setTheme('');setLinked('');setOrder('default');setOpen(null);setMore({});window.history.replaceState(window.history.state,'','/bets?market='+m)};
  const focus=ordered.slice(0,3).map(b=>({...betFocus(b,m), onClick:()=>{
    setOpen(b.t);
    requestAnimationFrame(()=>document.getElementById('bet-row-'+b.t)?.scrollIntoView({block:'start'}));
  }}));
  const readyCount=ordered.filter(b=>lane(b,m)==='ready').length;
  const chosen=picks.filter(t=>t===linked||stage.pass(t,m)).map(t=>bySymbol.get(t)).filter((b):b is Bet=>!!b).map(b=>withMarks(b,own.of(b.t)));
  const toggle=(t:string)=>setPicks(chosen.some(b=>b.t===t)?chosen.filter(b=>b.t!==t).map(b=>b.t):[...chosen.map(b=>b.t),t].slice(0,3));
  return <>
    <style>{BX+evidenceCSS}</style>
    {full.v!==BETS_V&&<p role="status">Earlier snapshot · waiting for updated checks. Some ratios and risk flags may be incomplete.</p>}
    <div className="bx-line" role="group" aria-label="Company trend filters">
      <StageTwoControl gate={stage}/>
      {metric!=='checked'&&<label style={{cursor:'pointer',fontWeight:700}}><input type="checkbox" checked={line==='above'} onChange={e=>setLine(e.target.checked?'above':'all')}/> Above 200 EMA</label>}
      <span className="sm mut" role="status">{linked?'Direct links show company evidence regardless of trend filters.':stage.loading?'Checking weekly stages…':stage.failed?'Weekly stages unavailable. Retry above or clear Stage 2.':metric==='checked'?'Coverage includes all outcomes before the EMA filter.':pinned?shownPins+' matching pins · pins bypass the EMA filter.':d.bets.length+' of '+full.bets.length+' listed companies match the trend filters.'}</span>
    </div>
    {metric!=='checked'&&<DecisionStrip title="First checks" scope={readyCount+' pass company and entry checks · '+ordered.length+' shown · '+(full.session||full.at.slice(0,10))}
      cards={focus} empty={stage.loading?'Checking weekly stages…':'No matching setups. Review the current filters.'}/>}
    {stage.enabled&&<p className="sm mut">Saved reviews and AI reports cover the original full list. Stage 2 filters the live research list and checked companies.</p>}
    <ReviewDirectory market={m}/>
    {linked&&!rows.length&&<OutsideListReviews key={m+linked} market={m} ticker={linked}/>}
    <ReviewBoundary label="AI review of the list"><OverallReview report={report} key={m+d.at} d={full} m={m} select={t=>{clear();setLinked(t);setOpen(t);setClassic(false);setTimeout(()=>document.querySelector('.rb-tbl')?.scrollIntoView({block:'start',behavior:'smooth'}),60)}}/></ReviewBoundary>
    <details className="bx-each" onToggle={e=>{if(e.currentTarget.open)setDetailStarted(true)}}><summary>Detailed AI review · all {full.bets.length} listed companies</summary>{detailStarted&&<ReviewBoundary label="AI review" key={m+d.at}><AIReview market={m} at={d.at} count={full.bets.length} open={t=>{clear();setLinked(t);setOpen(t);requestAnimationFrame(()=>document.querySelector(".rb-tbl")?.scrollIntoView())}}/></ReviewBoundary>}</details>
    <div className="eb-kpis" role="group" aria-label="Screen totals">
      {cards.map(([id,label,value,caption])=><button type="button" key={id} aria-pressed={metric===id} onClick={()=>{clear();setMetric(metric===id?'':id)}}>
        <small>{label} ↗</small><strong>{value.toLocaleString('en-US')}</strong><span>{caption}</span>
      </button>)}
    </div>
    {metric&&<div className="bx-line" role="status"><strong>{cards.find(c=>c[0]===metric)?.[1]}</strong>
      {metric==='ready'&&!totals.ready?'No company meets the four must-haves and all three chart checks today.':metric==='close'?'Failed breakouts are left out.':metric==='cat'?'Small and planned events are included. Look at the date and the source.':metric==='checked'?'Search the companies below.':'All seven checks are met.'}
      <button onClick={clear}>Show all listed</button></div>}
    {metric==='checked'?<CheckedCompanies d={staged} stageOnly={stage.enabled} select={t=>{clear();setLinked(t);setOpen(t);setClassic(false)}}/>:<>

    {error&&<p role="alert">Browser storage unavailable. Pins could not be saved.</p>}
    {!linked&&<><div className="eb-lanes" role="group" aria-label="Review stage">
      <button aria-pressed={!section} onClick={()=>setSection('')}>All results<b>{scoped.length}</b></button>
      {GROUPS.filter(g=>section===g.id||groups[g.id].length>0).map(g=><button key={g.id} data-lane={g.id} title={g.what} aria-pressed={section===g.id} onClick={()=>setSection(section===g.id?'':g.id)}>{g.name}<b>{groups[g.id].length}</b></button>)}</div>
    <div className="bx-line"><button aria-pressed={!classic} onClick={()=>setClassic(false)}>Evidence</button><button aria-pressed={classic} onClick={()=>setClassic(true)}>With chances</button>
    <button aria-pressed={pinned} onClick={()=>{onlyPins(!pinned);setSection('')}}>★ Pinned · {stage.enabled?shownPins+' of '+pins.length:pins.length}</button>
    </div>
    {pinned&&absent.length>0&&<div className="bx-line">Not on today’s list: {absent.map(t=><a key={t} href={'/command-center?market='+m+'&symbol='+encodeURIComponent(t)}>{t} ↗</a>)}</div>}</>}{own.failed&&<p role="alert">Browser storage unavailable. Copy your latest edits before continuing.</p>}
    {linked?<div className="bx-line"><strong>{linked} · {rows.length?'Company evidence':'Not on today’s list'}</strong><button className="bx-back" onClick={clear}>← Back to all {d.bets.length} companies</button></div>:<>
    <details><summary style={{cursor:"pointer"}}>Themes · {theme||themes.length+" groups"}</summary><div className="bx-line"><span className="sm mut">The bar shows how many of the listed companies meet all must-haves.</span>
      <select aria-label="Theme or industry" value={theme} onChange={e=>setTheme(e.target.value)}><option value="">All themes and industries</option>{themes.map(([k,v])=><option key={k} value={k}>{k} ({v.count})</option>)}</select></div>
    <div className="bx-themes">{themes.slice(0,6).map(([k,v])=><button key={k} aria-pressed={theme===k} onClick={()=>setTheme(theme===k?'':k)}><strong>{k}</strong>
      <span><i style={{width:100*v.pass/v.count+'%',background:'#13877d'}}/></span><small>{v.pass} of {v.count} meet the must-haves, {v.cat} with a catalyst</small></button>)}</div></details>
    <div className="bx-line">
      <strong>Quality screen</strong>
      <select aria-label="Quality screen" value={quality} onChange={e=>{setSection('');setQuality(e.target.value)}}>
        <option value="">All listed companies</option><option value="core">Returns, debt and cash pass</option>
        <option value="growth">Sales and EPS growth pass</option><option value="pass">All quality checks pass</option>
        <option value="risks">Risk flags</option><option value="missing">Missing inputs</option>
      </select>
      <small>Stock screener · {full.dataAt||'Source time unavailable'} · built {full.at}</small>
    </div>
    <details><summary>Thresholds and missing data</summary>
      <p>Separate from the ten answers. Core checks require ROCE ≥ 18%, ROE ≥ 15%, debt/equity below 0.75× and three-year CFO/PAT ≥ 0.8×. Trailing sales and EPS must grow ≥ 15% and ≥ 20%. Trailing PEG must be ≤ 1.5. Average turnover over 20 sessions must reach {m==='IN'?'₹1 Cr':'$1M'} per day.</p>
      {m==='IN'&&<p>Promoter stake ≥ 40% and confirmed zero pledge. The provider typically flags only positive pledges. An absent flag stays unknown and cannot pass the full screen.</p>}
    </details>
    <div className="bx-line"><input style={{minWidth:0,flex:"1 1 190px",padding:8,borderRadius:7,border:"1px solid #879cab66"}} type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Company, industry, catalyst" aria-label="Find a company"/>
      <select value={show} onChange={e=>setShow(e.target.value as Show)} aria-label="Which companies">{SHOWS.map(([id,t])=><option key={id} value={id}>{t}</option>)}</select>
      <select aria-label="Sort within each group" value={order} onChange={e=>setOrder(e.target.value)}>{[['default','Site order'],['yes','Most yes answers'],['sales','Sales growth'],['roce','Return on capital'],['cash','Profit that becomes cash'],['stress','Five years, P/E falls to 25'],['peg','Lowest trailing PEG'],['risk','Nearest stop']].map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
      <button onClick={clear}>Reset filters</button><span role="status">{rows.length} of {pinned?shownPins:d.bets.length} shown</span></div>
    <div className="bx-line" role="group" aria-label="Operating and valuation filters">{lenses.map(([k],i)=>(counts[i]>0||lens.includes(k))&&<button key={k} aria-pressed={lens.includes(k)} onClick={()=>{setSection('');setLens(a=>a.includes(k)?a.filter(x=>x!==k):[...a,k])}}>{k} · {counts[i]}</button>)}</div></>}
    <div className="bx-line"><select aria-label="Add company to comparison" value="" disabled={chosen.length>=3} onChange={e=>toggle(e.target.value)}><option value="" disabled>{chosen.length===3?'Comparison full':'Compare up to 3 companies'}</option>{rows.filter(b=>!picks.includes(b.t)).map(b=><option value={b.t} key={b.t}>{b.t} · {b.n}</option>)}</select>
    {open&&rows.some(b=>b.t===open)&&<button disabled={chosen.length>=3&&!picks.includes(open)} onClick={()=>toggle(open)}>{picks.includes(open)?'Remove':'Compare'} {open}</button>}</div>
    {rows.length>0&&<button type="button" className="rb-b" onClick={()=>{
      const list=ordered.map(b=>b.t);
      void openChartList(m,list,open&&list.includes(open)?open:list[0],'Multibagger Bets');
    }}>Command Center charts ({rows.length})</button>}
    <CompoundingDesk rows={ordered} market={m} at={full.dataAt||full.at} focus={open}/>
    {chosen.length>0&&<Comparison m={m} items={chosen} remove={toggle}/>}
    {!rows.length&&!linked&&!stage.loading&&!stage.failed&&<p>No companies match these filters. Check trend filters and list settings.</p>}
    {!classic&&<p className="mut sm">The four must-haves are growth, trust, cash and the 3x test. The five-year figure is arithmetic, not a forecast. A dash means that we do not have the figure.</p>}
    {classic && st && <p className="sm bt-exp"><b>Chance</b> is how often a share in the same chart position gave an entry signal within 20 trading days, measured on {st.shares} companies since 2023 (usual: {st.all20}%). It is not the chance of a profit: {st.after['60'].up}% of those entries were higher after 60 days, against {st.after['60'].upAll}% of all shares. The chart gives a price and a stop, the company has to earn the gain.</p>}
    <div className="bt-leg"><span>Ten answers per company: {QUESTIONS.slice(0, 7).map((x) => x.short).join(', ')} | {QUESTIONS.slice(7).map((x) => x.short).join(', ')}.</span><span className="bt-s"><i data-s="yes">✓</i>yes <i data-s="part">~</i>partly <i data-s="no">✕</i>no <i data-s="?">?</i>not known</span></div>
    <div className="rb-tbl">
      {classic&&<div className="bt-g rb-hd"><span>Company</span><span>Chance, 20 days</span><span>Chart now</span><span>Catalyst</span><span>Company answers, chart answers</span><span className="c2">Sales</span><span className="c2">Profit a share</span></div>}
      {GROUPS.map((g) => { if(section&&section!==g.id)return null;const list = groups[g.id], n = more[g.id] ?? (g.id === 'study' ? 25 : 40); if (!list.length && (g.id !== 'ready' || section || pinned || linked || quality || lens.length || metric || theme || s || show !== 'all')) return null; return <section key={g.id} aria-label={g.name}>
        <div className="rb-sec"><b>{g.name}</b><span className="num">{list.length}</span><span className="mut sm">{g.what}</span></div>
        {!list.length && <div className="bt-empty">{s || show !== 'all' ? 'None with this filter.' : 'None today. That is normal: in the test all rules met on only 20 of 2,890 breakouts.'}</div>}
        {list.slice(0, n).map((b) => { const k = own.of(b.t); if(!classic){const expand=()=>setOpen(open===b.t?null:b.t);return <ReviewBoundary key={b.t} label={b.t}><div id={'bet-row-'+b.t} data-testid={b.t===ordered[0]?.t?'first-bet':undefined}>
          <EvidenceRow lead={leads.get(b.t)} b={b} m={m} open={open===b.t} expand={expand} pinned={pins.includes(b.t)} pin={()=>pin(b.t)} chosen={picks.includes(b.t)} full={chosen.length>=3} toggle={()=>toggle(b.t)}/>
          <QualityLine b={b} m={m}/>
          {open===b.t&&<Detail asOf={full.dataAt||full.at} b={b} m={m} own={k} save={f=>own.save(b.t,f)} onClose={expand}/>}</div></ReviewBoundary>}
        return <ReviewBoundary key={b.t} label={b.t}><div id={'bet-row-'+b.t}><Row asOf={full.dataAt||full.at} b={b} m={m} own={k} save={(f) => own.save(b.t, f)} open={open === b.t} onOpen={() => setOpen(open === b.t ? null : b.t)} /></div></ReviewBoundary>; })}
        {list.length > n && <button className="rb-more" onClick={() => setMore({ ...more, [g.id]: n + 50 })}>Show {Math.min(50, list.length - n)} more</button>}
      </section>; })}
    </div></>}
  </>;
}

export default function BetsBoard() {
  const [m, setM] = useState<BetMarket>('IN'), [view, setView] = useState<View>('list'), { data: d, err, load } = useBets(m);
  useEffect(() => { const t = setTimeout(() => { const p = new URLSearchParams(window.location.search); if (p.get('market') === 'US') setM('US'); const v = p.get('view'); if (v === 'proof' || v === 'rules') setView(v); }, 0); return () => clearTimeout(t); }, []);
  const go = (a: BetMarket, v: View) => { setM(a); setView(v); window.history.replaceState(window.history.state, '', `/bets?market=${a}${v === 'list' ? '' : `&view=${v}`}`); };
  return <div className="rb bt rb-page"><style>{RESULTS_CSS + BETS_CSS}</style>
    <div className="rb-top"><div><h1>Multibagger Bets</h1><p className="mut" style={{ margin: '4px 0 0', maxWidth: '78ch' }}>Your ten questions, asked of every small and mid cap: seven about the company, three about the chart.{d?.session ? ` Prices of ${day(d.session)}.` : ''}</p></div>
      <div className="rb-act">{(['IN', 'US'] as const).map((x) => <button key={x} className="rb-b" data-on={m === x ? '1' : '0'} aria-pressed={m === x} onClick={() => go(x, view)}>{x === 'IN' ? 'India' : 'USA'}</button>)}</div></div>
    <div className="rb-tabs" role="tablist">{([['list', 'The list'], ['proof', 'Did the rules work?'], ['rules', 'The rules']] as Array<[View, string]>).map(([id, t]) => <button key={id} role="tab" aria-selected={view === id} onClick={() => go(m, id)}>{t}</button>)}</div>
    {view === 'proof' ? <ReviewBoundary label="Study"><BetsProof m={m} /></ReviewBoundary> : view === 'rules' ? <BetsRules /> : d ? <>{err && <div role="alert">Refresh failed. Showing the last loaded session. <button className="rb-b" onClick={()=>load()}>Retry</button></div>}<List key={m} d={d} m={m} />
      <p className="sm mut" style={{ margin: '12px 0 0', maxWidth: '90ch' }}>{d.thin.toLocaleString('en-US')} more companies have no answer that is no, but too little is known to list them. Banks and lenders are left out: these figures do not fit them.{d.failed.length ? ` Not read this time: ${d.failed.join(', ')}.` : ''}{d.docs && d.docs.read < d.docs.of ? ` The own papers of ${d.docs.read} of ${d.docs.of} listed companies are read so far; the rest follows in the next runs.` : ''} Updated after each session.</p></>
      : <div className="rb-card" role={err?'alert':'status'}><p>{err ? err : 'Reading the list…'}</p>{!err&&[1,2,3].map(i=><div key={i} style={{height:44,background:'var(--mc-bg-1)',borderRadius:6,marginTop:8}}/>)}{err && <button className="rb-b" onClick={() => void load()}>Try again</button>}</div>}
  </div>;
}
export type { Group, QId };
