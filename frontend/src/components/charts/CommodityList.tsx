'use client';

import { useEffect, useState } from 'react';
import { COMMODITIES, commodityQuotesInCents, fmtDollarVolume } from '@/lib/commodities';
import { fetchJson, pollWhenVisible } from '@/lib/client-fetch';

interface Quote {
  symbol: string;
  price: number | null;
  change: number | null;
  asOf: string | null;
  dollarVolume: number | null;
  average20: number | null;
}
type CommodityRead = { ok: boolean; rows: Quote[]; stale?: boolean };
const fields = { dollarVolume: 'Dollar volume', average20: 'Avg $ volume · 20D', price: 'Price', change: 'Change' } as const;

export default function CommodityList({ onPick, selected }: { onPick?: (ticker: string) => void; selected?: string }) {
  const [data, setData] = useState<CommodityRead | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [sort, setSort] = useState<keyof typeof fields>('dollarVolume');
  const [group, setGroup] = useState('All');
  useEffect(() => {
    let alive = true;
    const load = () => {
      void fetchJson<CommodityRead>('/api/v1/commodities', { ttlMs: 120_000, timeoutMs: 25_000 }).then(({ data: j }) => {
        if (!j?.ok) throw Error('Commodity data unavailable');
        if (alive) { setData(j); setError(false); }
      }).catch(() => { if (alive) setError(true); });
    };
    const stop = pollWhenVisible(load, 300_000, { runImmediately: true });
    return () => { alive = false; stop(); };
  }, [retry]);
  const quotes = new Map(data?.rows.map(row => [row.symbol, row]));
  const rows = COMMODITIES.filter(c => group === 'All' || c.group === group)
    .map(c => ({ c, q: quotes.get(c.symbol) }))
    .sort((a, b) => (b.q?.[sort] ?? -Infinity) - (a.q?.[sort] ?? -Infinity) || a.c.name.localeCompare(b.c.name));
  return <section aria-label="Commodity futures" style={{ overflow: 'auto', padding: '6px 8px' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 8 }}>
      <label>Group <select aria-label="Commodity group" value={group} onChange={e => setGroup(e.target.value)}>
        {['All', 'Metals', 'Energy', 'Agriculture'].map(g => <option key={g}>{g}</option>)}
      </select></label>
      <label>Order <select aria-label="Commodity order" value={sort} onChange={e => setSort(e.target.value as keyof typeof fields)}>
        {Object.entries(fields).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      {!data && <small role="status">{error ? <>Quotes unavailable. <button type="button" onClick={() => { setError(false); setRetry(v => v + 1); }}>Retry</button></> : 'Loading quotes…'}</small>}
      {data && (data.stale || error) && <small role="status">Last available quotes</small>}
    </div>
    <table className="mc-cc-tbl" style={{ width: '100%', textAlign: 'left', fontSize: 12, borderSpacing: 6 }}>
      <thead><tr><th>Futures contract</th><th>Price</th><th>Change</th><th>Dollar volume</th><th>Avg $ volume · 20D</th></tr></thead>
      <tbody>{rows.map(({ c, q }) => <tr key={c.symbol}>
        <td>{onPick ? <button type="button" className="mc-cc-btn" aria-pressed={selected === c.symbol} onClick={() => onPick(c.symbol)}>{c.name}</button>
          : <a className="mc-mlink" href={`/charts?t=${encodeURIComponent(c.symbol)}&m=US&tf=D`}>{c.name}</a>}
          <small style={{ display: 'block', opacity: .8 }}>{c.symbol} · {q?.asOf || c.group}</small></td>
        <td>{q?.price == null ? '—' : (commodityQuotesInCents(c.symbol) ? '¢' : '') + q.price.toLocaleString('en-US', { maximumFractionDigits: 3 })}</td>
        <td>{q?.change == null ? '—' : (q.change > 0 ? '+' : '') + q.change.toFixed(2) + '%'}</td>
        <td title={c.unit}>{fmtDollarVolume(q?.dollarVolume)}</td><td>{fmtDollarVolume(q?.average20)}</td>
      </tr>)}</tbody>
    </table>
    <small>Estimated USD notional from front-month futures prices and contract volume.</small>
  </section>;
}
