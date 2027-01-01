'use client';
// zzz1483 — everything that arrives by itself, on one page: automatic price alerts, the two daily messages, and one choice per topic.
import { useEffect, useState } from 'react';
import { filterText } from '@/lib/command-center/support-summary';
import type { IpoDigest } from '@/lib/command-center/ipo-email';
import { ipoWinnerHref } from '@/lib/screener/ipo-winner-route';
import type { SupportDigest } from '@/lib/command-center/support-digest';
import type { supportStatus } from '@/lib/command-center/support-job';
import NavLink from '@/components/NavLink';
import { KIND_WORD, TOPICS, howOf, kindOf, type AutoKind, type AutoSettings, type How } from '@/lib/autopilot';
const API = '/api/v1/autopilot';
const say = async (body: unknown) => fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(280_000) }).then((r) => r.json()).catch(() => null) as Promise<any>;
const HOW: Record<How, string> = { now: 'At once', digest: 'In the daily message', never: 'Never' };
const box = { border: '1px solid var(--mc-border-1, #d5dbe5)', borderRadius: 12, padding: '14px 16px', background: 'var(--mc-bg-1, transparent)' } as const, dim = { color: 'var(--mc-text-3, #5b6675)', fontSize: 14 } as const;
const btn = { padding: '8px 14px', borderRadius: 8, border: '1px solid var(--mc-border-1, #c5cddb)', background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer' } as const;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'not yet');
const Sw = ({ s,save,k, t, d }: { s:AutoSettings;save:(s:AutoSettings)=>Promise<void>;k: 'alerts' | 'morning' | 'evening' | 'quiet' | 'weekend'; t: string; d: string }) => (
    <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '9px 0', cursor: 'pointer' }}><input type="checkbox" checked={s[k]} onChange={(e) => void save({ ...s, [k]: e.target.checked })} style={{ width: 20, height: 20, marginTop: 2, flex: 'none' }} /><span><b style={{ fontSize: 15 }}>{t}</b><br /><span style={dim}>{d}</span></span></label>
  );
