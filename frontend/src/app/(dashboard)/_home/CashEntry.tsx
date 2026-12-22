'use client';
// zzz1416 — India cash typed in on Home (Zerodha's files hold trades only). Kept in the Portfolio page's own cash list under one id.
import { useState } from 'react';
const KEY = 'mc_portfolio_cash_positions_v1', ID = 'home-zerodha-cash';
export function readCashEntry(): { amount: number; at: number } | null {
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); const x = Array.isArray(a) ? a.find((c: any) => c?.id === ID) : null; return x ? { amount: Number(x.amount) || 0, at: Date.parse(x.addedAt) || 0 } : null; } catch { return null; }
}
export default function CashEntry({ onSaved }: { onSaved: (total: number) => void }) {
  const [was, setWas] = useState(readCashEntry);
  const [edit, setEdit] = useState(false); const [v, setV] = useState(''); const [err, setErr] = useState('');
  const days = was ? Math.floor((Date.now() - was.at) / 86_400_000) : null;
  const save = () => {
    const n = Number(v.replace(/[₹,\s]/g, '')); if (!v.trim() || !Number.isFinite(n) || n < 0) { setErr('Enter the amount in rupees'); return; }
    try {
      const a = JSON.parse(localStorage.getItem(KEY) || '[]'), next = [...(Array.isArray(a) ? a : []).filter((c: any) => c?.id !== ID), { id: ID, label: 'Zerodha cash (entered on Home)', amount: n, addedAt: new Date().toISOString() }];
      localStorage.setItem(KEY, JSON.stringify(next)); setWas({ amount: n, at: Date.now() }); setEdit(false); setErr(''); onSaved(next.reduce((s: number, c: any) => s + (Number(c?.amount) || 0), 0));
    } catch { setErr('Could not be saved in this browser'); }
  };
  const btn = { border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-cyan)', borderRadius: 999, padding: '1px 10px', fontSize: 13.5, fontWeight: 700, cursor: 'pointer' } as const;
  if (!edit) return <span data-testid="home-cash">{days != null && days > 7 ? <span style={{ color: 'var(--mc-warn)' }}>entered {days} days ago </span> : days != null ? <span>entered {days === 0 ? 'today' : `${days} d ago`} </span> : null}<button type="button" style={btn} onClick={() => { setV(was ? String(was.amount) : ''); setEdit(true); }}>{was ? 'Update cash' : 'Enter Zerodha cash'}</button></span>;
  return <span><label>₹ <input autoFocus inputMode="decimal" aria-label="Zerodha cash in rupees" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEdit(false); }} style={{ width: 120, fontSize: 14, padding: '2px 8px', borderRadius: 8, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)' }} /></label> <button type="button" style={btn} onClick={save}>Save</button> <button type="button" style={btn} onClick={() => setEdit(false)}>Cancel</button>{err ? <span role="alert" style={{ color: 'var(--mc-warn)' }}> {err}</span> : null}</span>;
}
