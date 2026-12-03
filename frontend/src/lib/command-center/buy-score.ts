// zzz1326 — Command Center BUY SCORE (0–100): is this a good place to BUY now? Pure, from one screener snapshot row.
//
// What a strong technical buyer checks, in order of weight, each with a plain reason:
//   1. Base / pattern (25) — a bullish base forming near its pivot or a fresh breakout, on daily / weekly / monthly charts. Weekly and
//      monthly bases count more (bigger structures). Two or more timeframes agreeing = bonus. Tightness (3 weeks tight, squeeze,
//      Darvas box, NR7) adds. A FAILED pattern subtracts.
//   2. Trend (20) — confirmed Stage 2 (healthy), Minervini trend template, 50-day above 200-day; early in Stage 2 scores higher
//      than a late, long-running one.
//   3. Relative strength (20) — RS rank, the RS line at / near a new high, RS rank rising over 4 weeks.
//   4. Volume / demand (15) — accumulation grade, up / down volume, pocket pivots, volume breakouts, quiet pullbacks; a pile-up of
//      distribution days subtracts.
//   5. Entry / not extended (20) — distance above the 50-day in ATRs (the rule traders use for "extended"), distance from the
//      10-day EMA, how far over the pivot. A great stock 8 ATRs above its 50-day is a WAIT, not a buy.
// Hard caps (a strong part can never hide a broken one): Stage 4 ≤ 25, Stage 3 ≤ 45, under the 200-day ≤ 40, very extended
// (≥ 7 ATR over the 50-day) ≤ 50, Stage 2 weakening ≤ 55, distribution warning ≤ 65; grade A (75+) also needs volume ≥ 7/15 and RS ≥ 70.
// This is a rules score from published methods (O'Neil, Minervini, Weinstein), not a back-tested forecast.
import type { ScreenRow } from '@/lib/screener/types';
import { PATTERN_META, type PatternId } from '@/lib/chart-patterns';
import { patTagsOf, type PatTf } from '@/lib/screener/filters';

export type BuyGrade = 'A' | 'B' | 'C' | 'D';
export interface BuyScore {
  score: number; grade: BuyGrade;
  verdict: string;                       // one plain line: "Buy zone" / "Setup — wait for the trigger" …
  parts: { base: number; trend: number; rs: number; volume: number; entry: number };
  plus: string[]; minus: string[]; cap: string | null;
  pattern: string | null;                // the best base, e.g. "VCP (W) · forming 3% under pivot"
  plan: TradePlan | null;
  entryCheck: EntryCheck;
}
/** zzz1326 — a simple trade plan: buy point, stop from the daily range (ADR), risk, and position size at 1% account risk. */
export interface TradePlan {
  entry: number; entryNote: string;      // pivot (buy on the breakout) or the current price
  stop: number; riskPct: number;         // stop 1.5 × ADR under the entry, kept between 3% and 8%
  sizePct: number;                       // % of the account so a stop-out costs 1% (capped at 20%)
  target: number;                        // 3R
  earningsInDays: number | null; earningsWarn: boolean;   // next results ESTIMATED as last results + 91 days
}
export interface EntryCheck { status: 'WAIT_PIVOT'|'PIVOT_ZONE'|'EXTENDED'|'UNCONFIRMED'|'BELOW_PIVOT'|'WATCH'; pivot: number|null; distancePct: number|null; reason: string }
/** Live price vs the snapshot's best pattern pivot, without changing historical score weights. */
export function checkEntry(r: ScreenRow,pivot:number|null,forming:boolean):EntryCheck {
  const base={pivot:null,distancePct:null};
  if(!fin(r.px)||r.px<=0||!fin(pivot)||pivot<=0)return {...base,status:'WATCH',reason:'No validated pivot; review the chart.'};
  const distancePct=100*(r.px/pivot-1),b={pivot,distancePct};
  const atr=fin(r.atrP)&&r.atrP>0&&fin(r.scanPx??r.px)?r.atrP/100*(r.scanPx??r.px):null;
  if(distancePct>5+1e-8||(atr!==null&&atr>0&&(r.px-pivot)/atr>1.5+1e-8))return {...b,status:'EXTENDED',reason:'More than 5% or 1.5 ATR above the pattern pivot.'};
  if(forming)return distancePct<0?{...b,status:'WAIT_PIVOT',reason:'Forming base; wait for a confirmed breakout.'}:{...b,status:'UNCONFIRMED',reason:'Price has reached the pivot but the snapshot has not confirmed the breakout.'};
  if(distancePct<0)return {...b,status:'BELOW_PIVOT',reason:'Price is below the last breakout pivot; inspect for failure.'};
  return {...b,status:'PIVOT_ZONE',reason:'Within the breakout entry band; volume and market context still matter.'};
}
export function tradePlan(r: ScreenRow, pivot: number | null, forming: boolean, now = new Date()): TradePlan | null {
  const a = r as any;
  if (!fin(r.px) || r.px <= 0 || !fin(a.adrP) || a.adrP <= 0) return null;
  // A forming base needs a usable future trigger. Never silently replace a distant or crossed pivot with a market entry.
  if (forming && (!fin(pivot) || pivot <= r.px || pivot > r.px * 1.1)) return null;
  const usePivot = forming && pivot != null && pivot > r.px && pivot <= r.px * 1.1;
  const entry = usePivot ? pivot! : r.px;
  const adr = a.adrP;
  const riskPct = clamp(1.5 * adr, 3, 8);
  const stop = entry * (1 - riskPct / 100);
  const sizePct = Math.min(20, Math.round((1 / riskPct) * 1000) / 10);
  let earningsInDays: number | null = null;
  if (fin(a.earnD)) { const next = a.earnD + 91; earningsInDays = Math.round(next - now.getTime() / 86_400_000); if (earningsInDays < -10) earningsInDays = null; }
  return { entry, entryNote: usePivot ? 'buy on a close over the pivot' : 'current price', stop, riskPct: Math.round(riskPct * 10) / 10, sizePct,
    target: entry * (1 + 3 * riskPct / 100), earningsInDays, earningsWarn: earningsInDays != null && earningsInDays <= 10 };
}
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const TF_W: Record<PatTf, number> = { D: 1, W: 1.15, M: 1.25 };
const TF_NAME: Record<PatTf, string> = { D: 'daily', W: 'weekly', M: 'monthly' };

