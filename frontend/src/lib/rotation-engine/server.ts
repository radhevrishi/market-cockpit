// zzz1424 — Rotation & Leadership: the server builder. Joins what the site already holds — the stock-screener snapshot, the theme
// board, the Market Leadership reading and the FII / DII record — and calls no new data provider. One build serves both markets'
// page and the daily feed; a small state per completed session is kept so tomorrow can be compared with today.
import { getSnapshot } from '../screener/snapshot-cache';
import { closeConfirmed } from '../screener/research';
import { sessionOfRows } from '../screener/strong-close';
import { yieldToServer } from '../screener/yield';
import { rsScore } from '../screener/rs-rank';
import type { ScreenRow } from '../screener/types';
import { kvGet, kvMGet, kvSet } from '../kv';
import { swrGet, type SwrResult } from '../swr-cache';
import { THEME_ROTATION_KEY, THEME_ROTATION_LAST_KEY } from '../theme-rotation/cache-key';
import { benchBars, buildMarket, LR_VERSION, type MarketPayload } from '../market-leadership/server';
import type { Bars } from '../market-leadership/core';
import { ENGINE_VERSION, LIQUID, type Mkt, type PartKey } from './config';
import { addMainNames, buildGroups, industryId, sectorId, regionOf, themeOf, type Member } from './groups';
import { marketState } from './regime';
import { isNum, offHigh, percentiles, PERF_FIELD, scoreRow, type BenchRet, type Horizon } from './score';
import { buildSignals, smartLists, stateOf, type DayState } from './signals';
import { addTrack, trackOf, TRACK_WINDOW, type TrackStore } from './track';
import type { FeedDay, MarketBar, RotationPayload, StockRow } from './types';

const DAY = 86_400_000;
const isoDay = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);
const r1 = (v: number | null | undefined) => (isNum(v) ? Math.round(v * 10) / 10 : null);

function closeFor(b: Bars | null | undefined, session: string): number | null {
  if (!b) return null;
  const close = b.c[b.d.lastIndexOf(session)];
  return isNum(close) && close > 0 ? close : null;
}

const DAYS: Record<Horizon, number> = { m1: 30, m3: 90, m6: 180, y1: 365 };
const HORIZONS = Object.keys(DAYS) as Horizon[];

/** Index return over the same calendar windows as the screener's performance figures (from the close before that day's session). */
export function benchReturns(b: Bars, session: string): BenchRet {
  const out: BenchRet = {}, last = closeFor(b, session);
  if (!last || !Number.isFinite(Date.parse(session))) return out;
  for (const h of HORIZONS) {
    const target = new Date(Date.parse(session) - DAYS[h] * DAY).toISOString().slice(0, 10);
    let i = -1; while (i + 1 < b.d.length && b.d[i + 1] <= target) i++;
    out[h] = i >= 1 && isNum(b.c[i - 1]) && b.c[i - 1] > 0 ? Math.round((last / b.c[i - 1] - 1) * 10_000) / 100 : null;
  }
  return out;
}

const BANDS = [2, 5, 10, 20];
/** India: closed exactly at a price band and at the very end of the day's range = locked, the price is not a free market price. */
export function circuitLocked(r: Pick<ScreenRow, 'sesChg' | 'dcr'>, m: Mkt): boolean {
  const c = r.sesChg;
  if (m !== 'IN' || !isNum(c)) return false;
  const near = BANDS.some((b) => Math.abs(c) <= b + 0.02 && Math.abs(c) >= b - 0.12);
  return near && (!isNum(r.dcr) || (c > 0 ? r.dcr >= 99.5 : r.dcr <= 0.5));
}

