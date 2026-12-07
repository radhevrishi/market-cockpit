'use client';
// zzz1333 — "Screens" status (System → Screens). The owner's screener.in screens and lists are built from OUR OWN India Stock
// Screener data (lib/screener/screenerin-server via /api/v1/screener-data), so nothing here needs the screener.in login any more.
// This page shows each screen: how many companies it holds today, where its list comes from, the rule it runs, and a CSV download.
// The old "Sync Screener.in CSVs" GitHub workflow and its trigger route were removed.
import Link from 'next/link';
import { useEffect, useState } from 'react';

type FileEntry = { name: string; displayName: string; rows: number; source: string; note: string | null; kind: 'screen' | 'portfolio' | 'watchlist'; query: string | null; customQuery: boolean; screenerInCount: number | null };
type Manifest = { lastSync: string; files: FileEntry[]; source?: string };

const cell: React.CSSProperties = { padding: '7px 10px', borderBottom: '1px solid var(--mc-border, #e5e7eb)', fontSize: 13, verticalAlign: 'top' };

export default function ScreensStatusPage() {
  const [m, setM] = useState<Manifest | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/v1/screener-data', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`)))
      .then((j: Manifest) => setM(j))
      .catch((e) => setErr(String(e)));
  }, []);
  const ago = m?.lastSync ? Math.round((Date.now() - Date.parse(m.lastSync)) / 60_000) : null;
  return (
    <div style={{ padding: 20, maxWidth: 1200 }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 6px' }}>🧾 Screens — built from our own data</h1>
      <p style={{ fontSize: 13.5, color: 'var(--mc-text-dim, #6b7280)', margin: '0 0 14px', lineHeight: 1.5 }}>
        Your screener.in screens and lists now run on the app&apos;s own India Stock Screener (every listed company, rebuilt hourly).
        No screener.in login is used. Edit a screen&apos;s rule on <Link href="/screener-screens" style={{ color: 'var(--mc-cyan, #0891b2)' }}>Screener screens</Link>.
      </p>
      {err && <div style={{ color: 'var(--mc-bearish, #b91c1c)', fontSize: 13 }}>Could not load the screens ({err}). Reload in a minute.</div>}
      {!m && !err && <div style={{ fontSize: 13, color: 'var(--mc-text-dim, #6b7280)' }}>Building screens…</div>}
      {m && (
        <>
          <div style={{ fontSize: 13, marginBottom: 10 }}>
            <b>{m.files.length}</b> screens and lists · data as of {m.lastSync ? new Date(m.lastSync).toLocaleString() : '—'}{ago != null ? ` (${ago < 120 ? `${ago} min` : `${Math.round(ago / 60)} h`} ago)` : ''}
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ textAlign: 'left', fontSize: 12, color: 'var(--mc-text-dim, #6b7280)' }}>
                <th style={cell}>Screen</th><th style={cell}>Companies today</th><th style={cell}>screener.in had</th><th style={cell}>Where the list comes from</th><th style={cell}>Download</th>
              </tr>
            </thead>
            <tbody>
              {m.files.map((f) => (
                <tr key={f.name}>
                  <td style={cell}>
                    <b>{f.displayName}</b> <span style={{ fontSize: 11, color: 'var(--mc-text-dim, #6b7280)' }}>{f.kind}{f.customQuery ? ' · your rule' : ''}</span>
                    {f.query && (
                      <div><button type="button" onClick={() => setOpen(open === f.name ? null : f.name)} style={{ fontSize: 11.5, color: 'var(--mc-cyan, #0891b2)', background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>{open === f.name ? 'Hide rule' : 'Show rule'}</button>
                        {open === f.name && <pre style={{ fontSize: 11.5, whiteSpace: 'pre-wrap', margin: '4px 0 0' }}>{f.query}</pre>}</div>
                    )}
                  </td>
                  <td style={{ ...cell, fontWeight: 700, color: f.rows ? undefined : 'var(--mc-warn, #b45309)' }}>{f.rows}</td>
                  <td style={cell}>{f.screenerInCount ?? '—'}</td>
                  <td style={cell}>{f.source}{f.note ? <div style={{ fontSize: 11.5, color: 'var(--mc-text-dim, #6b7280)' }}>{f.note}</div> : null}</td>
                  <td style={cell}><a href={`/api/v1/screener-data?file=${encodeURIComponent(f.name)}`} download={f.name} style={{ color: 'var(--mc-cyan, #0891b2)' }}>CSV</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