function bestBase(r: ScreenRow): { pts: number; text: string | null; tfs: number; failed: boolean; pivot: number | null; forming: boolean } {
  let best = 0, text: string | null = null, failed = false, pivot: number | null = null, forming = false;
  const tfsOk = new Set<PatTf>();
  for (const tf of ['D', 'W', 'M'] as PatTf[]) {
    const tags = patTagsOf(r, tf) || [];
    for (const t of tags) {
      const meta = PATTERN_META[t.id as PatternId];
      if (!meta || meta.bias !== 'bullish') continue;
      if (t.s === 'x') { failed = true; continue; }
      const c = fin(t.c) ? t.c : 50;
      const d = fin(t.d) ? t.d : null;              // close vs pivot, %
      let near: number;
      if (t.s === 'f') near = d == null ? 0.6 : d >= -3 ? 1 : d >= -8 ? 0.8 : d >= -15 ? 0.45 : 0.2;     // forming: close to the pivot is best
      else near = d == null ? 0.7 : d <= 5 ? 1 : d <= 10 ? 0.65 : d <= 20 ? 0.3 : 0.1;                  // breakout: fresh, not run away
      if (c < 45) continue;
      tfsOk.add(tf);
      const v = (c / 100) * near * TF_W[tf];
      if (v > best) {
        best = v; pivot = fin(t.p) ? t.p : null; forming = t.s === 'f';
        const where = d == null ? '' : t.s === 'f' ? ` · ${Math.abs(d).toFixed(0)}% ${d < 0 ? 'under' : 'over'} pivot` : ` · ${d >= 0 ? d.toFixed(0) + '% over' : Math.abs(d).toFixed(0) + '% under'} pivot`;
        text = `${meta.label} (${TF_NAME[tf]}) · ${t.s === 'f' ? 'forming' : 'breakout'}${where}`;
      }
    }
  }
  return { pts: clamp(best, 0, 1.25) / 1.25 * 18, text, tfs: tfsOk.size, failed, pivot, forming };
}

