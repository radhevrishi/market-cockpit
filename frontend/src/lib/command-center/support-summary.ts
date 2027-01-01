import type { SupportDigest, SupportMatch, SupportScope } from './support-digest';

export function filterText(s:SupportScope) {
  return [
    s.smallMid ? 'Small & mid caps' : 'All sizes',
    s.liquidOnly ? 'Liquid only' : 'All liquidity levels',
    s.bothEMA ? 'Above both 50/200 EMA' : s.above200 ? 'Above 200 EMA' : 'No EMA filter',
    s.salesOnly && 'Quarterly sales YoY > 20%', 'Rejected stocks hidden',
  ].filter(Boolean).join(' · ');
}

// The two screens can overlap. Keep both pieces of evidence on one row.
export function supportRows(d:SupportDigest) {
  const long = new Map(d.twoHundred.map(r=>[r.ticker,r]));
  const rows:{stock:SupportMatch;fifty?:SupportMatch;twoHundred?:SupportMatch}[]=[];
  for (const stock of d.fifty) {
    rows.push({stock,fifty:stock,twoHundred:long.get(stock.ticker)});
    long.delete(stock.ticker);
  }
  for (const stock of long.values()) rows.push({stock,twoHundred:stock});
  return rows.sort((a,b)=>Number(!!b.twoHundred && !!b.fifty)-Number(!!a.twoHundred && !!a.fifty)
    || Math.abs(a.stock.gapPct)-Math.abs(b.stock.gapPct));
}
