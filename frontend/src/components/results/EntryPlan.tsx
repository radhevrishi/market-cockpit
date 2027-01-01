'use client';
// zzz1472 — the entry plan after a result or a raised guidance: three prices, where the share stands now, what the test says. One look for
// both Earnings pages, Conviction Beats, the Company page and the Raise board (figures: lib/entry-timing, /api/v1/entry-timing).
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createAlertApi } from '@/lib/alerts/client';
import type { EntryAnswer, EntryPlan as Plan } from '@/lib/entry-timing-server';
import {readEntryAnswer,entryScenario} from '@/lib/entry-scenario';
import { ENTRY_WINDOW, DOWN_NOTE } from '@/lib/entry-timing';

type Mk = 'IN' | 'US';
const TONE: Record<string, string> = { good: 'var(--mc-bullish)', ok: 'var(--mc-text-0)', warn: 'var(--mc-warn)', bad: 'var(--mc-bearish)', dim: 'var(--mc-text-2)' };
const dim: CSSProperties = { fontSize: 13, color: 'var(--mc-text-3)', lineHeight: 1.5 };
const money = (v: number, m: Mk) => `${m === 'IN' ? '₹' : '$'}${v.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: 2 })}`;
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const away = (p: Plan, v: number) => { const k = Math.round((p.px / v - 1) * 1000) / 10; return k === 0 ? 'the price is there now' : `the price is ${Math.abs(k)}% ${k > 0 ? 'above it' : 'below it'} now`; };

function Line({ name, price, children }: { name: string; price: string; children: ReactNode }) {
  return <div style={{ padding: '7px 0', borderTop: '1px solid var(--mc-border-1)' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><span>{name}</span><b style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'var(--mc-text-0)' }}>{price}</b></div>
    <div style={dim}>{children}</div>
  </div>;
}

