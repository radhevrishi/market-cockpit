// zzz938 — the stock screener snapshot for the page: every company with its figures, built once a day (lib/screener/us-build.ts).
// Public market data only.
// zzz1053 — read through the shared snapshot cache (lib/screener/snapshot-cache.ts: one read at a time, re-read only when a newer
// snapshot exists). Serialize once per snapshot and use an ETag. zzz1343: compressed by the route once per snapshot (sendText
// compressKey) — the production compression path was verified on 7 Dec (zzz1329a); no-transform keeps intermediaries out.
import { NextResponse } from 'next/server';
import { rsRanks } from '@/lib/screener/rs-rank';
import { ruleOf40Usable } from '@/lib/screener/pine';
import { kickBuild } from '@/lib/screener/run';
import { getPool } from '@/lib/db';
import { decisionPulse } from '@/lib/screener/decision-pulse';
import { extraForensic } from '@/lib/screener/in-extra';
import { getSnapshot, r40GuardedRows } from '@/lib/screener/snapshot-cache';
import { etagFor, sendSnapshot } from '@/lib/server-memo';
import { serverTiming } from '@/lib/server-timing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** zzz1045 — `?tickers=A,B` (≤ 400): only those companies' moving averages (a few KB, for the /watchlists "% from average" columns),
 *  never the whole 6 MB snapshot. */
const SLIM_KEYS = ['t', 'sma50', 'sma200', 'scanPx', 'scanAt', 'de', 'deFY'] as const;   // zzz1068: + debt ÷ equity for the Conviction Beats cards
const SLIM_EXTRA = ['ind', 'sec', 'n'] as const;   // zzz1192: industry / sector / name for Conviction Analytics
const SLIM_STAGE = ['twSt', 'twH', 'twWk', 'twDd', 'stage'] as const;   // zzz1207: Stage Analysis for the Conviction Beats "Stage 2" preset
// zzz1231: gross profit growth, Rule of 40, ROCE trend and liquidity (float / traded value) for the Conviction Beats cards
const SLIM_CB = ['gpQYoY', 'gpAYoY', 'revQYoY', 'fcfmTTM', 'fcfmAt', 'fcfmT', 'fcfmTAt', 'roceFY', 'roceP', 'flt', 'prom', 'plg', 'px', 'mc', 'avgVol30', 'avgVol10',
  'perf3M', 'perf1Y', 'ema21', 'hi52', 'chg', 'atrP'] as const;   // zzz1303: + today's change for the Entry Desk   // zzz1300: + 21-day EMA / 52-week high for the cockpit's moving-average entries   // zzz1262: 3-month / 1-year price move for the "already rewarded" check (lib/use-rewarded)