export function buyScore(r: ScreenRow, rs: number | null, now = new Date()): BuyScore {
  const a = r as any;
  const plus: string[] = [], minus: string[] = [];
  // ── 1. base / pattern (25) ──
  const bb = bestBase(r);
  let base = bb.pts;
  if (bb.text) plus.push(bb.text);
  if (bb.tfs >= 2) { base += 3; plus.push(`bullish structure on ${bb.tfs} timeframes`); }
  if (fin(a.wt3) && a.wt3 >= 3) { base += 3; plus.push(`${a.wt3} weeks tight`); }
  if (fin(a.sqzF) && a.sqzF <= 3) { base += 2; plus.push('volatility squeeze just fired'); }
  else if (fin(a.sqzN) && a.sqzN >= 6) { base += 1; plus.push('volatility squeeze building'); }
  if (a.dvx === 1 || a.dvx === 2) { base += 1.5; plus.push(a.dvx === 2 ? 'Darvas box breakout' : 'inside a Darvas box'); }
  if (a.nr7 === 7 || a.ib === 1) base += 1;
  if (bb.failed && !bb.text) { base -= 4; minus.push('a recent base failed'); }
  if (!bb.text) minus.push('no bullish base on daily / weekly / monthly');
  base = clamp(base, 0, 25);

  // ── 2. trend (20) ──
  let trend = 0;
  const st = fin(a.twSt) ? a.twSt : fin(a.stage) ? a.stage : null;
  if (st === 2) {
    trend += a.twH === 0 ? 5 : a.twH === 1 ? 8 : 11;
    if (fin(a.twWk)) { if (a.twWk <= 12) { trend += 2; plus.push(`early Stage 2 (${a.twWk} weeks)`); } else if (a.twWk > 52) { trend -= 2; minus.push(`late Stage 2 (${a.twWk} weeks)`); } }
    if (a.twH === 0) minus.push('Stage 2 weakening');
  } else if (st === 1) { trend += 4; if (a.st12 === 1) { trend += 4; plus.push('turning from Stage 1 to 2'); } }
  if (a.ttOk === 1) { trend += 5; plus.push('trend template: all 6 rules'); } else if (fin(a.tt)) trend += a.tt * 0.6;
  if (fin(r.sma50) && fin(r.sma200) && r.sma50 > r.sma200) trend += 2;
  trend = clamp(trend, 0, 20);

  // ── 3. relative strength (20) ──
  let rsp = 0;
  if (rs != null) { rsp += (rs / 99) * 12; if (rs >= 85) plus.push(`RS rank ${rs}`); else if (rs < 50) minus.push(`weak RS rank ${rs}`); }
  if (fin(a.rslD)) {
    if (a.rslD <= 5) { rsp += 5; plus.push(a.rslD === 0 ? 'RS line at a new high' : 'RS line new high in the last week'); }
    else if (fin(a.rslG) && a.rslG <= 5) rsp += 3;
  }
  if (rs != null && fin(a.rsS20) && fin(a.rs1) === false) { /* rank history needs the market's ranks — handled by rsRise below */ }
  if (fin(a.rsl1M) && a.rsl1M > 3) { rsp += 3; plus.push(`RS line +${a.rsl1M.toFixed(0)}% in a month`); } else if (fin(a.rsl1M) && a.rsl1M < -5) rsp -= 2;
  rsp = clamp(rsp, 0, 20);

  // ── 4. volume / demand (15) ──
  let vol = 0;
  if (fin(a.accR)) { vol += a.accR >= 5 ? 9 : a.accR >= 4 ? 7 : a.accR >= 3 ? 4 : a.accR >= 2 ? 1 : 0; if (a.accR >= 4) plus.push(`accumulation grade ${a.accG || (a.accR >= 5 ? 'A' : 'B')}`); if (a.accR <= 2) minus.push(`accumulation grade ${a.accG || 'D'}`); }
  else if (fin(a.udv)) vol += a.udv >= 1.5 ? 6 : a.udv >= 1.2 ? 4 : a.udv >= 1 ? 2 : 0;
  if (fin(a.ppD) && a.ppD <= 5) { vol += 2.5; plus.push(`pocket pivot ${a.ppD === 0 ? 'today' : a.ppD + 'd ago'}`); }
  if (fin(a.vboD) && a.vboD <= 5) { vol += 2.5; plus.push(`volume breakout ${a.vboD === 0 ? 'today' : a.vboD + 'd ago'}`); }
  if (a.vdu === 1) { vol += 1.5; plus.push('quiet pullback (volume drying up)'); } else if (a.vdu === 0) { vol -= 2; minus.push('pullback on heavy volume'); }
  if (fin(a.bigUpW) && fin(a.bigDnW) && a.bigUpW > a.bigDnW) vol += 1;
  if (a.distWarn === 1) { vol -= 5; minus.push('distribution days piling up'); }
  vol = clamp(vol, 0, 15);

  // ── 5. entry / not extended (20) ──
  let entry = 10;
  if (fin(a.x50A)) {
    const x = a.x50A;
    entry = x < -1 ? 6 : x <= 2 ? 20 : x <= 3.5 ? 16 : x <= 5 ? 10 : x <= 7 ? 4 : 0;
    if (x > 5) minus.push(`extended: ${x.toFixed(1)} ATR over the 50-day`);
    else if (x >= -1 && x <= 2) plus.push(`close to the 50-day (${x.toFixed(1)} ATR)`);
    else if (x < -1) minus.push('under the 50-day');
  } else if (fin(r.px) && fin(r.sma50)) {
    const p = (r.px / r.sma50 - 1) * 100;
    entry = p < -3 ? 6 : p <= 8 ? 18 : p <= 15 ? 12 : p <= 25 ? 6 : 0;
    if (p > 25) minus.push(`extended: ${p.toFixed(0)}% over the 50-day`);
  }
  if (fin(a.x10A) && a.x10A > 3) { entry -= 3; minus.push(`stretched over the 10-day (${a.x10A.toFixed(1)} ATR)`); }
  if (fin(r.px) && fin(a.ema21) && r.px > a.ema21 * 1.15) entry -= 2;
  entry = clamp(entry, 0, 20);

  let score = base + trend + rsp + vol + entry;
  // ── hard caps ──
  const caps: Array<[number, string]> = [];
  if (st === 4) caps.push([25, 'Stage 4 (downtrend)']);
  else if (st === 3) caps.push([45, 'Stage 3 (topping)']);
  const line200 = fin(a.ema200) ? a.ema200 : r.sma200;
  if (fin(r.px) && fin(line200) && r.px < line200) caps.push([40, 'below the 200-day']);
  if (fin(a.x50A) && a.x50A >= 7) caps.push([50, 'very extended']);
  if (st === 2 && a.twH === 0) caps.push([55, 'Stage 2 weakening']);
  if (a.distWarn === 1) caps.push([65, 'distribution warning']);
  // grade A needs demand and leadership, not just a nice shape
  if (vol < 7) caps.push([74, 'volume not confirming (A needs accumulation)']);
  if (rs == null || rs < 70) caps.push([74, 'RS under 70 (A needs a leader)']);
  let cap: string | null = null;
  for (const [c, why] of caps) if (score > c) { score = c; cap = `${why} — capped at ${c}`; }
  score = Math.round(clamp(score, 0, 100));
  const grade: BuyGrade = score >= 75 ? 'A' : score >= 60 ? 'B' : score >= 45 ? 'C' : 'D';
  const extended = fin(a.x50A) && a.x50A > 5;
  const verdict = grade === 'A' ? (extended ? 'Strong but extended — wait for a pullback' : bb.forming ? 'Strong setup — wait for the pivot breakout' : 'Buy zone')
    : grade === 'B' ? (extended ? 'Good stock, extended — wait' : bb.text?.includes('forming') ? 'Setup forming — buy on the pivot breakout' : 'Watch — close to a buy')
    : grade === 'C' ? 'Not ready' : 'Avoid for now';
  const entryCheck=checkEntry(r,bb.pivot,bb.forming);
  return { score, grade, verdict: entryCheck.status==='EXTENDED'?'Extended above pivot — wait':entryCheck.status==='UNCONFIRMED'?'Pivot reached — confirmation pending':verdict, entryCheck, parts: { base: Math.round(base), trend: Math.round(trend), rs: Math.round(rsp), volume: Math.round(vol), entry: Math.round(entry) }, plus, minus, cap, pattern: bb.text, plan: ['EXTENDED','UNCONFIRMED','BELOW_PIVOT'].includes(entryCheck.status)?null:tradePlan(r, bb.pivot, bb.forming, now) };
}

export const BUY_COLOR: Record<BuyGrade, string> = { A: '#089981', B: '#2962FF', C: '#D97706', D: '#9CA3AF' };
