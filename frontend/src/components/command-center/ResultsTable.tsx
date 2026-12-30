'use client';
import {reviewGet} from '@/lib/review-fetch';

// zzz1335 — Command Center results table: quarterly or yearly, the owner picks how many periods (kept per browser + synced).
// zzz1335c — closed on every visit, opens only when clicked; up to 32 quarters / 15 years (as many as the source has).
import { useEffect, useMemo, useState } from 'react';
import type { ResultsPayload } from '@/lib/command-center/results-table-server';
import type { ResultRow } from '@/lib/command-center/results-table';

type Sym = { t: string; m: 'US' | 'IN' };
type Pref = { kind: 'Q' | 'Y'; q: number; y: number; open: boolean };
const KEY = 'mc:command-center:results:v1';
const Q_OPTS = [4, 8, 12, 16, 24, 32, 99], Y_OPTS = [3, 5, 10, 15, 99];
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readPref(): Pref {
  try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p && (p.kind === 'Q' || p.kind === 'Y')) return { kind: p.kind, q: Number(p.q) || 8, y: Number(p.y) || 5, open: false }; } catch { /* none */ }
  return { kind: 'Q', q: 8, y: 5, open: false };
}

const num = (v: number | null, d = 1) => (fin(v) ? v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const pct = (v: number | null) => (fin(v) ? `${v > 0 ? '+' : ''}${Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(0)}%` : '—');
const tone = (v: number | null) => (!fin(v) ? 'na' : v > 0 ? 'up' : v < 0 ? 'dn' : '');

const cache = new Map<string, {at:number;value:ResultsPayload}>();

export default function ResultsTable({ symbol }: { symbol: Sym }) {
  const [pref, setPref] = useState<Pref>({ kind: 'Q', q: 8, y: 5, open: false });
  const [data, setData] = useState<ResultsPayload | null>(null);
  const [retry,again]=useState(0);
  const [err, setErr] = useState('');
  const key = `${symbol.m}:${symbol.t}`;
  useEffect(() => { const timer=setTimeout(()=>setPref(readPref()),0);return ()=>clearTimeout(timer) }, []);
  const save = (p: Partial<Pref>) => setPref((cur) => { const n = { ...cur, ...p }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* none */ } return n; });

  useEffect(() => {
    if (!pref.open) return;
    const ctl = new AbortController();
    queueMicrotask(()=>{
    if(ctl.signal.aborted)return;
    const hit = cache.get(key);
    if (hit && Date.now()-hit.at<300000) { setData(hit.value); setErr(''); return; }
    setData(null); setErr('');
    reviewGet(`/api/v1/command-center/results?market=${symbol.m}&t=${encodeURIComponent(symbol.t)}`, ctl.signal)
      .then((r) => {if(!r.ok)throw Error("Results unavailable");return r.json()}).then((j: ResultsPayload) => { if(ctl.signal.aborted)return; if (j?.ok) { if(cache.size>=100)cache.delete(cache.keys().next().value!);cache.set(key,{at:Date.now(),value:j}); setData(j); } else setErr(j.error || 'No results'); })
      .catch((e) => { if (!ctl.signal.aborted) setErr(String(e?.message || e)); });
    });
    return () => ctl.abort();
  }, [key, symbol.m, symbol.t, pref.open,retry]);

  const rows: ResultRow[] = useMemo(() => {
    if (!data) return [];
    const list = pref.kind === 'Q' ? data.quarters : data.years;
    return list.slice(0, pref.kind === 'Q' ? pref.q : pref.y);
  }, [data, pref]);
  const total = data ? (pref.kind === 'Q' ? data.quarters.length : data.years.length) : 0;
  const want = pref.kind === 'Q' ? pref.q : pref.y;
  const h = data?.head;
  const cur = symbol.m === 'IN' ? '₹' : '$';
  const mcapTxt = h && fin(h.mcap) ? (symbol.m === 'IN' ? `${Math.round(h.mcap).toLocaleString('en-IN')} Cr` : h.mcap >= 1000 ? `$${(h.mcap / 1000).toFixed(1)}B` : `$${Math.round(h.mcap)}M`) : '—';

  return (
    <div className="mc-rt" aria-label="Results table">
      <div className="mc-rt-bar">
        <button type="button" className="mc-cc-btn" onClick={() => save({ open: !pref.open })}>{pref.open ? '▾' : '▸'} Results</button>
        {pref.open && <>
          <span className="mc-rt-seg" role="group" aria-label="Period">
            {(['Q', 'Y'] as const).map((k) => <button key={k} type="button" aria-pressed={pref.kind === k} onClick={() => save({ kind: k })}>{k === 'Q' ? 'Quarterly' : 'Yearly'}</button>)}
          </span>
          <label className="dim">Show{' '}
            <select value={want} onChange={(e) => save(pref.kind === 'Q' ? { q: Number(e.target.value) } : { y: Number(e.target.value) })}>
              {(pref.kind === 'Q' ? Q_OPTS : Y_OPTS).map((n) => <option key={n} value={n}>{n === 99 ? 'All' : `${n} ${pref.kind === 'Q' ? 'quarters' : 'years'}`}</option>)}
            </select>
          </label>
          {data && want !== 99 && total < want && <span className="dim">only {total} available</span>}
          {data && <span className="dim">{data.unit} · {data.source}</span>}
        </>}
      </div>
      {pref.open && (err ? <div className="mc-cc-err">{err} <button onClick={()=>again(n=>n+1)}>Retry</button></div> : !data ? <div className="dim" role="status">Reading results…</div> : <>
        <div className="mc-rt-head">
          <b>{data.name || symbol.t}</b>
          <span>{[data.sector, data.industry].filter(Boolean).join(' | ') || '—'} | mcap {mcapTxt}{h && fin(h.freeFloat) ? ` | ff ${h.freeFloat.toFixed(1)}%` : ''}</span>
          <span>ROE {h && fin(h.roe) ? `${h.roe.toFixed(1)}%` : '—'} | D/E {h && fin(h.de) ? h.de.toFixed(2) : '—'} | PE {num(h?.pe ?? null)} | PS {num(h?.ps ?? null)} | PB {num(h?.pb ?? null)} | EV/EBITDA {num(h?.evEbitda ?? null)}</span>
        </div>
        <div className="mc-rt-scroll">
          <table className="mc-rt-tbl">
            <thead>
              <tr><th>{pref.kind === 'Q' ? 'FQ' : 'FY'}</th><th>Sales</th><th>YoY</th>{pref.kind === 'Q' && <th>QoQ</th>}<th>EBITDA</th><th>YoY</th>{pref.kind === 'Q' && <th>QoQ</th>}<th>EBITDA%</th><th>PAT</th><th>YoY</th>{pref.kind === 'Q' && <th>QoQ</th>}<th>EPS</th><th>YoY</th>{pref.kind === 'Q' && <th>QoQ</th>}<th title="Market value at the period end ÷ profit of the last 4 quarters (or the year)">P/E</th><th title="Market value ÷ sales of the same span">P/S</th><th title="Market value ÷ shareholders' equity (latest balance sheet)">P/B</th><th title="(Market value + debt − cash) ÷ EBITDA of the same span">EV/EBITDA</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.end}>
                  <td className="lab" title={`Period end ${r.end}${fin(r.price) ? ` · price then ${cur}${r.price.toFixed(2)}` : ''}`}>{r.label}</td>
                  <td>{num(r.sales)}</td><td className={tone(r.salesYoY)}>{pct(r.salesYoY)}</td>{pref.kind === 'Q' && <td className={tone(r.salesQoQ)}>{pct(r.salesQoQ)}</td>}
                  <td>{num(r.ebitda)}</td><td className={tone(r.ebitdaYoY)}>{pct(r.ebitdaYoY)}</td>{pref.kind === 'Q' && <td className={tone(r.ebitdaQoQ)}>{pct(r.ebitdaQoQ)}</td>}
                  <td className={tone(r.ebitdaM)}>{fin(r.ebitdaM) ? `${r.ebitdaM.toFixed(0)}%` : '—'}</td>
                  <td>{num(r.pat)}</td><td className={tone(r.patYoY)}>{pct(r.patYoY)}</td>{pref.kind === 'Q' && <td className={tone(r.patQoQ)}>{pct(r.patQoQ)}</td>}
                  <td>{num(r.eps, 2)}</td><td className={tone(r.epsYoY)}>{pct(r.epsYoY)}</td>{pref.kind === 'Q' && <td className={tone(r.epsQoQ)}>{pct(r.epsQoQ)}</td>}
                  <td>{num(r.pe)}</td><td>{num(r.ps)}</td><td>{num(r.pb)}</td><td>{num(r.evEbitda)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mc-rt-note dim">Growth is blank when the earlier figure is zero or a loss. Valuations use the price at each period end and today’s share count. {data.notes.join(' ')}</div>
      </>)}
      <style>{RT_CSS}</style>
    </div>
  );
}

