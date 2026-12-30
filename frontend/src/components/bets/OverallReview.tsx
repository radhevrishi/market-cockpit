'use client';
// zzz1503 — the AI review of the WHOLE list, on top of the page: the best names compared with each other, the main risk of each and what it waits for.
// The stored review costs nothing to open; a new one runs once after each trading day (switch below) or on a click.
import { useCallback, useEffect, useRef, useState } from 'react';
import {riskBlock} from '@/lib/bets-risk';
import { above200, levelsOf, signalNow, type BetMarket, type BetsAnswer } from '@/lib/bets';
import { catName, catWhen, newestOf, sizeWord } from '@/lib/bets-catalyst';
import { sameList, type Overall } from '@/lib/bets-overall';

interface Got { last: Overall | null; job: { state: string; error: string | null }; boardAt: string | null; maxUsd: number | null; companies: number | null; ready: boolean; auto?: boolean }
const day = (d: string) => new Date(d.length > 10 ? d : `${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: d.length > 10 ? 'Europe/Berlin' : 'UTC' });
const usd = (v: number) => (v < 0.01 ? 'under 1 cent' : `${Math.max(1, Math.round(v * 100))} cents`), atMost = (v: number) => `${Math.max(1, Math.ceil(v * 100))} cents`;
const CSS = `
.bx-each{margin:0 0 12px;font:14px/1.5 system-ui;color:var(--mc-text-0)}.bx-each>summary{cursor:pointer;color:var(--mc-text-2)}.bx-each input,.bx-each select{background:var(--mc-bg-2,var(--mc-bg-1));color:var(--mc-text-0);border:1px solid var(--mc-border,rgba(128,140,160,.35));border-radius:8px;padding:6px 8px}
.bt .ov{border:1px solid #13877d66;border-radius:12px;background:var(--mc-bg-1);padding:14px 16px;margin:12px 0;font:14px/1.5 system-ui;color:var(--mc-text-0)}
.ov-h{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:space-between}.ov-h h2{font-size:17px;margin:0}
.ov-l{margin:12px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));gap:12px}
.ov .ov-c{border:1px solid #90a9bb55;border-radius:10px;padding:12px;min-width:0;overflow-wrap:anywhere}
.ov-c h3{margin:0 0 6px;font-size:15px}.ov-c h3 button{all:unset;cursor:pointer;color:var(--mc-accent,#087470);font-weight:700}.ov-c h3 button:focus-visible{outline:2px solid #148378;outline-offset:2px}
.ov-c p{margin:0 0 6px}.ov-c blockquote{margin:0;border-left:3px solid #28978b;padding-left:9px;font-size:13px;color:var(--mc-text-2)}
.ov-new{font:600 11px system-ui;background:#d6f5eb;color:#096250;border-radius:5px;padding:2px 6px;margin-left:6px}
.ov-b{border-top:1px solid #90a9bb44;margin:8px 0;padding-top:8px}.ov details{margin-top:12px}.ov summary{cursor:pointer}.ov details li{margin:5px 0}`;

/** "return on capital was +24%" is a level, not a rise. */
const level = (t: string) => t.replace(/(return on capital (?:was|of) )\+/gi, '$1');
/** "FormFactor Inc. FormFactor Inc." */
const once = (n: string) => n.replace(/^(.{4,}?) \1$/, '$1');
export default function OverallReview({ d, m, select, report }: { report:(value:Overall|null)=>void; d: BetsAnswer; m: BetMarket; select: (t: string) => void }) {
  const [x, setX] = useState<Got | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), [busy2, setBusy2] = useState(false), live = useRef(true), url = `/api/v1/bets/overall?market=${m}`;
  const pending=useRef<AbortController|null>(null);
  const load = useCallback(async (replace=false) => {
    if(pending.current&&!replace)return;
    pending.current?.abort();
    const ctrl=new AbortController();pending.current=ctrl;
    try { const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.any([ctrl.signal,AbortSignal.timeout(30_000)]) }); if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'Sign in to see the AI review.' : 'The AI review could not be loaded.'); const j = await r.json(); if (live.current&&!ctrl.signal.aborted) { setX(j);report(j.last??null); setErr(null); } }
    catch (e) { if (live.current&&!ctrl.signal.aborted) setErr(e instanceof Error && /Sign in|could not/.test(e.message) ? e.message : 'The AI review could not be loaded.'); }
    finally{if(pending.current===ctrl)pending.current=null}
  }, [url,report]);
  useEffect(() => { live.current = true; const t = setTimeout(() => void load(), 0); return () => { live.current = false; pending.current?.abort(); clearTimeout(t); }; }, [load]);
  const running = x?.job.state === 'running';
  useEffect(() => { if (!running) return; const t = setInterval(() => void load(), 5000); return () => clearInterval(t); }, [running, load]);
  const run = async () => {
    setBusy(true); setErr(null);
    try { const r = await fetch('/api/v1/bets/overall', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ market: m, at: d.at, count:x?.companies }), signal: AbortSignal.timeout(30_000) }), j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'The review could not be started.'); await load(true); }
    catch (e) { if (live.current) setErr(e instanceof Error ? e.message : 'The review could not be started.'); }
    finally { if (live.current) setBusy(false); }
  };
  const auto = async () => {
    setBusy2(true); setErr(null);
    try { const r = await fetch('/api/v1/autopilot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'job-pause', name: m === 'US' ? 'bets-review-us' : 'bets-review-in', on: x?.auto !== false }), signal: AbortSignal.timeout(20_000) }), j = await r.json().catch(() => null); if (!r.ok || !j?.ok) throw new Error('off'); await load(); }
    catch { if (live.current) setErr('The switch could not be saved. Try again.'); }
    finally { if (live.current) setBusy2(false); }
  };
  const a = x?.last ?? null, fresh = sameList(a, d), by = new Map(d.bets.map((b) => [b.t, b])), n = x?.companies ?? d.bets.filter(b=>above200(b)&&b.co!=='fail').length, was = new Set(a?.was?.best ?? []);
  return <section className="ov" aria-label="AI shortlist · above 200-day EMA"><style>{CSS}</style>
    <div className="ov-h"><div><h2>AI shortlist · above 200-day EMA</h2><span className="mut sm">{a ? `${a.listed} eligible companies compared · ${a.deep} with source excerpts${a.session ? `, list of ${day(a.session)}` : ''}. ${a.below} below the EMA or without enough history.${a.usd != null ? ` Cost ${usd(a.usd)}.` : ''}${fresh ? '' : ' The list has changed since then.'}` : 'Compares companies above the 200-day EMA that pass the exclusion rules, names the strongest and says why, what can go wrong and what each waits for.'}</span></div>
      {running || busy ? <span role="status">Comparing {n} companies. This takes about a minute…</span> : x && !fresh && (n===0?<span>No eligible companies.</span>:x.ready ? <button className="rb-b" data-on="1" onClick={() => void run()}>{a ? 'Review today’s list' : `Compare all ${n} companies`}{x.maxUsd != null ? ` (estimate ${atMost(x.maxUsd)})` : ''}</button> : <span className="mut sm">No AI provider is set up.</span>)}</div>
    {x?.ready && x.auto !== undefined && <p className="mut sm" style={{ margin: '6px 0 0' }}>{x.auto ? `Runs by itself once after each ${m === 'US' ? 'US' : 'Indian'} trading day (about ${new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), m === 'US' ? 4 : 14, 30)).toLocaleTimeString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })} in Germany).` : 'The daily run is switched off.'} <button className="rb-b" disabled={busy2} onClick={() => void auto()}>{x.auto ? 'Switch off' : 'Switch on'}</button></p>}
    {(err || (x?.job.state === 'error' && !fresh)) && <p role="alert" className="dn" style={{ margin: '8px 0 0' }}>{err ?? x?.job.error} {err && !x && <button className="rb-b" onClick={() => void load()}>Try again</button>}</p>}
    {a && !fresh && <p role="status">Saved review from an older scan. Current levels are withheld until the new list is reviewed.</p>}
    {a && fresh && <div className="bx-line" style={{marginTop:10}}>{a.best.map((c,i)=>{
      const b=by.get(c.t);
      return <button className="rb-b" key={c.t} onClick={()=>select(c.t)}>{i+1} · {c.t} · {b&&riskBlock(b.ch)?'Risk blocked':b&&signalNow(b)?'Chart signal':'Watch'}</button>;
    })}</div>}
    {a && <>{a.overall && <p style={{ margin: '10px 0 0', maxWidth: '95ch' }}>{a.overall}</p>}
      <div className="ov-l">{a.best.map((c, i) => { const b = by.get(c.t), l = b && fresh ? levelsOf(b, m) : null, nw = b ? newestOf(b.cats) : null, told = nw && (!nw.amt || c.change.includes(nw.amt.replace(/[^\d.,]/g, ''))); return <div className="ov-c" key={c.t} data-ticker={c.t} data-market={m}>
        <h3>{i + 1}. <button onClick={() => select(c.t)}>{c.n}</button> <span className="mut sm">{c.t}</span>{a.was && !was.has(c.t) && <span className="ov-new">new</span>}</h3>
        {fresh&&b&&!b.cats.length&&c.quote&&<p><b>AI lead to verify</b> · No catalyst rule matched. Check the excerpt below.</p>}
        <p><b>What changes:</b> {level(c.change)}</p>{nw && !told && <p><b>Newest event on file:</b> {catWhen(nw)}, {[catName(nw).toLowerCase(), nw.amt, sizeWord(nw)].filter(Boolean).join(', ')}. {nw.t}.</p>}<p><b>Why this one:</b> {level(c.why)}</p><p><b>Main risk:</b> {level(c.risk)}</p>{c.notice?.map((x) => <p key={x}><b>⚠ Known notice:</b> {x}</p>)}{c.prove && <p><b>Check next:</b> {level(c.prove)}</p>}
        <div className="ov-b">{b && l ? <><p><b>{riskBlock(b.ch)?'Risk blocked':signalNow(b)?'Chart signal':'Watch only'}</b> ·  <span className={signalNow(b) ? 'up' : ''}>{l.buy.replace(/\.$/, '')}.</span></p>{l.stop && <p><b>Stop:</b> {l.stop}.</p>}<p><b>Thesis review:</b> {c.breaks && level(c.breaks)} Recheck on a close below the 200-day EMA{l.line ? ` (${l.line})` : ''}.</p>{b.core < 4 && <p className="mut sm">{b.core} of 4 must-haves are proven.</p>}</> : <p>{fresh?'No longer on today’s list.':'Historical review only.'}</p>}</div>
        {c.quote ? <blockquote>“{c.quote.text}” {c.quote.src}{c.quote.d ? `, ${day(c.quote.d)}` : ''}{c.quote.url && /^https?:\/\//i.test(c.quote.url) && <> <a href={c.quote.url} target="_blank" rel="noopener noreferrer">Source</a></>}</blockquote> : <blockquote>Based on the figures. No sentence of its own papers was given for this.</blockquote>}
      </div>; })}</div>
      {a.out.length > 0 && <details open><summary>Looked good, but not chosen ({a.out.length})</summary><ul>{a.out.map((c) => <li key={c.t}><button className="rb-b" onClick={()=>select(c.t)}>{once(c.n)} ({c.t})</button>: {c.why}</li>)}</ul></details>}
      <p className="mut sm" style={{ margin: '10px 0 0' }}>The order is a judgement of the AI, not tested on past prices and not advice to buy. Quotes are matched to excerpts. Numeric checks cannot verify every AI inference{a.dropped ? `; ${a.dropped} ${a.dropped === 1 ? 'part' : 'parts'} did not pass and ${a.dropped === 1 ? 'was' : 'were'} taken out` : ''}. Buy level and stop come from the site’s own chart rules.</p></>}
  </section>;
}
