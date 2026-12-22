// zzz1422 — the TRADES section of an IBKR activity statement (CSV). Pure: text in, dated trades out. The positions import never
// reads these rows, and this reader never touches positions, so an old statement can be read for its trades only.
import { dedupeTrades, splitFactor, tradeIdentity, type Trade } from '../tradebook/core';
import { normalizeUsTicker, parseNum, splitLine } from './import';

export interface UsTradesRead { trades: Trade[]; from: string | null; to: string | null; /** rows of other kinds or currencies, and rows that could not be read */ other: number; unread: number }
const H = (s: string) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');

export function parseUsTrades(text: string): UsTradesRead {
  let head: string[] = []; const orders: Trade[] = [], fills: Trade[] = []; let other = 0, unread = 0;
  for (const line of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!/^"?Trades"?,/.test(line)) continue;
    const c = splitLine(line, ',');
    if (c[1] === 'Header') { head = c.map(H); continue; }
    if (c[1] !== 'Data' || !head.length) continue;   // SubTotal / Total rows
    const at = (...n: string[]) => { for (const x of n) { const i = head.indexOf(x); if (i >= 0) return c[i] ?? ''; } return ''; };
    const kind = H(at('datadiscriminator'));
    if (kind !== 'order' && kind !== 'trade') continue;   // closed lots repeat the sale
    const cat = at('assetcategory');
    if ((cat && (!/stock|etf|equit/i.test(cat) || /option|future|warrant|cfd/i.test(cat))) || at('currency').toUpperCase() !== 'USD') { other++; continue; }
    const symbol = normalizeUsTicker(at('symbol')), m = /^(\d{4}-\d{2}-\d{2})[,; ]*(\d{2}:\d{2}:\d{2})?/.exec(at('datetime')), q = parseNum(at('quantity')), price = parseNum(at('tprice', 'tradeprice', 'price'));
    if (!symbol || !m || !q || !price || price < 0) { unread++; continue; }
    const t: Trade = { key: '', isin: symbol, symbol, date: m[1], exchange: 'US', segment: 'EQ', side: q > 0 ? 'buy' : 'sell', qty: Math.abs(q), price, orderId: '', tradeId: '', time: m[2] || null };
    t.key = tradeIdentity(t); (kind === 'order' ? orders : fills).push(t);
  }
  const trades = dedupeTrades(orders.length ? orders : fills), d = trades.map((t) => t.date).sort();   // fills are parts of the orders
  return { trades, from: d[0] ?? null, to: d[d.length - 1] ?? null, other, unread };
}

/** A second statement adds only the trades not on file yet. */
export function mergeUsTrades(old: readonly Trade[], add: readonly Trade[]): { trades: Trade[]; added: number } {
  const trades = dedupeTrades([...old, ...add]).sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')));
  return { trades, added: trades.length - dedupeTrades([...old]).length };
}
/** Yahoo's splits, only where the trade prices agree with the adjusted closes (an unread or wrong split would invent shares). */
export function tradesFitPrices(trades: readonly Trade[], closeOn: (day: string) => number | null, splits: Parameters<typeof splitFactor>[1]): boolean {
  const r = trades.map((t) => { const c = closeOn(t.date); return c ? t.price / splitFactor(t.date, splits) / c : null; }).filter((x): x is number => x != null).sort((a, b) => a - b);
  return r.length > 0 && r[0] > 0.7 && r[r.length - 1] < 1.45;
}
