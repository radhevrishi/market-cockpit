// zzz1313 — the Capex Tracker's automatic company rows (see auto-rows.ts). Reads our stored screener.in pages in pages of
// 300 (only the fields the capex sheet needs, so memory stays small), keeps capex-worthy companies, and remembers the answer
// for 3 hours (the pages are re-read about weekly; the capex news list changes a few times a day).
import { dbQuery } from '@/lib/db';
import { autoRowFromRaw, capexWorthy } from './auto-rows';
import type { Row } from '@/app/(dashboard)/capex-tracker/types';

export interface AutoRowsAnswer { ok: boolean; builtAt: string; rows: Row[]; read: number; kept: number; fromNews: number; notes: string[] }

const MEMO_MS = 3 * 3600_000;
const g = globalThis as any;
const MEMO: { at: number; v: AutoRowsAnswer } | null = g.__MC_CAPEX_AUTO__ ?? null;
let memo = MEMO;
let building: Promise<AutoRowsAnswer> | null = null;
export const AUTO_ROWS_MAX = 700;

export async function autoCapexRows(force = false): Promise<AutoRowsAnswer> {
  if (!force && memo && Date.now() - memo.at < MEMO_MS) return memo.v;
  if (building) return building;
  building = build().then((v) => { memo = { at: Date.now(), v }; g.__MC_CAPEX_AUTO__ = memo; return v; }).finally(() => { building = null; });
  return building;
}

async function build(): Promise<AutoRowsAnswer> {
  const notes: string[] = [];
  // companies on the capex news list (India) — always kept, whatever their own figures say
  let onNews = new Set<string>();
  try {
    const { capexBoard } = await import('./server');
    const b = await capexBoard('IN', 365);
    onNews = new Set(b.projects.map((p) => p.ticker.toUpperCase()));
  } catch (e: any) { notes.push(`capex news list not read: ${String(e?.message || e).slice(0, 80)}`); }
  const rows: Row[] = [];
  let read = 0, offset = 0;
  for (;;) {
    const page = await dbQuery<{ ticker: string; raw: any }>(
      `SELECT ticker, jsonb_build_object('T', payload->'raw'->'T', 'name', payload->'raw'->'name', 'sector', payload->'raw'->'sector',
         'industry', payload->'raw'->'industry', 'mcapCr', payload->'raw'->'mcapCr', 'cogsA', payload->'raw'->'cogsA', 'cash', payload->'raw'->'cash',
         'shp', payload->'raw'->'shp') AS raw
       FROM screener_store WHERE market = 'IN' AND kind = 'fund' AND payload ? 'raw' ORDER BY ticker LIMIT 300 OFFSET $1`, [offset]).catch(() => []);
    if (!page.length) break;
    offset += page.length; read += page.length;
    for (const p of page) {
      const t = String(p.ticker || '').toUpperCase();
      try {
        const row = autoRowFromRaw(p.raw, t);
        if (row && capexWorthy(row, onNews.has(t))) { if (onNews.has(t)) row['On Capex News'] = 'Y'; rows.push(row); }
      } catch { /* one bad page never stops the rest */ }
    }
    if (page.length < 300) break;
  }
  // most interesting first: on the news list, then building hardest (capex ÷ sales)
  rows.sort((a, b) => (b['On Capex News'] ? 1 : 0) - (a['On Capex News'] ? 1 : 0) || (Number(b['Capex/Sales %']) || 0) - (Number(a['Capex/Sales %']) || 0));
  const kept = rows.slice(0, AUTO_ROWS_MAX);
  if (rows.length > AUTO_ROWS_MAX) notes.push(`${rows.length} companies qualified — the ${AUTO_ROWS_MAX} building hardest are kept`);
  if (!read) notes.push('no stored company pages could be read');
  return { ok: read > 0, builtAt: new Date().toISOString(), rows: kept, read, kept: kept.length, fromNews: kept.filter((r) => r['On Capex News']).length, notes };
}
