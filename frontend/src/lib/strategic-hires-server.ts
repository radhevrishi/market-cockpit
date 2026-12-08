// zzz1354 — Strategic Hires from our own filing archive (NSE appointment filings).
// The live news feed carries almost no appointment filings, so this reads the
// archive (kind MGMT, title Appointment), reads each new filing's PDF once
// (short text kept 180 days in KV) and keeps senior roles only. No AI.
import { createHash } from 'crypto';
import { dbQuery } from './db';
import { kvMGet, kvSet } from './kv';
import { extractFirstPdf } from './pdf-text-extractor';
import { getSnapshot } from './screener/snapshot-cache';
import { hireOf, isAppointment, SENIOR_ROLE_RE, type HireRow } from './strategic-hires';

const PDF_KEY = (u: string) => `hire-pdf:v1:${createHash('sha1').update(u).digest('hex').slice(0, 20)}`;
const KEEP_CHARS = 8000;
const MEMO_MS = 20 * 60_000;

export interface HiresAnswer {
  ok: boolean; builtAt: string; items: Array<HireRow & { company: string | null }>;
  counts: { archiveRows: number; read: number; waiting: number; readNow: number; senior: number; tier1: number };
  archiveFrom: string | null; note?: string;
}

let memo: { at: number; v: HiresAnswer } | null = null;
let inflight: Promise<HiresAnswer> | null = null;

export function strategicHires(opts: { force?: boolean; readBudget?: number; timeMs?: number } = {}): Promise<HiresAnswer> {
  if (!opts.force && memo && Date.now() - memo.at < MEMO_MS) return Promise.resolve(memo.v);
  if (inflight) return inflight;
  inflight = build(opts.readBudget ?? 15, opts.timeMs ?? 25_000)
    .then((v) => { memo = { at: Date.now(), v }; return v; })
    .finally(() => { inflight = null; });
  return inflight;
}

async function build(readBudget: number, timeMs: number): Promise<HiresAnswer> {
  const t0 = Date.now();
  let rows: Array<{ symbol: string; at: any; title: string; text: string | null; url: string | null }> = [];
  try {
    rows = await dbQuery(
      `SELECT symbol, at, title, text, url FROM filing_archive
        WHERE market='IN' AND kind='MGMT' AND title='Appointment' AND d >= current_date - 365
        ORDER BY at DESC LIMIT 4000`);
  } catch (e: any) {
    return { ok: false, builtAt: new Date().toISOString(), items: [], counts: { archiveRows: 0, read: 0, waiting: 0, readNow: 0, senior: 0, tier1: 0 }, archiveFrom: null, note: `filing archive not readable: ${String(e?.message || e).slice(0, 120)}` };
  }
  const norm = rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
  // Read the PDF only when the filing line names a senior role or names none at all.
  const wanted = norm.filter((r) => r.url && (SENIOR_ROLE_RE.test(r.text || '') || !/\b(?:director|officer|secretary|auditor|head|manager)\b/i.test(r.text || '')));
  const keys = wanted.map((r) => PDF_KEY(r.url!));
  const pdfText = new Map<string, string>();
  const known = new Set<string>();
  for (let i = 0; i < keys.length; i += 200) {
    const vals = await kvMGet<{ t: string }>(keys.slice(i, i + 200)).catch(() => [] as any[]);
    vals.forEach((v, j) => { if (v && typeof v.t === 'string') { known.add(wanted[i + j].url!); if (v.t) pdfText.set(wanted[i + j].url!, v.t); } });
  }
  let readNow = 0;
  for (const r of wanted) {
    if (readNow >= readBudget || Date.now() - t0 > timeMs) break;
    if (known.has(r.url!)) continue;
    readNow++;
    const ext = await extractFirstPdf([r.url!]).catch(() => null);
    const t = ext?.text ? ext.text.replace(/\s+/g, ' ').slice(0, KEEP_CHARS) : '';
    known.add(r.url!);
    if (t) pdfText.set(r.url!, t);
    await kvSet(PDF_KEY(r.url!), { t }, t ? 180 * 86400 : 3 * 86400).catch(() => {});
  }
  const names = new Map<string, string>();
  try { const snap = await getSnapshot('IN'); for (const s of snap?.rows || []) if ((s as any).t) names.set(String((s as any).t).toUpperCase(), String((s as any).n || '')); } catch { /* names are optional */ }
  const items: HiresAnswer['items'] = [];
  const seen = new Set<string>();
  for (const r of norm) {
    const pdf = r.url ? pdfText.get(r.url) || null : null;
    if (!pdf && !isAppointment(`${r.title}. ${r.text || ''}`)) continue;
    const company = names.get(String(r.symbol).toUpperCase()) || null;
    const h = hireOf(r, pdf, company);
    if (!h) continue;
    const k = `${h.symbol}|${h.role}|${h.person || h.at.slice(0, 10)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ ...h, company });
  }
  const waiting = wanted.filter((r) => !known.has(r.url!)).length;
  return {
    ok: true, builtAt: new Date().toISOString(), items,
    counts: { archiveRows: norm.length, read: known.size, waiting, readNow, senior: items.length, tier1: items.filter((x) => x.tier1).length },
    archiveFrom: norm.length ? norm[norm.length - 1].at.slice(0, 10) : null,
  };
}
