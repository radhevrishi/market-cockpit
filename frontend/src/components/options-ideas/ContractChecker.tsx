'use client';
// zzz1402 — 🎯 Contract checker: pick a company (ticker or name), read its live option chain, check every contract against the owner's
// 10 buying rules (four options PDFs) and list the best first with IV, spread %, strike, DTE, break-even and probability.
import { Fragment, useEffect, useState, type CSSProperties } from 'react';
import SymbolSearch from '@/components/charts/SymbolSearch';
import type { SymbolItem } from '@/lib/symbol-search';

type Mkt = 'US' | 'IN';
type State = 'pass' | 'warn' | 'fail' | 'unknown';
interface Check { id: string; label: string; state: State; value: string; rule: string }
const card: CSSProperties = { background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderRadius: 12, padding: 16 };
const th: CSSProperties = { padding: '7px 8px', textAlign: 'right', fontSize: 11.5, color: 'var(--mc-text-3)', fontWeight: 700, whiteSpace: 'nowrap' };
const td: CSSProperties = { padding: '7px 8px', borderTop: '1px solid var(--mc-border-1)', fontSize: 13.5, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const COL: Record<State, string> = { pass: '#10B981', warn: '#F59E0B', fail: '#EF4444', unknown: '#94A3B8' };
const ICON: Record<State, string> = { pass: '✓', warn: '!', fail: '✕', unknown: '?' };
const btn = (on: boolean): CSSProperties => ({ padding: '6px 12px', borderRadius: 8, border: `1px solid ${on ? 'var(--mc-cyan, #22D3EE)' : 'var(--mc-border-1)'}`, background: on ? 'rgba(34,211,238,0.12)' : 'transparent', color: on ? 'var(--mc-text-0)' : 'var(--mc-text-2)', fontWeight: 700, fontSize: 13, cursor: 'pointer' });
const n = (x: number | null | undefined, d = 2) => x == null || !Number.isFinite(x) ? '—' : x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x: number | null | undefined, d = 1) => x == null || !Number.isFinite(x) ? '—' : `${x.toFixed(d)}%`;
const LS = 'mc:options-ideas:checker:v1';

function Dot({ c }: { c: Check }) {
  return <span title={`${c.label}: ${c.value}\nRule: ${c.rule}`} style={{ display: 'inline-flex', width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 900, color: '#fff', background: COL[c.state], marginRight: 2 }}>{ICON[c.state]}</span>;
}
function CheckList({ checks }: { checks: Check[] }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 6 }}>
    {checks.map((c) => <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13.5 }}>
      <Dot c={c} /><div><b>{c.label}</b> — {c.value}<div style={{ fontSize: 11.5, color: 'var(--mc-text-3)' }}>{c.rule}</div></div>
    </div>)}
  </div>;
}