export interface Picked { rows: ScreenRow[]; session: string; have: number; of: number; left: RotationPayload['left'] }
/** The liquid companies as of the last completed session. What is left out is counted, by reason. */
export function pickRows(all: readonly ScreenRow[], m: Mkt): Picked | null {
  const ses = sessionOfRows(all);
  if (!ses) return null;
  const left = { illiquid: 0, stale: 0, conflict: 0, noScore: 0, circuit: 0 }, rows: ScreenRow[] = [], lim = LIQUID[m];
  for (const raw of all) {
    const r = closeConfirmed(raw);
    if (!isNum(r.px) || r.px <= 0 || !isNum(r.mc) || r.mc < lim.mc || !isNum(r['adv$']) || r['adv$'] < lim.adv) { left.illiquid++; continue; }
    // Off-session prices cannot contribute to this session’s percentiles, breadth or signals.
    if (!isNum(r.sesD) || r.sesD !== ses.sesD) { left.stale++; continue; }
    if (r.pxConflict) { left.conflict++; continue; }
    // Screener returns for recent listings start at the IPO. A shorter return is not
    // comparable to a full index window. Preserve the underlying screener snapshot.
    if (isNum(r.ipoD) && r.ipoD > r.sesD - DAYS.y1) {
      const row = { ...r };
      for (const h of HORIZONS) if (r.ipoD > r.sesD - DAYS[h]) row[PERF_FIELD[h]] = null;
      rows.push(row);
    } else rows.push(r);
  }
  return { rows, session: isoDay(ses.sesD), have: ses.have, of: ses.of, left };
}

const PARTS: PartKey[] = ['rs', 'stage', 'inst', 'base', 'growth'];
export async function scoreAll(rows: readonly ScreenRow[], m: Mkt, bench: BenchRet, pause: () => Promise<void> = yieldToServer): Promise<Member[]> {
  const pct = Object.fromEntries(HORIZONS.map((h) => [h, percentiles(rows.map((r) => r[PERF_FIELD[h]]))])) as Record<Horizon, Array<number | null>>;
  const rank = (v: Array<number | null | undefined>) => percentiles(v).map((x) => (x == null ? null : Math.max(1, Math.min(99, Math.round(1 + x * 0.98)))));
  const now = rank(rows.map((r) => rsScore(r))), wk1 = rank(rows.map((r) => r.rsS5)), wk4 = rank(rows.map((r) => r.rsS20));
  await pause();
  const over = (r: ScreenRow, h: Horizon) => { const p = r[PERF_FIELD[h]], b = bench[h]; return isNum(p) && isNum(b) ? r1(p - b) : null; };
  const vs = (r: ScreenRow, avg: number | null | undefined) => (isNum(avg) && avg > 0 ? r1((r.px! / avg - 1) * 100) : null);
  // Some feeds supply only industry labels. Choose a single taxonomy for
  // the entire panel so a sector isn't split between two naming schemes.
  const labelled = rows.filter(r => sectorId(r.sec)).length;
  const estimateSectors = labelled < rows.length * 0.6
    && rows.filter(r => sectorId(r.tvSec)).length > labelled;
  const out: Member[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (i && i % 400 === 0) await pause();
    const r = rows[i];
    const sc = scoreRow(r, m, { m1: pct.m1[i], m3: pct.m3[i], m6: pct.m6[i], y1: pct.y1[i] }, bench);
    const fl: string[] = [];
    if (circuitLocked(r, m)) fl.push('circuit');
    if (isNum(r.fsc) && r.fsc <= 40) fl.push('danger');
    const s: StockRow = {
      t: r.t, n: r.n || r.t, priceDate: isNum(r.sesD) ? isoDay(r.sesD) : undefined, ex: r.exch?.[0] ?? (m === 'IN' ? 'NSE' : null), th: themeOf(r, m), ind: industryId(r.ind), sec: sectorId(estimateSectors ? r.tvSec : r.sec),
      ...(estimateSectors ? { sectorEstimated: true } : {}),
      mc: Math.round(r.mc!), adv: r1(r['adv$'])!, px: r.px!, chg: isNum(r.sesChg) ? Math.round(r.sesChg * 100) / 100 : null,
      s: sc.score, cov: sc.cov, p: Object.fromEntries(PARTS.map((k) => [k, [sc.parts[k].pts, sc.parts[k].max]])) as StockRow['p'], cap: sc.cap?.why ?? null,
      rs: now[i], rs1: wk1[i], rs4: wk4[i], x1: over(r, 'm1'), x3: over(r, 'm3'), x6: over(r, 'm6'), x12: over(r, 'y1'),
      st: r.twSt ?? null, h: r.twH ?? null, wk: r.twWk ?? null,
      acc: r.accG ?? null, udv: isNum(r.udv) ? Math.round(r.udv * 100) / 100 : null, vr: isNum(r.rvol) ? Math.round(r.rvol * 100) / 100 : null, vb: r.vboD ?? null, vq: r.vdu ?? null, dl: r1(r.dlv10), dc: r1(r.dlvChg),
      dd: r1(offHigh(r)), ct: r.ctrS ?? null, ctl: r1(r.ctrDL), ctp: r1(r.ctrTp), bo: r.ctrBo ?? null,
      rev: r1(r.revQYoY), revT: r1(r.revTTMYoY), eps: r1(r.epsQYoY), epsT: r1(r.epsTTMYoY),
      v50: vs(r, r.sma50), v200: vs(r, r.sma200), fl,
    };
    out.push({ row: r, s });
  }
  return out;
}

