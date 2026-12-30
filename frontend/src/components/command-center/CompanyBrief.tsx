'use client';
import {reviewGet} from '@/lib/review-fetch';

// zzz1402 — 5-line brief for the company open in the Command Center (lib/command-center/company-brief via /api/v1/command-center/brief).
import { useEffect, useState } from 'react';

interface Line { icon: string; label: string; text: string; tone?: 'pos' | 'neg' | 'muted' }
const KEY = 'mc:command-center:brief:v1';
const memo = new Map<string,{at:number;lines:Line[]}>();
const COL = { pos: '#10B981', neg: '#EF4444', muted: 'var(--mc-text-3)' } as const;

export function CompanyBrief({ market, ticker }: { market: 'IN' | 'US'; ticker: string }) {
  const k = `${market}:${ticker}`;
  const [on, setOn] = useState(false);
  const [retry,again]=useState(0);
  const [lines, setLines] = useState<Line[] | null | undefined>(() => memo.get(k)?.lines);
  useEffect(() => {const timer=setTimeout(()=>{try{setOn(localStorage.getItem(KEY)==='on')}catch{}},0);return ()=>clearTimeout(timer)},[]);
  useEffect(() => {
    if (!on) return;
    const ctl = new AbortController();
    const hit=memo.get(k);
    const valid=hit&&Date.now()-hit.at<300000;
    queueMicrotask(()=>{if(!ctl.signal.aborted)setLines(valid?hit.lines:undefined)});
    if(valid)return ()=>ctl.abort();
    const t = setTimeout(() => {
      void reviewGet(`/api/v1/command-center/brief?market=${market}&ticker=${encodeURIComponent(ticker)}`, ctl.signal)
        .then((r) => r.ok ? r.json() : null).then((j) => { if(ctl.signal.aborted)return;const v = j?.ok && Array.isArray(j.lines)&&j.lines.length&&j.lines.every((x:Line)=>typeof x?.text==="string") ? j.lines as Line[] : null; if(v){if(memo.size>=100)memo.delete(memo.keys().next().value!);memo.set(k,{at:Date.now(),lines:v});} if (!ctl.signal.aborted) setLines(v); })
        .catch(() => { if (!ctl.signal.aborted) setLines(null); });
    }, 400);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [k, market, ticker, on,retry]);
  const toggle = () => { const v = !on; setOn(v); try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* */ } };
  return <div className="mc-cc-brief" aria-label={`${ticker} company brief`} style={{ padding: '4px 8px', fontSize: 12.5, lineHeight: 1.45, borderTop: '1px solid var(--mc-border-1)' }}>
    <button type="button" className="mc-cc-btn" onClick={toggle} style={{ fontSize: 11.5 }}>{on ? '▾ Brief' : '▸ Brief'}</button>
    {on && (lines === undefined ? <span className="dim"> Reading the company…</span>
      : lines === null ? <span className="dim"> Brief unavailable. <button onClick={()=>again(n=>n+1)}>Retry</button></span>
      : <div style={{ display: 'grid', gap: 2, marginTop: 3 }}>{lines.map((l) => <div key={l.label} style={{ color: l.tone === 'muted' ? COL.muted : undefined }}>
        <span aria-hidden>{l.icon}</span> <b style={{ color: l.tone && l.tone !== 'muted' ? COL[l.tone] : undefined }}>{l.label}:</b> {l.text}
      </div>)}</div>)}
  </div>;
}