const RT_CSS = `
.mc-rt { flex: 0 0 auto; max-height: 45%; overflow: auto; border: 1px solid var(--mc-border-2); border-radius: 8px; padding: 6px 8px; background: var(--mc-bg-0); font-size: 12.5px; }
.mc-rt .dim { color: var(--mc-text-3); font-size: 12px; }
.mc-rt-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mc-rt-bar select { font-size: 12px; background: var(--mc-bg-0); color: var(--mc-text-0); border: 1px solid var(--mc-border-2); border-radius: 5px; padding: 1px 4px; }
.mc-rt-seg { display: inline-flex; border: 1px solid var(--mc-border-2); border-radius: 6px; overflow: hidden; }
.mc-rt-seg button { border: 0; background: transparent; color: var(--mc-text-1); font-size: 12px; padding: 2px 10px; cursor: pointer; }
.mc-rt-seg button[aria-pressed="true"] { background: var(--mc-accent); color: #fff; }
.mc-rt-head { display: flex; flex-direction: column; align-items: center; gap: 2px; margin: 6px 0; text-align: center; }
.mc-rt-head b { font-size: 14px; color: var(--mc-text-0); }
.mc-rt-head span { color: var(--mc-text-3); font-size: 12px; }
.mc-rt-scroll { overflow-x: auto; max-height: 300px; overflow-y: auto; }
.mc-rt-tbl { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.mc-rt-tbl th { position: sticky; top: 0; background: var(--mc-bg-2, var(--mc-bg-1)); color: var(--mc-text-2); font-weight: 650; font-size: 12px; padding: 5px 8px; border: 1px solid var(--mc-border-3); white-space: nowrap; text-align: center; }
.mc-rt-tbl td { padding: 4px 8px; border: 1px solid var(--mc-border-3); text-align: right; white-space: nowrap; color: var(--mc-text-1); }
.mc-rt-tbl td.lab { text-align: left; font-weight: 650; color: var(--mc-text-0); }
.mc-rt-tbl td.up { color: #16A34A; } .mc-rt-tbl td.dn { color: #DC2626; } .mc-rt-tbl td.na { color: var(--mc-text-4); }
.mc-rt-note { margin-top: 4px; line-height: 1.35; }
`;