const DAYS_KEY = (m: Mkt) => `re:days:v1:${m}`, DAY_KEY = (m: Mkt, d: string) => `re:day:v1:${m}:${d}`;
const FEED_KEY = (m: Mkt) => `re:feed:v1:${m}`, TRACK_KEY = (m: Mkt) => `re:track:v1:${m}`;
const KEEP_S = 120 * 86_400;

async function flows(): Promise<MarketBar['flows']> {
  try {
    const { readDaily } = await import('../fii-dii/store');
    const rows = (await readDaily(new Date(Date.now() - 20 * DAY).toISOString().slice(0, 10))).filter((r) => r.fiiNet != null || r.diiNet != null);
    if (!rows.length) return null;
    const last = rows[rows.length - 1], five = rows.slice(-5);
    const sum = (k: 'fiiNet' | 'diiNet') => (five.length === 5 && five.every((r) => r[k] != null) ? Math.round(five.reduce((a, r) => a + (r[k] as number), 0)) : null);
    const whole = (v: number | null) => (v == null ? null : Math.round(v));
    return { d: last.date, fii: whole(last.fiiNet), dii: whole(last.diiNet), fii5: sum('fiiNet'), dii5: sum('diiNet') };
  } catch { return null; }
}

const marketOf = (m: Mkt) => swrGet<MarketPayload>({ key: `leadership-risk:v${LR_VERSION}:${m}`, freshMs: 30 * 60_000, maxStaleMs: 3 * DAY, waitMs: 45_000, build: () => buildMarket(m), isUsable: (v) => !!v && !!v.regime }).then((r) => r.value).catch(() => null);

type Board = { themes?: unknown[]; asOf?: string; benchmark?: { name?: string } };
/** Today's theme board; when its 6-hour copy has run out, the last good one (its time is in `boardAt`). */
async function boardOf(m: Mkt): Promise<Board | null> {
  const now = await kvGet<Board>(THEME_ROTATION_KEY(regionOf(m))).catch(() => null);
  return now?.themes?.length ? now : kvGet<Board>(THEME_ROTATION_LAST_KEY(regionOf(m))).catch(() => null);
}

