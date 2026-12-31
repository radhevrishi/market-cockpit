// The server exports comma-separated text. Workbook uploads still use XLSX
// in the Technicals tab. Keep the spreadsheet engine off the dashboard path.
import { parseCsv } from '@/lib/csv';
import { parseUSARow } from './usa-parse';
import type { USARow } from '@/lib/multibagger-usa-scoring';

const USA_EX = new Set(['NYSE', 'NASDAQ', 'NMS', 'ARCA', 'AMEX', 'BATS', 'OTC', 'NYSE ARCA', 'NYSEARCA']);
const IND_EX = new Set(['NSE', 'BSE']);

function yieldTurn(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return scheduler?.yield?.() ?? new Promise(resolve => setTimeout(resolve, 0));
}

export async function collectTechCsv(text: string, rows: { usa: USARow[]; ind: USARow[] }) {
  const [fields, ...records] = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!fields?.includes('Symbol') || !fields.includes('Exchange')) throw Error('Missing screener columns');
  let start = performance.now();
  for (const cells of records) {
    // Let navigation, paint and pending result requests interrupt long imports.
    if (performance.now() - start >= 8) { await yieldTurn(); start = performance.now(); }
    const raw: Record<string, string> = Object.create(null);
    for (let i = 0; i < fields.length; i++) raw[fields[i]] = cells[i] ?? '';
    const p = parseUSARow(raw);
    if (!p) continue;
    const ex = (p.exchange || '').toUpperCase();
    if (IND_EX.has(ex)) rows.ind.push(p);
    else if (USA_EX.has(ex)) rows.usa.push(p);
  }
  await yieldTurn();
}