export function EntryPlanView({ p }: { p: Plan }) {
  const [msg, setMsg] = useState<string | null>(null), m = p.market, l = p.levels, cur = m === 'IN' ? '₹' : '$', late = p.step === 'OVER', gone = p.step === 'GIVEN' || late;
  const model=entryScenario(p);
  const set = async () => {
    setMsg('Saving…');
    const s = await createAlertApi({ name: `${p.t}: pullback price reached`, target: { kind: 'ticker', id: `${m}:${p.t}`, label: p.t }, conditions: [{ type: 'price_cross_down', value: l.pull }], interval: 'D', trigger: 'once', session: 'regular', expiresAt: null, message: `${p.t} came back to ${cur}${l.pull}, one average daily range under its first day after the ${p.on === 'raise' ? 'raised guidance' : 'result'}.` } as Parameters<typeof createAlertApi>[0]).catch(() => null);
    setMsg(s?.ok ? `Alert set at ${money(l.pull, m)}` : s?.error || 'Not saved');
  };
  return <div data-testid="entry-plan" data-step={p.step} style={{ fontSize: 14, lineHeight: 1.5 }}>
    <div style={{ borderLeft: `4px solid ${TONE[p.tone] || TONE.ok}`, paddingLeft: 10, marginBottom: 8 }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: TONE[p.tone] || TONE.ok }}>{model?.stale?'Historical setup · refresh prices before acting':p.head}</div>
      <div>{p.label}: {money(p.px, m)}{!model?.stale && !gone && p.left != null && <>, {p.left === 0 ? 'last session' : `${p.left} of ${ENTRY_WINDOW} sessions left`}</>}.</div>
    </div>
    {model&&<section aria-label="Risk and reward scenario" style={{padding:12,border:'1px solid var(--mc-border-1)',borderRadius:8,marginBottom:8}}>
      <strong>{model.active?'Pullback scenario':'Reference only · no active entry'}</strong>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(95px,1fr))',gap:6,marginBlock:8}}>
       {([['Entry',model.entry],['Stop',model.stop],['2R target',model.target]] as const).map(([name,value])=><div key={name}><small>{name}</small><br/><b>{money(value,m)}</b></div>)}
      </div>
      <div>Risk {money(model.risk,m)} per share ({model.riskPct}%) · Reward {money(2*model.risk,m)} · 1:2</div>
      <div style={dim}>Illustration using the pullback and invalidation levels, before fees and gaps. The target equals entry plus twice the risk. It is not a forecast.</div>
      <div style={dim}>{p.on==='raise'?'Guidance raise':'Result'} · {p.date} · Daily prices · {model.stamp??'date unavailable'}{model.stale?' · Check current price':''}</div>
    </section>}
    <Line name={`First-day price (${day(l.d)})`} price={money(l.first, m)}>{p.x != null && <>First day {p.x > 0 ? '+' : p.x < 0 ? '−' : ''}{Math.abs(p.x)}% against the index. </>}{away(p, l.first).replace(/^t/, 'T')}.</Line>
    <Line name="Pullback price" price={money(l.pull, m)}>{p.path.pullOn ? `Reached on ${day(p.path.pullOn)}` : gone ? 'Was not reached' : 'Not reached yet'}; {away(p, l.pull)}.</Line>
    <Line name="New high: a close above" price={money(l.high, m)}>{p.path.highOn ? `Happened on ${day(p.path.highOn)}` : gone ? 'Did not happen' : 'Not yet'}.</Line>
    {p.down && <div style={{ fontSize: 13, lineHeight: 1.5, padding: '8px 0', color: 'var(--mc-text-2, inherit)' }}>{DOWN_NOTE}</div>}
    {model?.active && /^Half now/.test(p.head) && p.path.ema21 != null && p.px != null && p.px - p.path.ema21 > 1.5 * l.atr && (
      <div style={{ fontSize: 13, lineHeight: 1.5, padding: '8px 0', color: 'var(--mc-text-2, inherit)' }}>The share is stretched above its 21-day average, as is usual after a strong first day. Waiting for the pullback price with the whole amount is the careful choice; about 3 in 10 never come back to it.</div>)}
    <Line name="No longer valid under" price={money(l.floor, m)}>The price before the {p.on === 'raise' ? 'raise' : 'result'} was {money(l.b, m)}{p.path.ema21 ? `. The 21-day average is at ${money(p.path.ema21, m)}` : ''}.</Line>
    {model?.active && !p.path.pullOn && p.px > l.pull && <div style={{ margin: '4px 0 8px' }}><button type="button" onClick={() => void set()} disabled={msg === 'Saving…'||!!msg?.startsWith('Alert set')} style={{ font: 'inherit', fontWeight: 600, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-1)', color: 'var(--mc-cyan)', cursor: 'pointer' }}>Alert me at the pullback price</button>{msg && <span role="status" style={{ ...dim, marginLeft: 8 }}>{msg}</span>}</div>}
    <details style={{ borderTop: '1px solid var(--mc-border-1)' }}>
      <summary style={{ cursor: 'pointer', color: 'var(--mc-cyan)', fontWeight: 600, padding: '8px 0' }}>Why, and what the test says</summary>
      <div>{p.words.how}</div><div style={{ marginTop: 6 }}>{p.words.test}</div><div style={{ marginTop: 6, color: 'var(--mc-text-0)' }}>{p.words.trust}</div>
      <div style={{ ...dim, margin: '6px 0 8px' }}>Pullback price = first-day price less one average daily range ({money(l.atr, m)}). Points are against the size index, after costs. A test of the past, not a forecast.</div>
    </details>
  </div>;
}

/** Reads the plan of one company. `bare`: show nothing at all when there is no plan. */
export default function EntryPlan({ t, m, bare }: { t: string; m: Mk; bare?: boolean }) {
  const [attempt,retry]=useState(0);
  const key=m+'|'+t+'|'+attempt;
  const [answer,setAnswer]=useState<{key:string;data:EntryAnswer|undefined}>();
  useEffect(()=>{
    const ctrl=new AbortController();
    const url=`/api/v1/entry-timing?market=${m}&tickers=${encodeURIComponent(t)}`;
    void fetch(url,{cache:'no-cache',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(20000)])})
      .then(async r=>r.ok?readEntryAnswer(await r.json(),m,t):undefined)
      .catch(()=>undefined).then(data=>{if(!ctrl.signal.aborted)setAnswer({key,data})});
    return ()=>ctrl.abort();
  },[key,t,m]);
  if(answer?.key!==key)return <div role="status" style={dim}>Reading the entry prices…</div>;
  const a=answer.data;
  if(!a)return <div role="status">Entry data unavailable. <button type="button" onClick={()=>retry(i=>i+1)}>Retry</button></div>;
  if(!a.plan)return bare?null:<div style={dim}>No entry prices · {a.why}.</div>;
  return <EntryPlanView key={key} p={a.plan}/>;
}