export function ContractChecker({ market }: { market: Mkt }) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<{ t: string; n: string } | null>(null);
  const [side, setSide] = useState<'call' | 'put'>('call');
  const [budget, setBudget] = useState('');
  const [contracts, setContracts] = useState('1');
  const [onlyAll, setOnlyAll] = useState(false);
  const [r, setR] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(LS) || '{}'); if (s.budget) setBudget(String(s.budget)); if (s.contracts) setContracts(String(s.contracts)); } catch { /* */ } }, []);
  const run = async (ticker?: string, sd = side) => {
    const t = (ticker ?? picked?.t ?? q).trim().toUpperCase(); if (!t) return;
    setBusy(true); setR(null); setOpen(null);
    try { localStorage.setItem(LS, JSON.stringify({ budget: Number(budget) || null, contracts: Number(contracts) || 1 })); } catch { /* */ }
    const u = `/api/v1/options-ideas?market=${market}&check=${encodeURIComponent(t)}&side=${sd}${Number(budget) > 0 ? `&budget=${Number(budget)}` : ''}&contracts=${Math.max(1, Number(contracts) || 1)}`;
    const j = await fetch(u).then((x) => x.json()).catch(() => ({ ok: false, error: 'Request failed.' }));
    setBusy(false); setR(j);
  };
  const cur = market === 'US' ? '$' : '₹';
  const rows: any[] = (r?.rows ?? []).filter((x: any) => !onlyAll || x.meetsAll);
  const allCount = (r?.rows ?? []).filter((x: any) => x.meetsAll).length;
  return <div style={{ display: 'grid', gap: 12 }}>
    <div style={{ ...card, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ width: 300 }}>
        <SymbolSearch value={q} onChange={(v) => { setQ(v); setPicked(null); }} market={market} idPrefix="oi-check"
          placeholder={market === 'US' ? 'Ticker or company, e.g. NVDA' : 'NSE symbol or company, e.g. DIXON'}
          onPick={(s: SymbolItem) => { setQ(s.t); setPicked({ t: s.t, n: s.n }); void run(s.t); }} onSubmitTyped={() => void run()} isTypedTicker={(v) => /^[A-Za-z0-9&.\-]{1,20}$/.test(v.trim())}
          inputStyle={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--mc-border-1)', background: 'var(--mc-bg-0, transparent)', color: 'var(--mc-text-0)', fontSize: 15 }} />
      </div>
      <button style={btn(side === 'call')} onClick={() => { setSide('call'); if (r?.ok) void run(r.ticker, 'call'); }}>Calls</button>
      <button style={btn(side === 'put')} onClick={() => { setSide('put'); if (r?.ok) void run(r.ticker, 'put'); }}>Puts</button>
      <label style={{ fontSize: 13 }}>Budget {cur} <input value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d.]/g, ''))} placeholder="max loss" style={{ width: 90, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--mc-border-1)', background: 'transparent', color: 'var(--mc-text-0)' }} /></label>
      <label style={{ fontSize: 13 }}>Contracts <input value={contracts} onChange={(e) => setContracts(e.target.value.replace(/\D/g, ''))} style={{ width: 50, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--mc-border-1)', background: 'transparent', color: 'var(--mc-text-0)' }} /></label>
      <button onClick={() => run()} disabled={busy} style={btn(true)}>{busy ? 'Reading the chain…' : 'Check contracts'}</button>
    </div>
    {r && !r.ok ? <div style={{ ...card, color: '#EF4444' }}>{r.error || 'Could not check this company.'}</div> : null}
    {r?.ok ? <>
      <div style={card}>
        <div style={{ fontSize: 18, fontWeight: 900 }}>{r.ticker} <span style={{ fontSize: 13, color: 'var(--mc-text-3)', fontWeight: 500 }}>{r.name ?? picked?.n ?? ''}</span>
          <span style={{ fontSize: 13, color: 'var(--mc-text-2)', fontWeight: 600 }}> · {cur}{n(r.spot)} · {r.chainSource}{r.chainAsOf ? ` · chain ${new Date(r.chainAsOf).toLocaleString()}` : ''} · {market === 'US' ? '100 shares a contract' : `lot ${r.multiplier} shares`}</span></div>
        <div style={{ marginTop: 6, fontSize: 14 }}>
          <b style={{ color: allCount ? '#10B981' : '#F59E0B' }}>{allCount} of {r.rows.length}</b> {side === 'call' ? 'calls' : 'puts'} meet every rule (no ✕). {r.catalystDate ? `Next results: ${r.catalystDate}.` : 'No dated results known.'}
        </div>
        {r.chartChecks?.length ? <div style={{ marginTop: 10 }}><div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 6 }}>Chart and market (from the PDFs)</div><CheckList checks={r.chartChecks} /></div> : null}
        {r.note ? <div style={{ marginTop: 8, color: '#F59E0B', fontSize: 13 }}>{r.note}</div> : null}
      </div>
      {r.rows.length ? <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
        <div style={{ padding: '10px 14px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 14 }}>Best contracts first</b>
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={onlyAll} onChange={(e) => setOnlyAll(e.target.checked)} /> Only those meeting every rule</label>
          <span style={{ fontSize: 12, color: 'var(--mc-text-3)' }}>Click a row for all 10 checks. Hover a dot for the detail.</span>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>
            <th style={{ ...th, textAlign: 'left' }}>Expiry</th><th style={th}>DTE</th><th style={th}>Strike</th><th style={th}>vs price</th><th style={th}>Bid</th><th style={th}>Ask</th>
            <th style={th}>Spread %</th><th style={th}>IV</th><th style={th}>Delta</th><th style={th}>OI</th><th style={th}>Volume</th><th style={th}>Break-even</th><th style={th}>Move needed</th>
            <th style={th} title="Chance the stock finishes beyond break-even at expiry, using the option's own implied volatility">Prob. of profit</th>
            <th style={th}>Cost / contract</th><th style={th}>Score</th><th style={{ ...th, textAlign: 'left' }}>Checks</th>
          </tr></thead>
          <tbody>{rows.map((x: any) => { const k = `${x.expiry}:${x.strike}`; return <Fragment key={k}>
            <tr onClick={() => setOpen(open === k ? null : k)} style={{ cursor: 'pointer', background: x.meetsAll ? 'rgba(16,185,129,0.06)' : undefined }}>
              <td style={{ ...td, textAlign: 'left' }}>{x.meetsAll ? '★ ' : ''}{x.expiry}</td><td style={td}>{x.dte}</td><td style={td}>{n(x.strike)}</td>
              <td style={td}>{x.otmPct <= 0 ? `${(-x.otmPct).toFixed(1)}% ITM` : `${x.otmPct.toFixed(1)}% OTM`}</td><td style={td}>{n(x.bid)}</td><td style={td}>{n(x.ask)}</td>
              <td style={{ ...td, color: COL[(x.checks.find((c: Check) => c.id === 'spread')?.state ?? 'unknown') as State] }}>{pct(x.spreadPct)}</td>
              <td style={{ ...td, color: COL[(x.checks.find((c: Check) => c.id === 'iv')?.state ?? 'unknown') as State] }}>{x.iv == null ? '—' : `${(x.iv * 100).toFixed(0)}%${x.ivSource === 'implied' ? '*' : ''}`}</td>
              <td style={td}>{n(x.delta)}</td><td style={td}>{x.oi == null ? '—' : x.oi.toLocaleString('en-US')}</td><td style={td}>{x.volume == null ? '—' : x.volume.toLocaleString('en-US')}</td>
              <td style={td}>{n(x.breakEven)}</td><td style={td}>{x.movePct >= 0 ? '+' : ''}{pct(x.movePct)}</td>
              <td style={{ ...td, fontWeight: 800 }}>{x.probability == null ? '—' : `${Math.round(x.probability * 100)}%`}</td>
              <td style={td}>{cur}{Math.round(x.costPerContract).toLocaleString('en-US')}</td><td style={{ ...td, fontWeight: 800 }}>{x.score}</td>
              <td style={{ ...td, textAlign: 'left' }}>{x.checks.map((c: Check) => <Dot key={c.id} c={c} />)}</td>
            </tr>
            {open === k ? <tr><td colSpan={17} style={{ ...td, textAlign: 'left', whiteSpace: 'normal', background: 'var(--mc-bg-0, transparent)' }}>
              <CheckList checks={x.checks} />
              {x.exitLoss != null ? <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--mc-text-3)' }}>Selling straight after buying would lose about {cur}{Math.round(x.exitLoss).toLocaleString('en-US')} to the spread ((ask − bid) × {x.multiplier} × contracts).</div> : null}
            </td></tr> : null}
          </Fragment>; })}</tbody>
        </table>
        <div style={{ padding: '8px 14px', fontSize: 12, color: 'var(--mc-text-3)' }}>
          Score = share of the 10 rules passed (✓ 2, ! 1, ? 1, ✕ 0). * IV worked out from the mid price (the data source gave none). Probability of profit = chance the stock ends beyond break-even at expiry
          under the option&apos;s own implied volatility — what the market prices in, not a forecast. Index puts (hedge): 30–90 days, strike under 5% below the index.
        </div>
      </div> : null}
    </> : null}
  </div>;
}
