'use client';
// zzz1402 — 5-line brief for the company open in the Command Center (lib/command-center/company-brief via /api/v1/command-center/brief).
import { useEffect, useState } from 'react';

interface Line { icon: string; label: string; text: string; tone?: 'pos' | 'neg' | 'muted' }
const KEY = 'mc:command-center:brief:v1';
const memo = new Map<string, Line[] | null>();
const COL = { pos: '#10B981', neg: '#EF4444', muted: 'var(--mc-text-3)' } as const;

export function CompanyBrief({ market, ticker }: { market: 'IN' | 'US'; ticker: string }) {
  const k = `${market}:${ticker}`;
  const [on, setOn] = useState(true);
  const [lines, setLines] = useState<Line[] | null | undefined>(() => memo.get(k));
  useEffect(() => { try { if (localStorage.getItem(KEY) === 'off') setOn(false); } catch { /* */ } }, []);
  useEffect(() => {
    if (!on) return;
    if (memo.has(k)) { setLines(memo.get(k)); return; }
    setLines(undefined);
    const ctl = new AbortController();
    const t = setTimeout(() => {
      void fetch(`/api/v1/command-center/brief?market=${market}&ticker=${encodeURIComponent(ticker)}`, { signal: ctl.signal })
        .then((r) => r.ok ? r.json() : null).then((j) => { const v = j?.ok ? j.lines as Line[] : null; memo.set(k, v); if (!ctl.signal.aborted) setLines(v); })
        .catch(() => { if (!ctl.signal.aborted) setLines(null); });
    }, 400);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [k, market, ticker, on]);
  const toggle = () => { const v = !on; setOn(v); try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* */ } };
  return <div className="mc-cc-brief" aria-label={`${ticker} company brief`} style={{ padding: '4px 8px', fontSize: 12.5, lineHeight: 1.45, borderTop: '1px solid var(--mc-border-1)' }}>
    <button type="button" className="mc-cc-btn" onClick={toggle} style={{ fontSize: 11.5 }}>{on ? '▾ Brief' : '▸ Brief'}</button>
    {on && (lines === undefined ? <span className="dim"> Reading the company…</span>
      : lines === null ? <span className="dim"> Brief unavailable.</span>
      : <div style={{ display: 'grid', gap: 2, marginTop: 3 }}>{lines.map((l) => <div key={l.label} style={{ color: l.tone === 'muted' ? COL.muted : undefined }}>
        <span aria-hidden>{l.icon}</span> <b style={{ color: l.tone && l.tone !== 'muted' ? COL[l.tone] : undefined }}>{l.label}:</b> {l.text}
      </div>)}</div>)}
  </div>;
}
