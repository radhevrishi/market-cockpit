'use client';
// zzz1483 — watchlist names that have broken down (weekly Stage 4): leave the list with one click. Nothing is removed without the click.
import { useEffect, useState } from 'react';
import NavLink from '@/components/NavLink';
import { parseListSymbol } from '@/lib/instrument-id';
import { setWatch } from '@/lib/quick-run';
interface Row { t: string; m: 'IN' | 'US'; n: string }
const KEEP = 'mc:watch-cleanup:keep:v1';   // names he chose to keep: not offered again for 60 days (this browser only)
const kept = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEEP) || '{}') || {}; } catch { return {}; } };
export default function WatchCleanup({ tickers }: { tickers: readonly string[] }) {
  const [rows, setRows] = useState<Row[]>([]), [open, setOpen] = useState(false), [msg, setMsg] = useState(''), key = tickers.join(',');
  useEffect(() => {
    let on = true; if (!key) { setRows([]); return; }
    void (async () => {
      const out: Row[] = [], k = kept();
      for (const m of ['IN', 'US'] as const) {
        const ts = key.split(',').map(parseListSymbol).filter((p) => (p.m ?? 'IN') === m).map((p) => p.t); if (!ts.length) continue;
        const j = await fetch(`/api/v1/stock-screener?market=${m}&tickers=${encodeURIComponent(ts.join(','))}`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.json()).catch(() => null);
        for (const r of j?.rows || []) if (Number(r.twSt) === 4 && !(k[`${m}:${r.t}`] > Date.now())) out.push({ t: r.t, m, n: r.n || r.t });
      }
      if (on) setRows(out);
    })();
    return () => { on = false; };
  }, [key]);
  if (!rows.length) return msg ? <p role="status" style={{ fontSize: 14, margin: '6px 0 10px' }}>{msg}</p> : null;
  const drop = async (xs: Row[]) => { setMsg('Removing…'); const r = await setWatch(xs, false); setMsg(r.ok ? `${r.text} Type "undo" in the search box to take it back.` : r.text); if (r.ok) setRows(rows.filter((x) => !xs.includes(x))); };
  const keep = (xs: Row[]) => { const k = kept(); for (const x of xs) k[`${x.m}:${x.t}`] = Date.now() + 60 * 86_400_000; try { localStorage.setItem(KEEP, JSON.stringify(k)); } catch { /* asked again next time */ } setRows(rows.filter((x) => !xs.includes(x))); setMsg(''); };
  const b = { padding: '6px 12px', borderRadius: 8, border: '1px solid var(--mc-border-1, #c5cddb)', background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer' } as const;
  return (
    <section data-testid="watch-cleanup" style={{ border: '1px solid var(--mc-border-1, #d5dbe5)', borderRadius: 12, padding: '10px 14px', margin: '8px 0 12px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span style={{ fontSize: 15, flex: '1 1 260px' }}><b>{rows.length} name{rows.length > 1 ? 's' : ''} on this list {rows.length > 1 ? 'are' : 'is'} in a weekly downtrend (Stage 4).</b> A clean list is quicker to read.</span>
        <button type="button" style={b} onClick={() => setOpen(!open)}>{open ? 'Hide names' : 'Show names'}</button>
        <button type="button" style={b} onClick={() => void drop(rows)}>Remove all {rows.length}</button>
        <button type="button" style={b} title="Not offered again for 60 days" onClick={() => keep(rows)}>Keep them</button>
      </div>
      {open && rows.map((r) => <div key={`${r.m}:${r.t}`} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '6px 0', fontSize: 15 }}><NavLink href={`/stock-sheet?ticker=${encodeURIComponent(r.t)}&market=${r.m}`} style={{ flex: 1 }}>{r.n}</NavLink><button type="button" style={b} onClick={() => void drop([r])}>Remove</button><button type="button" style={b} onClick={() => keep([r])}>Keep</button></div>)}
      {msg && <p role="status" style={{ fontSize: 14, margin: '6px 0 0' }}>{msg}</p>}
    </section>
  );
}
