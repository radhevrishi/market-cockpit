'use client';
// zzz1503 — the AI review of the WHOLE list, on top of the page: the best names compared with each other, the main risk of each and what it waits for.
// The stored review costs nothing to open; a new one runs once after each trading day (switch below) or on a click.
import { useResearchRefresh } from '@/components/research/useResearchRefresh';
import { useCallback, useEffect, useRef, useState } from 'react';
import { above200, glanceOf, levelsOf, type Bet, type BetMarket, type BetsAnswer, type Glance } from '@/lib/bets';
import { catName, catWhen, newestOf, sizeWord } from '@/lib/bets-catalyst';
import { OVERALL_V, sameList, type Best, type Overall } from '@/lib/bets-overall';

interface Got { last: Overall | null; job: { state: string; error: string | null }; boardAt: string | null; maxUsd: number | null; companies: number | null; ready: boolean; auto?: boolean }
const day = (d: string) => new Date(d.length > 10 ? d : `${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: d.length > 10 ? 'Europe/Berlin' : 'UTC' });
const usd = (v: number) => (v < 0.01 ? 'under 1 cent' : `${Math.max(1, Math.round(v * 100))} cents`), atMost = (v: number) => `${Math.max(1, Math.ceil(v * 100))} cents`;
const CSS = `
.bx-each{margin:0 0 12px;font:14px/1.5 system-ui;color:var(--mc-text-0)}.bx-each>summary{cursor:pointer;color:var(--mc-text-2)}.bx-each input,.bx-each select{background:var(--mc-bg-2,var(--mc-bg-1));color:var(--mc-text-0);border:1px solid var(--mc-border,rgba(128,140,160,.35));border-radius:8px;padding:6px 8px}
.bt .ov{border:1px solid #13877d66;border-radius:12px;background:var(--mc-bg-1);padding:14px 16px;margin:12px 0;font:14px/1.5 system-ui;color:var(--mc-text-0)}
.ov-h{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:space-between}.ov-h h2{font-size:17px;margin:0}
.ov table{width:100%;border-collapse:collapse;margin:12px 0 4px;font-size:14px;font-variant-numeric:tabular-nums}
.ov th{font-size:12px;font-weight:600;text-align:left;color:var(--mc-text-2);padding:6px 10px;border-bottom:1px solid #90a9bb66;white-space:nowrap}
.ov td{padding:9px 10px;border-bottom:1px solid #90a9bb33;vertical-align:top}.ov :is(th,td).r{text-align:right;white-space:nowrap}
.ov tbody tr{cursor:pointer}.ov tbody tr:hover{background:#13998a12}
.ov-n{all:unset;cursor:pointer;font-weight:700;color:var(--mc-accent,#087470)}.ov-n:focus-visible{outline:2px solid #148378;outline-offset:2px}
.ov-t{display:inline-block;font:600 12px/1.3 system-ui;border-radius:6px;padding:3px 8px;background:#64748b22;color:var(--mc-text-0);white-space:nowrap}
.ov-t[data-s=signal]{background:#0f8a5f;color:#fff}.ov-t[data-s=level]{background:#d6f5eb;color:#075a49}.ov-t[data-s=test]{background:#fdeec8;color:#6b4700}.ov-t[data-s=wide]{background:#fbdfdc;color:#8b1f16}.ov-t[data-s=weak]{background:#fdeec8;color:#6b4700}.ov-t[data-s=new]{background:#dbeafe;color:#1e40af}
.ov-l{margin:10px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr));gap:12px;align-items:start}
.ov .ov-c{border:1px solid #90a9bb55;border-radius:12px;padding:14px;min-width:0;overflow-wrap:anywhere;scroll-margin-top:90px}.ov-c[data-weak="1"]{border-style:dashed}
.ov-top{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;margin-bottom:8px}.ov-top h3{margin:0 auto 0 0;font-size:16px}
.ov-f{display:grid;grid-template-columns:96px minmax(0,1fr);gap:6px 10px;margin:0}.ov-f dt{color:var(--mc-text-2);font-size:13px;padding-top:1px}.ov-f dd{margin:0}
.ov-w{margin:0 0 10px;padding:8px 10px;border-radius:8px;background:#fdeec8;color:#5c3d00}.ov-w[data-k=bad]{background:#fbdfdc;color:#7c1a12}
.ov-p{display:flex;flex-wrap:wrap;gap:4px 18px;margin:10px 0 0;padding-top:10px;border-top:1px solid #90a9bb44;font-variant-numeric:tabular-nums}
.ov blockquote{margin:8px 0 0;border-left:3px solid #28978b;padding-left:9px;font-size:13px;color:var(--mc-text-2)}
.ov h3.ov-s{font-size:15px;margin:18px 0 0}.ov details{margin-top:10px}.ov summary{cursor:pointer;color:var(--mc-accent,#087470)}.ov details li{margin:5px 0}.ov details p{margin:6px 0}
@media(max-width:700px){.bt .ov{padding:12px}.ov thead{display:none}.ov table,.ov tbody{display:block}.ov tbody tr{display:flex;flex-wrap:wrap;gap:3px 14px;align-items:baseline;padding:10px 0 10px 24px;border-bottom:1px solid #90a9bb44;position:relative}.ov tbody td{border:0;padding:0!important;min-height:0;height:auto}.ov tbody td:first-child{position:absolute;left:0;top:11px}.ov tbody td:nth-child(2){flex:1 1 150px}.ov .ov-n{min-height:0!important;min-width:0!important;padding:0!important;display:inline!important}.ov td.st{order:0}.ov td.q{flex:1 0 100%}.ov tbody td.r{text-align:left;font-size:13px}.ov td.r:before{content:attr(data-l) ' ';color:var(--mc-text-2)}.ov td.r.no{display:none}.ov tbody td:nth-child(4){order:1}.ov tbody td:nth-child(3){order:2}.ov tbody td.r{order:3}.ov-f{grid-template-columns:minmax(0,1fr);gap:0}.ov-f dd{margin-bottom:8px}}`;

/** "return on capital was +24%" is a level, not a rise. */
const level = (t: string) => t.replace(/(return on capital (?:was|of) )\+/gi, '$1');
/** "FormFactor Inc. FormFactor Inc." */
const once = (n: string) => n.replace(/^(.{4,}?) \1$/, '$1').replace(/,? (?:Limited|Ltd\.?|Inc\.?|Corp\.?|Corporation)$/i, '');
const dash = '–', pct = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v)}%`;
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, '')}…` : t);

/** Every company of the review in one line: what it is, where its chart stands, the site's own levels. */
function Glances({ a, by, go }: { a: Overall; by: Map<string, { b: Bet; g: Glance }>; go: (t: string) => void }) {
  return <table><thead><tr><th>#</th><th>Company</th><th>In one line</th><th>Chart today</th><th className="r">Buy above</th><th className="r">Stop</th><th className="r">Over 200-day EMA</th></tr></thead>
    <tbody>{a.best.map((c, i) => { const g = by.get(c.t)?.g; return <tr key={c.t} data-ticker={c.t} data-market={a.market} onClick={() => go(c.t)}>
      <td className="mut">{i + 1}</td><td><button className="ov-n" onClick={(e) => { e.stopPropagation(); go(c.t); }}>{once(c.n)}</button> <span className="mut sm">{c.t}</span></td>
      <td className="q">{c.short || cut(level(c.change), 90)}{c.doubt && <span className="mut sm"> · weaker</span>}{!!c.notice?.length && <b className="dn sm"> · ⚠ notice</b>}</td>
      <td className="st"><span className="ov-t" data-s={g?.state ?? 'wait'}>{g?.word ?? 'Not on today’s list'}</span></td>
      <td className={`r${g?.buy ? '' : ' no'}`} data-l="Buy above">{g?.buy ?? dash}</td><td className={`r${g?.stop ? '' : ' no'}`} data-l="Stop">{g?.stop ? `${g.stop} (−${g.risk}%)` : dash}</td><td className={`r${g?.ema == null ? ' no' : ''}`} data-l="Over EMA">{g?.ema == null ? dash : pct(g.ema)}</td></tr>; })}</tbody></table>;
}

function Card({ c, i, m, x, isNew, select }: { c: Best; i: number; m: BetMarket; x: { b: Bet; g: Glance } | undefined; isNew: boolean; select: (t: string) => void }) {
  const b = x?.b, g = x?.g, l = b ? levelsOf(b, m) : null, nw = b ? newestOf(b.cats) : null, told = !nw || !nw.amt || c.change.includes(nw.amt.replace(/[^\d.,]/g, ''));
  return <article className="ov-c" id={`ov-${c.t}`} data-ticker={c.t} data-market={m} data-weak={c.doubt ? '1' : undefined}>
    <div className="ov-top"><h3>{i + 1}. {once(c.n)} <span className="mut sm">{c.t}</span></h3>{isNew && <span className="ov-t" data-s="new">New</span>}{c.doubt && <span className="ov-t" data-s="weak">Weaker</span>}{g && <span className="ov-t" data-s={g.state}>{g.word}</span>}</div>
    {c.notice?.map((n) => <p className="ov-w" data-k="bad" key={n}><b>⚠ Notice:</b> {n}</p>)}
    {c.doubt && <p className="ov-w"><b>Why it is weaker:</b> {level(c.doubt)}</p>}
    <dl className="ov-f"><dt>What changes</dt><dd>{level(c.change)}</dd>
      {nw && !told && <><dt>Newest event</dt><dd>{catWhen(nw)}, {[catName(nw).toLowerCase(), nw.amt, sizeWord(nw)].filter(Boolean).join(', ')}</dd></>}
      <dt>Why this one</dt><dd>{level(c.why)}</dd>{c.risk && c.risk !== c.doubt && <><dt>Main risk</dt><dd>{level(c.risk)}</dd></>}{c.prove && <><dt>Check next</dt><dd>{level(c.prove)}</dd></>}</dl>
    {g && l ? <div className="ov-p">{g.buy ? <><span><span className="mut">Buy above</span> <b>{g.buy}</b></span><span><span className="mut">Stop</span> <b>{g.stop}</b> (−{g.risk}%)</span></> : <span>{l.buy}</span>}{g.ema != null && <span><span className="mut">Over 200-day EMA</span> <b>{pct(g.ema)}</b></span>}</div> : <p className="mut" style={{ margin: '10px 0 0' }}>Not on today’s list any more.</p>}
    <details><summary>Levels, source and what ends the case</summary>
      {l && <p><b>Buy rule:</b> {l.buy.replace(/\.$/, '')}.</p>}<p><b>The case is over when:</b> {c.breaks ? level(c.breaks) : 'the company itself takes back what is said above.'} Also look again after a close below the 200-day EMA{l?.line ? ` (${l.line})` : ''}.</p>
      {b && <p>{b.core} of 4 must-haves are met.</p>}{nw && !told && <p>{nw.t}.</p>}
      {c.quote ? <blockquote>“{c.quote.text}” {c.quote.src}{c.quote.d ? `, ${day(c.quote.d)}` : ''}{c.quote.url && /^https?:\/\//i.test(c.quote.url) && <> <a href={c.quote.url} target="_blank" rel="noopener noreferrer">Source</a></>}</blockquote> : <p className="mut">{c.filled ? 'Added by the site’s own answers, not by the AI.' : 'Based on the figures. The AI gave no sentence from the company’s papers.'}</p>}
      {b && !b.cats.length && c.quote && <p className="mut">Our own rules did not find this event. Read the source before you rely on it.</p>}
    </details>
    <button className="rb-b" style={{ marginTop: 10 }} onClick={() => select(c.t)}>All figures and checks</button>
  </article>;
}
export default function OverallReview({ d, m, select, report }: { report:(value:Overall|null)=>void; d: BetsAnswer; m: BetMarket; select: (t: string) => void }) {
  const [x, setX] = useState<Got | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), [busy2, setBusy2] = useState(false), live = useRef(true), url = `/api/v1/bets/overall?market=${m}`;
  const pending=useRef<AbortController|null>(null);
  const load = useCallback(async (replace=false) => {
    if(pending.current&&!replace)return;
    pending.current?.abort();
    const ctrl=new AbortController();pending.current=ctrl;
    try { const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.any([ctrl.signal,AbortSignal.timeout(30_000)]) }); if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'Sign in to see the AI review.' : 'The AI review could not be loaded.'); const j = await r.json();
      if(!j?.ok||typeof j.job?.state!=='string'||(j.last&&(j.last.market!==m||!Array.isArray(j.last.best))))throw new Error('The AI review could not be loaded.');
      if (live.current&&!ctrl.signal.aborted) { setX(j);report(j.last??null); setErr(null); } }
    catch (e) { if (live.current&&!ctrl.signal.aborted) setErr(e instanceof Error && /Sign in|could not/.test(e.message) ? e.message : 'The AI review could not be loaded.'); }
    finally{if(pending.current===ctrl)pending.current=null}
  }, [url,report,m]);
  useEffect(() => { live.current = true; const t = setTimeout(() => void load(), 0); return () => { live.current = false; pending.current?.abort(); clearTimeout(t); }; }, [load]);
  const running = x?.job.state === 'running';
  // Only re-read completed reviews and job status. Never start a paid review from this timer.
  useResearchRefresh(url,()=>void load(),!!err,busy||busy2,running&&!err?5000:600000);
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
  const a = x?.last ?? null, fresh = sameList(a, d), old = !!a && a.v !== OVERALL_V, n = x?.companies ?? d.bets.filter(b=>above200(b)&&b.co!=='fail').length, was = new Set(a?.was?.best ?? []);
  const by = new Map(fresh ? d.bets.map((b) => [b.t, { b, g: glanceOf(b, m) }]) : []);
  const go = (t: string) => { const z = document.getElementById(`ov-${t}`); z?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const strong = a?.best.filter((c) => !c.doubt) ?? [], weak = a?.best.filter((c) => c.doubt) ?? [];
  const cards = (l: Best[]) => <div className="ov-l">{l.map((c) => <Card key={c.t} c={c} i={a!.best.indexOf(c)} m={m} x={by.get(c.t)} isNew={!!a!.was && !was.has(c.t)} select={select} />)}</div>;
  return <section className="ov" aria-label="AI shortlist"><style>{CSS}</style>
    <div className="ov-h"><div><h2>AI shortlist: the best {a?.best.length ?? 8} above the 200-day EMA</h2><span className="mut sm">{a ? `${a.listed} companies compared${a.session ? `, list of ${day(a.session)}` : ''}.${a.usd != null ? ` Cost ${usd(a.usd)}.` : ''}` : 'Compares all companies above the 200-day EMA, names the best eight and says why, what can go wrong and what to check next.'}</span></div>
      {running || busy ? <span role="status">Comparing {n} companies. This takes about a minute…</span> : x && (!fresh || old) && (n===0?<span>No company qualifies today.</span>:x.ready ? <button className="rb-b" data-on="1" onClick={() => void run()}>{a ? 'Review today’s list' : `Compare all ${n} companies`}{x.maxUsd != null ? ` (at most ${atMost(x.maxUsd)})` : ''}</button> : <span className="mut sm">No AI provider is set up.</span>)}</div>
    {x?.ready && x.auto !== undefined && <p className="mut sm" style={{ margin: '6px 0 0' }}>{x.auto ? `Runs by itself once after each ${m === 'US' ? 'US' : 'Indian'} trading day (about ${new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), m === 'US' ? 4 : 14, 30)).toLocaleTimeString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })} in Germany).` : 'The daily run is switched off.'} <button className="rb-b" disabled={busy2} onClick={() => void auto()}>{x.auto ? 'Switch off' : 'Switch on'}</button></p>}
    {(err || (x?.job.state === 'error' && !fresh)) && <p role="alert" className="dn" style={{ margin: '8px 0 0' }}>{err ?? x?.job.error} {err && !x && <button className="rb-b" onClick={() => void load()}>Try again</button>}</p>}
    {a && !fresh && <p role="status">Earlier list. Recheck the thesis and price levels against the current evidence.</p>}
    {a && <>{a.overall && <p style={{ margin: '10px 0 0', maxWidth: '95ch' }}>{a.overall}</p>}
      {fresh && a.best.length > 0 && <Glances a={a} by={by} go={go} />}
      {!!a.best.length&&<details><summary>Open the evidence and risks for {a.best.length} candidates</summary>
      {strong.length > 0 && cards(strong)}
      {weak.length > 0 && <><h3 className="ov-s">Weaker candidates ({weak.length})</h3><p className="mut sm" style={{ margin: '2px 0 0' }}>They complete the eight. Each one says what is missing.</p>{cards(weak)}</>}
      </details>}
      {a.out.length > 0 && <details><summary>Looked good, but not chosen ({a.out.length})</summary><ul>{a.out.map((c) => <li key={c.t}><button className="ov-n" onClick={()=>select(c.t)}>{once(c.n)}</button> <span className="mut sm">{c.t}</span>: {c.why}</li>)}</ul></details>}
      <p className="mut sm" style={{ margin: '12px 0 0' }}>The choice is the AI’s judgement. It is not tested on past prices and not advice to buy. Buy level and stop come from the site’s own chart rules.{a.dropped ? ` ${a.dropped} ${a.dropped === 1 ? 'statement' : 'statements'} could not be matched to the data and ${a.dropped === 1 ? 'was' : 'were'} removed.` : ''}</p></>}
  </section>;
}
