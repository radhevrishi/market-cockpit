// zzz1455 — lays today's screener figures and the Quality Preset over the season's results (pure: the server passes everything in).
import { companyNameKey, shownKey } from './india-shown-earlier';
import { entryStatus } from './entry-status';
import { deIndex } from './cb-metric-view';
import { stageIndex } from './cb-stage2';
import { extrasIndex, liquidityOf } from './cb-extras';
import { FILTER_DEFAULT, indiaPresetFilters, cbCriteriaCheck, serverBenchToCbEntries } from './conviction-filter-india';
import { US_FILTER_DEFAULT, usPresetFilters, usBenchFields, usCbCriteriaCheck } from './conviction-beats-us';
import {
  convictionParts, followThrough, isTop, newestPerCompany, phaseOf, sinceResult, sumPts,
  type Anchor, type BookItem, type BookMarket, type BookRow, type Live,
} from './results-book';
import { entryNow, resultGroup } from './entry-timing';

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** A stock-screener row → the figures the results pages show. */
export function liveOf(r: any, m: BookMarket): Live | null {
  if (!r) return null;
  const e = entryStatus(r), px = fin(r.px) && r.px > 0 ? r.px : fin(r.scanPx) && r.scanPx > 0 ? r.scanPx : null;
  const t = String(r.t || '').toUpperCase(), de = deIndex([r])[t]?.de ?? null, rs = fin(r.rsR) ? r.rsR : fin(r.rs) ? r.rs : null;
  return {
    px: px == null ? null : r2(px), chg: fin(r.chg) ? r2(r.chg) : null, st: fin(r.twSt) ? r.twSt : null, en: e.state, enl: e.label, enn: e.note, rdy: e.ready,
    s50: fin(r.sma50) ? r2(r.sma50) : null, s200: fin(r.sma200) ? r2(r.sma200) : null, rs, de, roce: fin(r.roceFY) ? r.roceFY : null, pl: fin(r.plg) ? r.plg : null, fsc: fin(r.fsc) ? r.fsc : null,
    fcfm: fin(r.fcfmT) ? r.fcfmT : fin(r.fcfmTTM) ? r.fcfmTTM : null, tv: liquidityOf(r, m).tradedValue,
  };
}

/** Does this card meet the Quality Preset (the same test, the same words as the Conviction Beats filter)? */
export function presetOf(card: any, snapRow: any, m: BookMarket): { ok: BookItem['ok']; miss: string[] } {
  if (!card) return { ok: null, miss: [] };
  try {
    const t = String(card.ticker || '').toUpperCase(), rows = snapRow ? [snapRow] : [];
    const de = deIndex(rows)[t], extra = { ...(de ? { de_ratio: de.de, de_basis: de.basis } : {}), ...(stageIndex(rows)[t] || {}), ...(extrasIndex(rows, m)[t] ? { cbx: extrasIndex(rows, m)[t] } : {}), ...(m === 'IN' && fin(snapRow?.plg) ? { pledged_pct: snapRow.plg } : {}) };
    const c = m === 'IN'
      ? cbCriteriaCheck({ ...serverBenchToCbEntries([{ ...card, roce: card.roce ?? snapRow?.roceFY ?? null }])[0], ...extra } as any, { ...FILTER_DEFAULT, ...indiaPresetFilters(null) })
      : usCbCriteriaCheck({ ...usBenchFields(card), ...extra } as any, { ...US_FILTER_DEFAULT, ...usPresetFilters() });
    return { ok: c.state, miss: (c.state === 'fail' ? c.failed : c.state === 'unknown' ? c.missing : []).slice(0, 5).map(String) };
  } catch { return { ok: null, miss: [] }; }
}

export interface ComposeInput {
  market: BookMarket; rows: readonly BookRow[]; snap: ReadonlyMap<string, any>; anchors: Readonly<Record<string, Anchor | null>>;
  /** full graded card of a top-grade row */ card: (r: BookRow) => any;
  /** latest close of the small-cap and the large-cap index */ index: { small: number | null; big: number | null };
  /** session days of the index, oldest first (counts the sessions since a result) */ sessions?: readonly string[];
}
export const anchorKey = (r: Pick<BookRow, 't' | 'fd'>) => `${r.t}|${r.fd}`;
export const LARGE: Record<BookMarket, number> = { IN: 30_000, US: 10_000 };

export function composeItem(r: BookRow, o: ComposeInput): BookItem {
  const s = o.snap.get(r.t), l = liveOf(s, o.market), a = o.anchors[anchorKey(r)] || null;
  const mc = fin(s?.mc) && s.mc > 0 ? Math.round(s.mc) : r.mc;
  const row: BookRow = { ...r, mc, a }; row.fs = followThrough(row, o.market);
  const since = sinceResult(a, l?.px ?? null, (r.mc ?? 0) >= LARGE[o.market] ? o.index.big : o.index.small);
  const cp = convictionParts(row, l, o.market);
  return { ...row, l, ...since, ph: phaseOf(l, since.sb), et: entryNow(a, l?.px, o.sessions || [], resultGroup(row, a?.x)), cp, pts: sumPts(cp), ...(isTop(r.tier) ? presetOf(o.card(r), s, o.market) : { ok: null, miss: [] }) };
}
export const composeBook = (o: ComposeInput): BookItem[] => newestPerCompany(o.rows).map((r) => composeItem(r, o));

/** India: a quarter is one card, on the first day it was shown with figures, under any symbol (the rule of the day view, zzz1264 / zzz1271). */
export function firstOfQuarter<T extends { t: string; c: string; q: string | null; d: string }>(rows: readonly T[]): T[] {
  const first = new Map<string, string>(), keys = (r: T) => [shownKey(r.t, r.q), companyNameKey(r.c, r.q)].filter((k): k is string => !!k);
  for (const r of rows) for (const k of keys(r)) { const d = first.get(k); if (!d || r.d < d) first.set(k, r.d); }
  return rows.filter((r) => keys(r).every((k) => first.get(k) === r.d));
}
