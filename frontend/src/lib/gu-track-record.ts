// zzz1332 — a company's guidance TRACK RECORD: how often it raised, repeated or cut its guidance in the last two years, and, for guided
// full years that are now reported, whether it delivered (actual growth vs the final guided range). Inputs: the growth-guidance
// ledger entries for the company (lib/growth-guidance-ledger, append-only) and the yearly figures the focus list already reads
// (SkyFacts.years: India screener.in, USA SEC). Pure — no network. The strongest credibility signal: a company that meets or beats
// what it says deserves more trust in its next guide; one that cuts or misses deserves less.
import type { PeriodSeries } from '@/lib/gu-skygold-facts';
import { parseFy } from '@/lib/gu-opportunity';

export interface TrackEntry { date: string; metric: string; period: string; periodKind?: string; low: number | null; high: number | null; revision?: string; withdrawn?: boolean }
export interface TrackYear { metric: string; period: string; low: number; high: number | null; actual: number; result: 'BEAT' | 'MET' | 'MISSED' }
export type TrackLabel = 'RELIABLE' | 'MIXED' | 'UNRELIABLE' | 'NEW';
export interface TrackRecord {
  raised: number; repeated: number; cut: number; guides: number;
  beat: number; met: number; missed: number; years: TrackYear[];
  label: TrackLabel; text: string;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const plabel = (l: string) => { const x = /([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(l || ''); const m = x ? MONTHS.indexOf(x[1].toUpperCase()) + 1 : 0; return x && m ? { m, y: Number(x[2]) } : null; };
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r1 = (v: number) => Math.round(v * 10) / 10;
/** a miss needs the actual to fall more than this many points below the bottom of the final guided range */
export const MISS_TOLERANCE_PTS = 2;

/** Pure. `fyEndMonth`: India 3, USA the company's own (SkyFacts.fyEndMonth). `now` decides what is inside the two-year window. */
export function trackRecord(entries: readonly TrackEntry[] | null | undefined, years: PeriodSeries | null | undefined, fyEndMonth: number | null | undefined, now: Date): TrackRecord {
  const since = new Date(now.getTime() - 730 * 86_400_000).toISOString().slice(0, 10);
  const es = (entries || []).filter((e) => e && typeof e.date === 'string' && e.date >= since);
  // one count per document date and kind (a filing that raised both sales and profit is one raise)
  const days = (pred: (e: TrackEntry) => boolean) => new Set(es.filter(pred).map((e) => e.date)).size;
  const raised = days((e) => e.revision === 'RAISED');
  const cut = days((e) => e.revision === 'LOWERED' || e.revision === 'WITHDRAWN' || !!e.withdrawn);
  const repeated = days((e) => e.revision === 'MAINTAINED');
  const guides = new Set(es.map((e) => e.date)).size;

  // delivery of finished guided full years: the LAST guide given for that year against the reported growth
  const E = fyEndMonth || 3;
  const out: TrackYear[] = [];
  const finals = new Map<string, TrackEntry>();
  for (const e of es) {
    if (!/^(REVENUE|PAT|EPS)$/.test(e.metric) || !fin(e.low)) continue;
    if (e.periodKind && !/^(FY|CY)$/.test(e.periodKind)) continue;
    const k = `${e.metric}|${e.period}`; const cur = finals.get(k);
    if (!cur || e.date > cur.date) finals.set(k, e);
  }
  for (const e of finals.values()) {
    if (e.withdrawn || e.revision === 'WITHDRAWN') continue;
    const fy = parseFy(e.period);
    if (fy.endYear == null || fy.span !== 1 || fy.part) continue;
    const yEnd = Date.UTC(fy.endYear, E, 0);
    if (yEnd > now.getTime() - 30 * 86_400_000) continue;   // year not finished (or results not out yet)
    if (!years) continue;
    const at = (y: number) => years.labels.findIndex((l) => { const p = plabel(l); return !!p && p.m === E && p.y === y; });
    const i = at(fy.endYear), j = at(fy.endYear - 1);
    if (i < 0 || j < 0) continue;
    const arr = e.metric === 'REVENUE' ? years.sales : years.pat;
    const a = arr[i], b = arr[j];
    if (!fin(a) || !fin(b) || b <= 0) continue;
    const actual = r1((a / b - 1) * 100);
    const low = e.low as number, high = fin(e.high) ? e.high : null;
    const result: TrackYear['result'] = actual >= (high ?? low) + 0.5 ? 'BEAT' : actual >= low - MISS_TOLERANCE_PTS ? 'MET' : 'MISSED';
    out.push({ metric: e.metric, period: e.period, low, high, actual, result });
  }
  out.sort((x, y) => x.period.localeCompare(y.period));
  const beat = out.filter((y) => y.result === 'BEAT').length, met = out.filter((y) => y.result === 'MET').length, missed = out.filter((y) => y.result === 'MISSED').length;

  const delivered = beat + met;
  let label: TrackLabel;
  if (!guides && !out.length) label = 'NEW';
  else if (missed + cut >= 2 || (missed >= 1 && delivered === 0) || (cut >= 1 && raised === 0 && delivered === 0)) label = 'UNRELIABLE';
  else if ((delivered >= 1 && missed === 0 && cut === 0) || (raised >= 2 && cut === 0 && missed === 0)) label = 'RELIABLE';
  else if (guides <= 1 && !out.length) label = 'NEW';
  else label = 'MIXED';

  const parts: string[] = [];
  if (out.length) parts.push(`delivered ${delivered} of ${out.length} finished guided year${out.length === 1 ? '' : 's'}${beat ? ` (${beat} beat)` : ''}`);
  if (raised) parts.push(`raised ${raised}×`); if (repeated) parts.push(`repeated ${repeated}×`); if (cut) parts.push(`cut ${cut}×`);
  const text = label === 'NEW' ? 'too little guidance history to judge (under 2 years of records)'
    : `${label === 'RELIABLE' ? 'Reliable' : label === 'UNRELIABLE' ? 'Unreliable' : 'Mixed'} track record in 2 years: ${parts.join(' · ') || `${guides} guide${guides === 1 ? '' : 's'} on record`}`;
  return { raised, repeated, cut, guides, beat, met, missed, years: out, label, text };
}

export const TRACK_META: Record<TrackLabel, { label: string; color: string }> = {
  RELIABLE: { label: '✓ Reliable', color: '#15803D' }, MIXED: { label: '◐ Mixed', color: '#B45309' },
  UNRELIABLE: { label: '✗ Unreliable', color: '#B91C1C' }, NEW: { label: '· New', color: '#6B7280' },
};