// zzz1310d — anchored VWAP (IPO / Earnings) for the Entry Desk and Company Lab
// zzz1331d — valuation figures for the Valuation Calculators' auto-fill (profit = market cap ÷ P/E, sales = market cap ÷ P/S)
const SLIM_VAL = ['pe', 'ps', 'niFY', 'revTTMYoY', 'epsTTMYoY', 'ebitdaTTMYoY'] as const;
const SLIM_PANEL = ['sec', 'ind', 'mc', 'px', 'stage', 'rsR', 'nmTTM', 'revTTMYoY', 'adv$', 'n'] as const;   // zzz1431: Command Center control panel
const SLIM_FR = ['fsc', 'fscH', 'fscAt', 'fscW', 'fscK', 'fscM', 'fscQ', 'fscN'] as const;   // zzz1419: forensic score (Transformational Gainers)
const SLIM_VWAP = ['avwapIpo', 'avwapIpoD', 'avwapIpoSt', 'pctFromIpoVwap', 'avwapErn', 'avwapErnD', 'avwapErnR', 'avwapErnSrc', 'avwapErnHow', 'avwapErnSt', 'avwapErnX', 'pctFromErnVwap'] as const;
async function slim(rows: any[] | undefined, builtAt: string | null | undefined, market: string, tickers: string[], view:string|null) {
  const want = new Set(tickers);
  const fields = view==='averages' ? ['t','sma50','sma200','scanAt']
    : view==='strength' ? ['t','perf3M','perf1Y']
    : view==='conviction' ? [...SLIM_KEYS,...SLIM_STAGE,...SLIM_CB,...SLIM_FR]
    : null;
  const keys = fields ?? [...SLIM_KEYS, ...SLIM_EXTRA, ...SLIM_STAGE, ...SLIM_CB, ...SLIM_VWAP, ...SLIM_VAL, ...SLIM_FR, ...SLIM_PANEL];
  const rs = !fields||view==='strength'?rsRanks(rows):null;
  const out = (rows || []).filter(r=>r&&want.has(String(r.t).toUpperCase())).map(r=>{
    const o:Record<string,unknown>=Object.fromEntries(keys.filter(k=>r[k]!=null).map(k=>[k,r[k]]));
    const k=rs?.get(String(r.t).toUpperCase());
    if(k!=null)o.rs=k;
    return o;
  });
  // zzz1449 — India companies outside the screener list (SME, BSE only): their forensic score alone, kept apart from `rows`
  const have = new Set(out.map((r) => String(r.t).toUpperCase()));
  const forensicOnly = market === 'IN' && (!fields || view==='conviction') ? await extraForensic(tickers.filter((t) => !have.has(t))) : [];
  return NextResponse.json({ ok: true, market, builtAt: builtAt ?? null, rows: out, ...(forensicOnly.length ? { forensicOnly } : {}) }, { headers: { 'Cache-Control': 'private, max-age=300' } });
}
export async function GET(req: Request) {
  const t = serverTiming();
  const sp = new URL(req.url).searchParams;
  const market = sp.get('market') === 'IN' ? 'IN' : 'US';
  const slimTickers = (sp.get('tickers') || '').split(',').map((t) => t.trim().toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/, '').replace(/\.(NS|BO)$/, '')).filter(Boolean).slice(0, 400);
  const snap = await t.time('snapshot', () => getSnapshot(market));
  if (!snap && !getPool()) return NextResponse.json({ ok: false, error: 'database not available' }, { status: 503 });
  if (!snap) {
    // nothing built yet (or no database): start the first build now in the background (it takes several minutes) instead of
    // waiting for the schedule
    const started = kickBuild(market);
    return NextResponse.json({ ok: true, market, builtAt: null, rows: [], building: started, notes: [started ? 'The first build is running now — open this page again in about 10 minutes.' : 'The first build has not finished yet — it runs on a schedule.'], sources: [] });
  }
  if (!slimTickers.length && sp.get('view')==='stamp') {
    return NextResponse.json({ok:true,market,builtAt:snap.builtAt},{headers:{'Cache-Control':'private, no-store'}});
  }
  // zzz991 — snapshots built before the Rule of 40 guard: blank the tiny-base artefacts here too
  const rows = r40GuardedRows(snap, ruleOf40Usable);
  if (!slimTickers.length && sp.get('view')==='pulse') {
    return NextResponse.json({ok:true,...decisionPulse(rows,market,snap.builtAt??null)},
      {headers:{'Cache-Control':'private, no-store'}});
  }
  if (slimTickers.length || sp.has('tickers')) return slim(rows as any[], snap.builtAt, market, slimTickers, sp.get('view'));
  const rowsOnly = sp.get('view')==='rows';
  const slot = 'stock-screener-'+market+(rowsOnly?'-rows':'-full');
  const version = etagFor(slot, snap.builtAt, rowsOnly?'':JSON.stringify(snap.meta ?? null));
  return sendSnapshot(req,slot,version,()=>{
    const metadata=rowsOnly?{}:{checkedAt:snap.meta?.checkedAt ?? null,notes:snap.meta?.notes || [],sources:snap.meta?.sources || []};
    // Keep the next-session EMA inputs on the shared server snapshot only.
    const publicRows = rows.map(({ reclaimClose, reclaimSeed, ...row }) => row);
    return JSON.stringify({ok:true,market,builtAt:snap.builtAt,rows:publicRows,...metadata});
  },t);
}