export default function AutoPanel() {
  const [inactive,flag]=useState<number|null>(null);
  const [s, setS] = useState<AutoSettings | null>(null), [last, setLast] = useState<any>(null), [counts, setCounts] = useState<Record<string, number> | null>(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const load = async () => {
    const [j, a] = await Promise.all([fetch(API, { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).catch(() => null), fetch('/api/v1/price-alerts', { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).catch(() => null)]);
    if (j?.ok) { setS(j.settings); setLast(j.last); } else setMsg('The settings could not be read. Reload the page in a moment.');
    if (Array.isArray(a?.alerts)) { flag(a.alerts.filter((x:any)=>kindOf(String(x.id))&&(x.status!=='active'||(x.expiresAt&&Date.parse(x.expiresAt)<=Date.now()))).length); const c: Record<string, number> = {}; for (const x of a.alerts) { const k = kindOf(String(x.id)); if (k) c[k] = (c[k] || 0) + 1; } setCounts(c); }
  };
  useEffect(() => { const task = window.setTimeout(load, 0); return () => window.clearTimeout(task); }, []);
  const save = async (n: AutoSettings) => { const was = s; setS(n); setMsg('Saving…'); const j = await say({ action: 'settings', settings: n }); if (j?.ok) { setS(j.settings); setMsg('Saved.'); } else { setS(was); setMsg('Not saved, try again.'); } };
  const run = async (back = false) => { setBusy(true); setMsg('Working. This takes one to three minutes; you can leave the page.'); if (back) await say({ action: 'back' }); const j = await say({ action: 'run' }); await load(); setBusy(false); setMsg(j?.ok ? 'Done. All lines are up to date.' : j ? `Done with gaps: ${j.error || 'one market could not be read'}.` : 'No answer yet. The run goes on at the server; look again in a few minutes.'); };
  if (!s) return <div style={{ padding: 20, fontSize: 15 }}>{msg || 'Loading…'}</div>;
  const kinds: AutoKind[] = ['sell', 'wait', 'back', 'fall'], gaps = [...(last?.IN?.gaps || []), ...(last?.US?.gaps || [])];
  return (
    <div style={{ padding: '4px 20px 30px', display: 'grid', gap: 14, maxWidth: 1100 }} data-testid="auto-panel">
      <div role="status" style={{ minHeight: 20, fontSize: 14, fontWeight: 700 }}>{msg}</div>
      <section style={box}>
        <h2 style={{ fontSize: 18, margin: 0 }}>Price alerts that set themselves</h2>
        {inactive!=null&&<p data-risk="auto">{inactive} automatic rules inactive or expired at the last read. <NavLink href="/alerts-center?view=price">Check India downside coverage and rule overlaps</NavLink></p>}
        <Sw s={s} save={save} k="alerts" t="Keep price alerts for me" d="Every holding gets an alert at the line its sell rule watches and for a fall of 9% or more in a day. Names on your watchlist get one at the planned price after a result. Sold names get one when they are back over their line. The lines move with the rule, twice a day." />
        <p style={{ ...dim, margin: '4px 0 10px' }}>{counts ? kinds.filter((k) => counts[k]).map((k) => `${KIND_WORD[k]}: ${counts[k]}`).join(' · ') || 'None set yet. The first run makes them.' : 'Number of alerts not read.'} <br />Last run: India {when(last?.IN?.at)}, USA {when(last?.US?.at)} (Kassel time).{gaps.length ? ` Gaps: ${gaps.join(', ')}.` : ''}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button type="button" style={btn} disabled={busy} onClick={() => void run()}>{busy ? 'Working…' : 'Update now'}</button><button type="button" style={btn} disabled={busy} title="Automatic alerts you deleted by hand stay away until you press this" onClick={() => void run(true)}>Bring back the ones I deleted</button></div>
      </section>
      <section style={box}>
        <h2 style={{ fontSize: 18, margin: 0 }}>Two daily messages</h2>
        <Sw s={s} save={save} k="morning" t="Morning message, 07:30 Kassel time, Monday to Friday" d="What to do today, results of your companies, alerts of the night and the reports you chose below." />
        <Sw s={s} save={save} k="evening" t="Evening message, 22:15 Kassel time, Monday to Friday" d="What changed during the day, big moves in your book, trades noted in your logbook." />
        <Sw s={s} save={save} k="quiet" t="Quiet at night, 23:00 to 07:00" d="Reports wait for the morning message. Phone notices arrive without sound. Price alerts are not held back." />
        <Sw s={s} save={save} k="weekend" t="Quiet on Saturday and Sunday" d="Reports wait for Monday morning." />
      </section>
      <ClosingMail kind="support" settings={s} save={save}/>
      <ClosingMail kind="ipo" settings={s} save={save}/>
      <Preview />
      <section style={box}>
        <h2 style={{ fontSize: 18, margin: '0 0 4px' }}>What reaches you, and how</h2>
        <p style={{ ...dim, margin: '0 0 6px' }}>If you switch off both daily messages, everything set to &quot;In the daily message&quot; comes at once instead, so nothing gets lost. Your own price alerts and warnings about broken jobs are not in this list.</p>
        {TOPICS.filter(t=>!t.id.startsWith('support-')&&!t.id.startsWith('ipo-')).map((t) => (
          <div key={t.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderTop: '1px solid var(--mc-border-1, #e3e8f0)' }}>
            <span style={{ flex: '1 1 300px' }}><b style={{ fontSize: 15 }}>{t.label}</b><br /><span style={dim}>{t.note}</span></span>
            <select aria-label={t.label} value={howOf(s, t.id)} onChange={(e) => void save({ ...s, topics: { ...s.topics, [t.id]: e.target.value as How } })} style={{ fontSize: 15, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--mc-border-1, #c5cddb)', background: 'var(--mc-bg-2, transparent)', color: 'inherit', minWidth: 190 }}>{t.can.map((h) => <option key={h} value={h}>{HOW[h]}</option>)}</select>
          </div>
        ))}
        <p style={{ ...dim, margin: '10px 0 0' }}>Phone notices need this device to be switched on once: <NavLink href="/alerts-center?view=price">Price alerts, &quot;Alerts on this phone&quot;</NavLink>.</p>
      </section>
    </div>
  );
}

function Preview() {
  const [m, setM] = useState<{ subject: string; text: string } | null | string>(null);
  const show = async (kind: 'morning' | 'evening') => { setM('Loading the message…'); const j = await fetch(`${API}?view=message&kind=${kind}`, { cache: 'no-store', signal: AbortSignal.timeout(90_000) }).then((r) => r.json()).catch(() => null); setM(!j?.ok ? 'The message could not be read just now. Try again in a moment.' : j.message || 'Nothing to say right now, so no message would be sent.'); };
  return (
    <section style={box}>
      <h2 style={{ fontSize: 18, margin: '0 0 8px' }}>How the message looks now</h2>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button type="button" style={btn} onClick={() => void show('morning')}>Show the morning message</button><button type="button" style={btn} onClick={() => void show('evening')}>Show the evening message</button></div>
      {typeof m === 'string' ? <p style={dim}>{m}</p> : m ? <><h3 style={{ fontSize: 15, margin: '12px 0 4px' }}>{m.subject}</h3><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit', fontSize: 14, lineHeight: 1.5, margin: 0, maxHeight: 480, overflowY: 'auto' }}>{m.text}</pre></> : null}
    </section>
  );
}

function ClosingMail({kind,settings,save}:{kind:'support'|'ipo';settings:AutoSettings;save:(s:AutoSettings)=>Promise<void>}) {
  const ipo=kind==='ipo', title=ipo?'Daily IPO VWAP emails':'Daily support emails';
  const [status,setStatus]=useState<Awaited<ReturnType<typeof supportStatus>> | null>(null);
  const [view,setView]=useState<{digest:SupportDigest|IpoDigest;saved:boolean}|null>(null);
  const [message,setMessage]=useState(''), [busy,setBusy]=useState(false);
  useEffect(()=>{
    const c=new AbortController();
    fetch(API+'?view='+kind,{cache:'no-store',signal:c.signal}).then(r=>r.json()).then(j=>{if(j.ok)setStatus(j);else setMessage('Email status unavailable.')}).catch(()=>{if(!c.signal.aborted)setMessage('Email status unavailable.')});
    return ()=>c.abort();
  },[kind]);
  const preview=async(m:'IN'|'US')=>{
    setBusy(true);setView(null);setMessage('Checking closing prices…');
    try{
      const j=await fetch(API+'?view='+kind+'&market='+m,{cache:'no-store',signal:AbortSignal.timeout(20000)}).then(r=>r.json());
      if (!j.ok || !j.digest?.fresh) throw Error();
      setView(j);setMessage('');
    }catch{setMessage('No verified closes available for this session yet.')}
    finally{setBusy(false)}
  };
  const labels={accepted:'Accepted by Resend',empty:'No matches',waiting:'Waiting for closing prices',queued:'Held for quiet hours',sending:'Awaiting confirmation',retry:'Retry pending',limit:'Email quota reached',blocked:'Delivery unconfirmed',off:'Switched off'};
  return <section style={{...box,minWidth:0}} aria-label={title}>
    <h2 style={{fontSize:18,margin:0}}>{title}</h2>
    <p style={dim}>{ipo?'Only new Command Center IPO VWAP reclaims at the close. Sorted by percentage above VWAP. No EMA, size or sales filter.':'50DMA and 200DMA support with saved Command Center filters. A stock can match both screens.'} One email per market when stocks qualify. Quiet hours and weekends apply.</p>
    {status&&!status.ready&&<p role="alert">Set up Resend with one owner address to receive these emails.</p>}
    {(['IN','US'] as const).map(m=>{
      const id=kind+'-'+m, on=howOf(settings,id)!=='never', item=status?.[m], r=item?.receipt, u=r?.usage;
      return <div key={id} style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',borderTop:'1px solid var(--mc-border-1)',padding:'12px 0'}}>
        <div style={{flex:'1 1 270px'}}>
          <label><input type="checkbox" disabled={busy} checked={on} onChange={async e=>{
            setBusy(true);try{await save({...settings,topics:{...settings.topics,[id]:e.target.checked?'now':'never'}})}finally{setBusy(false)}
          }}/> <b>{m==='IN'?'India':'US'} · {ipo?'New IPO VWAP reclaims':'50DMA and 200DMA support'}</b></label>
          {item&&<div style={dim}>{item.session} · {r?labels[r.state]:'No report yet'}{r&&ipo?' · '+r.unique+' new reclaims':r?' · '+r.unique+' unique · '+r.fifty+' at 50DMA · '+r.twoHundred+' at 200DMA':''}</div>}
          {u&&(u.dailyUsed!=null||u.monthlyUsed!=null)&&<div style={dim}>Account usage at last attempt{u.dailyUsed!=null?' · '+u.dailyUsed+' that day (UTC)':''}{u.monthlyUsed!=null?' · '+u.monthlyUsed+' that month':''}</div>}
        </div>
        <button type="button" disabled={busy} style={btn} onClick={()=>void preview(m)}>Preview {ipo?'IPO ':''}{m}</button>
      </div>
    })}
    {message&&<div role="status">{message}</div>}
    {view&&'reclaims' in view.digest&&<div role="region" aria-label="IPO VWAP email preview">
      <b>{view.digest.market} · {view.digest.session} · {view.digest.unique} new reclaims</b>
      <p style={dim}>{view.saved?'Saved report':'Closing screen'} · {view.digest.checked} of {view.digest.total} histories verified · % above IPO VWAP</p>
      <div style={{maxHeight:320,overflow:'auto'}}>
        {view.digest.reclaims.map(x=><div key={x.ticker} style={{padding:'5px 0'}}>
          <NavLink href={ipoWinnerHref(view.digest.market,x.ticker)}>{x.ticker}</NavLink> <b>+{x.pct.toFixed(2)}%</b>
        </div>)}
      </div>
      <NavLink href={ipoWinnerHref(view.digest.market)}>All 30-day winners ↗</NavLink>
    </div>}
    {view&&'scope' in view.digest&&<div aria-label="Support email preview" role="region">
      <b>{view.digest.market} · {view.digest.session} · {view.saved?'Saved report':'Closing screen'}</b>
      <p style={dim}>{view.digest.correction&&'Corrected report · '}{view.digest.unique} unique · {view.digest.fifty.length+view.digest.twoHundred.length-view.digest.unique} on both screens · {view.digest.fresh} of {view.digest.total} current closes</p>
      <p style={dim}>{filterText(view.digest.scope)}</p>
      <p style={dim}>Negative gaps closed below the simple average. The preview sends no email.</p>
      {([['50DMA',view.digest.fifty],['200DMA',view.digest.twoHundred]] as const).map(([label,list])=><details key={label} style={{marginTop:8}}>
        <summary style={{cursor:'pointer'}}>{label} support · {list.length}</summary>
        {!!list.length&&<div style={{maxHeight:320,overflow:'auto'}}><table style={{width:'100%',fontSize:14,textAlign:'right'}}><thead><tr><th>Stock</th><th>Close</th><th>{label}</th><th>Gap</th></tr></thead>
          <tbody>{list.map(x=><tr key={x.ticker}><td><NavLink href={'/command-center?market='+view.digest.market+'&symbol='+encodeURIComponent(x.ticker)}>{x.ticker}</NavLink></td><td>{x.price}</td><td>{x.average}</td><td>{x.gapPct.toFixed(2)}%</td></tr>)}</tbody></table></div>}
      </details>)}
    </div>}
  </section>;
}
