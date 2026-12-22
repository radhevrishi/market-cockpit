// zzz1438 — what the quick stock card (right-click on a ticker) shows. Pure, tested. Figures come from the stock-screener row and
// the live quote, the same two sources as the watchlists and the Command Center.
import { stageText, sizeOf, sizeOfUs } from './portfolio-health';
export type Mkt = 'IN' | 'US';
export interface QuickRow { t: string; n?: string; sec?: string; ind?: string; mc?: number; px?: number; chg?: number; scanAt?: string; twSt?: number; twH?: number; twWk?: number; rs?: number; pe?: number; de?: number; revQYoY?: number; sma50?: number; sma200?: number; hi52?: number }

/** Market from the exchange name or the ticker's ending; null = not known, so both are asked. */
export function marketOf(symbol: string, exchange?: string | null): Mkt | null {
  const s = symbol.toUpperCase(), x = (exchange || '').toUpperCase();
  if (/^(NSE|BSE|IN|INDIA)$/.test(x) || /\.(NS|BO)$/.test(s) || /^\d{5,7}$/.test(s)) return 'IN';
  return /^(NASDAQ|NYSE|AMEX|US|USA)$/.test(x) ? 'US' : null;
}
export const bareTicker = (s: string) => s.trim().toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/, '').replace(/\.(NS|BO)$/, '');

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const signed = (v: number, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}%`;
export function capText(mc: number | undefined, m: Mkt): string {
  if (!ok(mc) || mc <= 0) return '—';
  const size = m === 'IN' ? sizeOf(mc) : sizeOfUs(mc);
  const v = m === 'IN' ? `₹${Math.round(mc).toLocaleString('en-IN')} Cr` : mc >= 1e6 ? `$${(mc / 1e6).toFixed(2)}T` : mc >= 1000 ? `$${(mc / 1000).toFixed(1)}B` : `$${Math.round(mc)}M`;
  return size ? `${v} · ${size}` : v;
}
export function quickFacts(r: QuickRow | null, m: Mkt, last: number | null): { label: string; value: string }[] {
  if (!r) return [];
  const px = last ?? r.px ?? null, vs = (line?: number) => ok(px) && ok(line) && line > 0 ? signed((px / line - 1) * 100) : '—';
  return [
    { label: 'Company size', value: capText(r.mc, m) },
    { label: 'Weekly stage', value: stageText({ stage: r.twSt ?? null, health: r.twH ?? null, weeks: r.twWk ?? null }).text },
    { label: 'Strength rank (1–99)', value: ok(r.rs) ? String(Math.round(r.rs)) : '—' },
    { label: 'Against 50-day average', value: vs(r.sma50) },
    { label: 'Against 200-day average', value: vs(r.sma200) },
    { label: 'Against 52-week high', value: vs(r.hi52) },
    { label: 'Sales, last quarter', value: ok(r.revQYoY) ? `${signed(r.revQYoY)} on last year` : '—' },
    { label: 'P/E', value: ok(r.pe) && r.pe > 0 ? r.pe.toFixed(1) : '—' },
    { label: 'Debt ÷ equity', value: ok(r.de) ? (r.de >= 50 ? 'not meaningful' : r.de.toFixed(2)) : '—' },
  ];
}
