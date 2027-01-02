// zzz1330e — India FILING ARCHIVE: every NSE announcement that matters, stored per day in Postgres (filing_archive), so a company's
// event history (Command Center → Events) can be read for up to a year. NSE's dated call returns the WHOLE exchange for a day, which is
// exactly what the archive wants; its per-company call stopped filtering by company (Dec 2026).
// Job `filing-archive-in`: today + yesterday every run, then a back-fill of older days (cursor in KV) until 365 days are stored.
import { classifyNse, nseTimeToIso, type FeedEvent } from './event-feed';
import { namesOtherCompany } from '@/lib/filing-leak';

const BACKFILL_KEY = 'filing-archive:v1:backfill';
const KEEP_DAYS = 365;
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const istDay = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);

/** Pure: NSE rows of one day → archive rows (only importance ≥ 1, only rows dated on that day). */
export function archiveRowsOf(rows: readonly any[], day: string | null): { rows: Array<[string, string, string, string, string, string, number, string | null, string, string | null, string | null]>; offDay: number } {
  const out: Array<[string, string, string, string, string, string, number, string | null, string, string | null, string | null]> = [];
  let offDay = 0;
  for (const r of rows) {
    const sym = String(r?.symbol || '').toUpperCase();
    const at = nseTimeToIso(String(r?.an_dt || r?.sort_date || ''));
    if (!sym || !at) continue;
    if (namesOtherCompany(r.attchmntText, r.sm_name || null, sym)) continue;   // zzz1368 — another company's filing line
    const d = istDay(Date.parse(at));
    if (day && d !== day) { offDay++; continue; }
    const c = classifyNse(String(r.desc || ''), String(r.attchmntText || ''));
    if (c.importance < 1) continue;
    const url = typeof r.attchmntFile === 'string' && /^https?:\/\//.test(r.attchmntFile) ? r.attchmntFile : null;
    const id = `NSE:${r.seq_id || `${sym}:${at}:${String(r.desc || '').slice(0, 30)}`}`;
    out.push([id, 'IN', sym, at, d, c.kind, c.importance, c.tone, c.title, String(r.attchmntText || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null, url]);
  }
  return { rows: out, offDay };
}

async function storeDay(day: string): Promise<{ ok: boolean; stored: number; read: number; note?: string; ignored?: boolean }> {
  const { nseApiFetch } = await import('@/lib/nse');
  const { dbQuery } = await import('@/lib/db');
  const j = await nseApiFetch(`/api/corporate-announcements?index=equities&from_date=${ddmmyyyy(day)}&to_date=${ddmmyyyy(day)}`, 600_000);
  const list = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : null;
  if (!list) return { ok: false, stored: 0, read: 0, note: 'NSE did not answer' };
  let { rows, offDay } = archiveRowsOf(list, day);
  // zzz1332 — NSE now ignores the date range and sends its latest ~2,500 filings (2–3 days). Those rows are still real filings with
  // their own time stamps: each is filed under ITS OWN date (was: the whole answer thrown away, so the archive never filled).
  const ignored = list.length > 0 && offDay > list.length * 0.5;
  if (ignored) rows = archiveRowsOf(list, null).rows;
  for (let i = 0; i < rows.length; i += 200) {
    const part = rows.slice(i, i + 200);
    const vals = part.map((_, k) => `(${Array.from({ length: 11 }, (_, c) => `$${k * 11 + c + 1}`).join(',')})`).join(',');
    await dbQuery(`INSERT INTO filing_archive (id,market,symbol,at,d,kind,importance,tone,title,text,url) VALUES ${vals} ON CONFLICT (id) DO NOTHING`, part.flat());
  }
  return { ok: true, stored: rows.length, read: list.length, ignored, note: ignored ? `NSE ignored the date (${offDay} of ${list.length} rows from other days) — filed under their own dates` : undefined };
}

export async function runFilingArchive(budgetMs = 6 * 60_000): Promise<{ ok: boolean; days: string[]; stored: number; notes: string[] }> {
  const { ensureSchema } = await import('@/lib/db-migrate');
  if (!(await ensureSchema().catch(() => false))) return { ok: false, days: [], stored: 0, notes: ['no database'] };
  const { kvGet, kvSet } = await import('@/lib/kv');
  const t0 = Date.now(), notes: string[] = [], days: string[] = [];
  let stored = 0;
  const today = istDay(Date.now());
  // BSE and NSE fail independently. Preserve the rolling BSE feed before
  // its next refresh even when the dated NSE endpoint ignores the window.
  try{
    const {persistBseUpdates}=await import('./bse-archive');
    const added=await persistBseUpdates(new Date(t0));
    if(added)notes.push('BSE additions '+added);
  }catch{notes.push('BSE archive update unavailable');}
  try{
    const {refreshListingIndex}=await import('../screener/early-history');
    await refreshListingIndex();
  }catch{notes.push('BSE instrument refresh incomplete');}
  const recent = [today, istDay(Date.now() - 86_400_000), istDay(Date.now() - 2 * 86_400_000)];
  let nseIgnores = false;
  for (const d of recent) {
    if (nseIgnores) break;   // one whole-exchange answer already filed every day it covers
    const r: { ok: boolean; stored: number; read: number; note?: string; ignored?: boolean } = await storeDay(d).catch((e) => ({ ok: false, stored: 0, read: 0, note: String(e?.message || e) }));
    days.push(d); stored += r.stored; if (!r.ok) notes.push(`${d}: ${r.note}`); else if (r.ignored) { nseIgnores = true; notes.push(r.note!); }
  }
  // back-fill older days, newest first, weekdays only (no filings at weekends worth a call)
  let cur = (await kvGet<string>(BACKFILL_KEY).catch(() => null)) || recent[2];
  const oldest = istDay(Date.now() - KEEP_DAYS * 86_400_000);
  while (!nseIgnores && Date.now() - t0 < budgetMs && cur > oldest) {
    cur = istDay(Date.parse(cur) - 86_400_000 + 1);
    const wd = new Date(cur + 'T00:00:00Z').getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const r: { ok: boolean; stored: number; read: number; note?: string; ignored?: boolean } = await storeDay(cur).catch((e) => ({ ok: false, stored: 0, read: 0, note: String(e?.message || e) }));
    if (!r.ok) { notes.push(`back-fill ${cur}: ${r.note}`); cur = istDay(Date.parse(cur) + 86_400_000); break; }
    // NSE sends only its latest days whatever date is asked, so asking further back adds nothing: stop and keep the cursor
    if (r.ignored) { notes.push(`back-fill stopped at ${cur}: NSE serves only its latest days; history fills forward from now`); cur = istDay(Date.parse(cur) + 86_400_000); break; }
    days.push(cur); stored += r.stored;
  }
  await kvSet(BACKFILL_KEY, cur, 400 * 86_400).catch(() => 0);
  // keep one year
  await (await import('@/lib/db')).dbQuery('DELETE FROM filing_archive WHERE d < $1::date', [oldest]).catch(() => 0);
  return { ok: stored > 0 || notes.every((n) => !/did not answer|Error|error/.test(n)), days, stored, notes };
}

/** A company's archived filings since `from` (YYYY-MM-DD), as feed events. */
export async function archivedFilings(symbol: string, from: string): Promise<FeedEvent[] | null> {
  try {
    const { ensureSchema } = await import('@/lib/db-migrate');
    if (!(await ensureSchema())) return null;
    const { dbQuery } = await import('@/lib/db');
    const rows = await dbQuery<any>("SELECT id,at,d::text AS d,kind,importance,tone,title,text,url FROM filing_archive WHERE market='IN' AND symbol=$1 AND d >= $2::date ORDER BY at DESC LIMIT 600", [symbol.toUpperCase(), from]);
    return rows.map((r0) => {
      // zzz1408 — rows keep the kind they were stored with, so an old rule's mistakes stayed for a year (an exchange clarification request
      // shown as "Results filed"). NSE's category is not stored, so only the safe correction is applied on read, from the filing's own line.
      const c = classifyNse('', String(r0.text || ''));
      if ((r0.kind === 'RESULTS' && /^Exchange query/.test(c.title)) || (r0.kind === 'FUNDRAISE' && /^Money put into its own subsidiary/.test(c.title))) return { ...r0, kind: c.kind, importance: c.importance, tone: c.tone, title: c.title };
      return r0;
    }).filter((r) => r.importance >= 1).map((r) => ({ id: r.id, date: r.d, at: new Date(r.at).toISOString(), kind: r.kind, importance: r.importance, tone: r.tone || null, title: r.title, detail: r.text, url: r.url, source: 'NSE' as const }));
  } catch { return null; }
}
