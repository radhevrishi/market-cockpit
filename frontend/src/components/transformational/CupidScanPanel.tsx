'use client';
import {AdrBadge} from '@/components/AdrBadge';
// zzz1341 — the whole-market Next Cupid scan on Transformational Gainers: every small / mid grower in the stock screener read
// with the Next Cupid rules by the daily job (not only the companies on this board). Opens with ?cupid=1.
import { useTrendGate, TrendControl } from '@/components/conviction/Transformations';
import React, { useEffect, useState } from 'react';
import { R, tint } from '@/components/special-situations/radar-tokens';
import { cupidColor } from './CupidChip';
import type { CupidScan, CupidScanRow } from '@/lib/transformational/next-cupid-scan';

const money = (m: 'IN' | 'US', v: number | null) => (v == null ? '—' : m === 'IN' ? `₹${Math.round(v).toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`);

export function CupidScanPanel({ market }: { market: 'ALL' | 'IN' | 'US' }) {
  const [open, setOpen] = useState(false);
  const [m, setM] = useState<'IN' | 'US'>(market === 'US' ? 'US' : 'IN');
  const [scans, setScans] = useState<Record<string, CupidScan | null> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [openT, setOpenT] = useState<string | null>(null);
  useEffect(() => { if (market !== 'ALL') setM(market); }, [market]);
  useEffect(() => { try { if (new URLSearchParams(window.location.search).get('cupid') === '1') setOpen(true); } catch { /* */ } }, []);
  const load = () => fetch('/api/v1/transformational/next-cupid', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (j?.ok) setScans(j.scans); else setErr(j?.error || 'could not load'); }).catch((e) => setErr(String(e)));
  useEffect(() => { if (open && !scans) void load(); }, [open, scans]);
  const run = async () => {
    setBusy(true); setErr(null);
    try { const r = await fetch(`/api/v1/transformational/next-cupid?market=${m}`, { method: 'POST' }).then((x) => x.json()); if (!r?.ok) setErr(r?.error || 'scan failed'); await load(); }
    catch (e: any) { setErr(String(e?.message || e)); } finally { setBusy(false); }
  };
  const sc = scans?.[m] ?? null;
  const gate = useTrendGate(m,'business-change');
  const candidates: CupidScanRow[] = sc?.rows || [];
  const rows = candidates.filter(r=>gate.pass(r.t));
  const strong = rows.filter((r) => r.score >= 65).length;
  return (
    <div style={{ border: `1px solid ${tint(R.green, 40)}`, borderRadius: 10, margin: '6px 0 10px', background: R.bg }}>
      <button type="button" onClick={() => setOpen((v) => !v)} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%', padding: '8px 12px', boxSizing: 'border-box' }}>
        <b style={{ color: R.green }}>🧪 Next Cupid scan — the whole market</b>
        <span style={{ fontSize: 12, color: R.dim, marginLeft: 8 }}>every small / mid grower read daily with the Cupid traits, not only this board {open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div style={{ padding: '0 12px 10px' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, marginBottom: 6 }}>
            {(['IN', 'US'] as const).map((k) => <button key={k} type="button" onClick={() => setM(k)} style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999, border: `1px solid ${m === k ? R.green : R.border}`, background: m === k ? tint(R.green, 15) : 'transparent', color: R.text }}>{k === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</button>)}
            <span style={{ color: R.faint }}>{sc ? `scanned ${new Date(sc.at).toLocaleString()} · ${sc.scanned} companies read · ${strong} at 65+` : scans ? 'no scan stored yet' : 'loading…'}</span>
            <button type="button" disabled={busy} onClick={run} style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999, border: `1px solid ${R.cyan}`, background: 'transparent', color: R.cyan }}>{busy ? 'scanning… (a few minutes)' : '↻ Run scan now'}</button>
            {err && <span style={{ color: R.red }}>{err}</span>}
          </div>
          {sc?.notes?.length ? <div style={{ fontSize: 11, color: R.faint, marginBottom: 4 }}>{sc.notes.join(' · ')} · runs daily (India 07:43 + 17:43 IST, USA 18:43 New York) · new strong names are sent to you</div> : null}
          <TrendControl gate={gate} symbols={candidates.map(r=>r.t)} />
          {rows.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead><tr>{['#', 'Company', 'Next Cupid', 'Engines', 'Results', 'Since last quarter', 'Why'].map((h) => <th key={h} style={{ textAlign: 'left', fontSize: 10.5, textTransform: 'uppercase', color: R.faint, padding: '4px 6px', borderBottom: `1px solid ${R.border}` }}>{h}</th>)}</tr></thead>
                <tbody>
                  {rows.slice(0, 40).map((r, i) => (
                    <React.Fragment key={r.t}>
                      <tr onClick={() => setOpenT(openT === r.t ? null : r.t)} style={{ cursor: 'pointer', borderBottom: `1px solid ${R.border}` }}>
                        <td style={{ padding: '5px 6px', color: R.faint }}>{i + 1}</td>
                        <td style={{ padding: '5px 6px', minWidth: 170 }}>
                          <b>{r.t}</b> <AdrBadge label ticker={r.t} market={m}/>{r.onBoard && <span style={{ fontSize: 10, color: R.violet, marginLeft: 5 }} title="also on the Transformational Gainers board">ON BOARD</span>}
                          <div style={{ fontSize: 11, color: R.dim }}>{r.n}</div>
                          <div style={{ fontSize: 11, color: R.faint }}>{money(m, r.mc)}{r.ind ? ` · ${r.ind}` : ''}</div>
                        </td>
                        <td style={{ padding: '5px 6px', whiteSpace: 'nowrap' }}><b style={{ color: cupidColor(r.score), fontSize: 15 }}>{r.score}</b>{r.converging && <span title="demand and capacity engines converging"> ⚡</span>}</td>
                        <td style={{ padding: '5px 6px', fontSize: 11.5 }}>{r.engines}/12<div style={{ color: R.faint }}>{[...r.demand, ...r.supply].slice(0, 4).join(', ')}</div></td>
                        <td style={{ padding: '5px 6px', fontSize: 11.5, color: r.proof === 'PROVEN' ? R.green : r.proof === 'EARLY' ? R.amber : R.faint, maxWidth: 200 }}>{r.proofWhy}</td>
                        <td style={{ padding: '5px 6px', fontSize: 11.5, whiteSpace: 'nowrap' }}>{r.prev ? <span style={{ color: r.score > r.prev.s ? R.green : r.score < r.prev.s ? R.red : R.faint }}>{r.score > r.prev.s ? '▲' : r.score < r.prev.s ? '▼' : '='}{Math.abs(r.score - r.prev.s)} vs {r.prev.q}</span> : <span style={{ color: R.faint }}>{r.quarter || '—'}</span>}</td>
                        <td style={{ padding: '5px 6px', fontSize: 11.5, color: R.dim }}>{r.reasons.slice(0, 2).join(' · ')}</td>
                      </tr>
                      {openT === r.t && (
                        <tr><td colSpan={7} style={{ padding: '6px 10px', background: R.bg2, fontSize: 12 }}>
                          <div style={{ display: 'flex', gap: 12, marginBottom: 4 }}>
                            <a href={`/company-lab?add=${m}:${encodeURIComponent(r.t)}`} style={{ color: R.cyan }}>Company Lab →</a>
                            <a href={`/charts?m=${m}&t=${encodeURIComponent(r.t)}`} style={{ color: R.cyan }}>Chart →</a>
                          </div>
                          {r.caps.length > 0 && <div style={{ color: R.amber, marginBottom: 4 }}>Adjusted: {r.caps.join(' · ')}</div>}
                          {r.traits.map((t) => <div key={t.id} style={{ color: t.state === 'PASS' ? R.green : t.state === 'PARTIAL' ? R.amber : t.state === 'FAIL' ? R.red : R.faint }}>{t.state === 'PASS' ? '✓' : t.state === 'PARTIAL' ? '◐' : t.state === 'FAIL' ? '✗' : '–'} {t.id} {t.points}/{t.weight}: <span style={{ color: R.dim }}>{t.why}</span></div>)}
                        </td></tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