export async function buildRotation(m: Mkt): Promise<RotationPayload> {
  const [snap, lr, board, fl, bars500, bars50] = await Promise.all([
    getSnapshot(m), marketOf(m), boardOf(m),
    m === 'IN' ? flows() : Promise.resolve(null), benchBars(m === 'IN' ? '^CRSLDX' : '^GSPC', m), m === 'IN' ? benchBars('^NSEI', m) : Promise.resolve(null),
  ]);
  if (!snap?.rows?.length) throw new Error('no screener snapshot');
  const pick = pickRows(snap.rows, m);
  if (!pick || pick.rows.length < 100) throw new Error('too few liquid companies in the snapshot');
  const notes: string[] = [];
  const useFallback = !closeFor(bars500.bars, pick.session) && !!closeFor(bars50?.bars, pick.session);
  const bars = useFallback ? bars50!.bars : closeFor(bars500.bars, pick.session) ? bars500.bars : null;
  const benchName = m === 'US' ? 'S&P 500' : useFallback ? 'Nifty 50' : 'Nifty 500';
  if (!bars) notes.push('No matching index close. Strength uses ranks inside the market only. Relative returns are unavailable.');
  else if (useFallback) notes.push('Nifty 500 has no matching session. Relative returns use the Nifty 50.');
  const bench = bars ? benchReturns(bars, pick.session) : {};
  const members = await scoreAll(pick.rows, m, bench);
  await yieldToServer();
  const themes = Array.isArray(board?.themes) ? (board!.themes as Parameters<typeof buildGroups>[2]) : null;
  if (!themes?.length) notes.push('The theme board is not built yet: themes are placed from their members only, without a trail.');
  addMainNames(members, m);
  const groups = buildGroups(members, m, themes);
  const left = { ...pick.left, noScore: members.filter((x) => x.s.s == null).length, circuit: members.filter((x) => x.s.fl.includes('circuit')).length };

  const primary = (m === 'IN' ? lr?.benches.find((b) => b.name === 'Nifty 500') : null) ?? lr?.bench ?? null;
  const br = lr?.breadth ?? null;
  const bar: MarketBar = {
    ...marketState(primary, br, lr?.health ?? null),
    benches: (lr?.benches || []).map((b) => ({ name: b.name, vs20: b.vs20, vs50: b.vs50, vs200: b.vs200, d1: b.ret.d1, m1: b.ret.m1, m3: b.ret.m3, dd: b.dd, last: b.last })),
    breadth: br ? { n: br.n, a20: br.a20, a50: br.a50, a200: br.a200, a50p: br.a50Prev, adv: br.adv, dec: br.dec, nh: br.nh, nl: br.nlKnown ? br.nl : null, st2: br.stage2 } : null,
    flows: fl,
  };

  // ── compare with earlier sessions, then keep this one ──
  const stocks = members.map((x) => x.s), today = stateOf(pick.session, stocks, groups);
  let days: string[] = [], feed: FeedDay[] = [], track: TrackStore = {}, readable = true;
  try { [days, feed, track] = await Promise.all([kvGet<string[]>(DAYS_KEY(m)), kvGet<FeedDay[]>(FEED_KEY(m)), kvGet<TrackStore>(TRACK_KEY(m))]).then(([a, b, c]) => [a || [], b || [], c || {}]); }
  catch { readable = false; notes.push('The record of earlier sessions could not be read: changes are measured from the snapshot alone.'); }
  const before = days.filter((d) => d < pick.session).sort();
  const old = before.find((d) => TRACK_WINDOW(d, pick.session) && !track[d]) ?? null;
  const want = [before[before.length - 1], before[before.length - 5], old].map((d) => d ?? null);
  const got = want.some(Boolean) ? await kvMGet<DayState>(want.filter((d): d is string => !!d).map((d) => DAY_KEY(m, d))).catch(() => [] as Array<DayState | null>) : [];
  const stateBy = new Map(got.filter((x): x is DayState => !!x?.d).map((x) => [x.d, x]));
  const at = (d: string | null) => (d ? stateBy.get(d) ?? null : null);
  const { sig, more } = buildSignals({ m, members, groups, prev: at(want[0]), week: at(want[1]) });
  const lists = smartLists(members, groups, sig, m);
  feed = [{ d: pick.session, sig, more }, ...feed.filter((x) => x?.d && x.d !== pick.session)].sort((a, b) => b.d.localeCompare(a.d)).slice(0, 20);
  const oldState = at(old);
  if (oldState) track = addTrack(track, oldState, snap.rows);
  // a session is kept only when most companies have reached it (early builds after the close are still missing many)
  if (readable && pick.have >= pick.of * 0.8) {
    await Promise.all([
      kvSet(DAY_KEY(m, pick.session), today, KEEP_S),
      kvSet(DAYS_KEY(m), [...new Set([...before, pick.session, ...days])].sort().slice(-90), KEEP_S),
      kvSet(FEED_KEY(m), feed, KEEP_S),
      ...(oldState ? [kvSet(TRACK_KEY(m), track, 800 * 86_400)] : []),
    ]).catch(() => { notes.push('Today could not be stored for tomorrow’s comparison.'); });
  }
  return { v: ENGINE_VERSION, market: m, session: pick.session, builtAt: new Date().toISOString(), snapshotAt: snap.builtAt, boardAt: board?.asOf ?? null, boardBenchmark: board?.benchmark?.name, benchName, indexClose: bars ? pick.session : undefined, bench, bar, stocks, groups, feed, lists, track: trackOf(track), left, notes };
}

export function getRotation(m: Mkt, force = false): Promise<SwrResult<RotationPayload>> {
  return swrGet<RotationPayload>({ key: `rotation-engine:v${ENGINE_VERSION}:${m}`, freshMs: 20 * 60_000, maxStaleMs: 4 * DAY, force, waitMs: 50_000, build: () => buildRotation(m), isUsable: (v) => !!v?.stocks?.length });
}
