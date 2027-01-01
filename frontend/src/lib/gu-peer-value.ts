// zzz1430 — fair value against comparable companies. Pure: no fetch, no storage, no AI.
//
// The older estimate (gu-fair-value) multiplies the company's figures with fixed sector multiples. Over 5 years of US filings its upside said
// little about what the shares did next, and it had no number for 4 of 10 companies. This one asks the market itself: what do investors pay
// today for one unit of yearly sales, given a company's net margin, operating margin, sales growth and sector? One regression over all small
// and mid caps of the market answers that; a company far below its line is cheap for what it earns and how it grows.
//
//   ln(market value ÷ sales) = a + b1·max(net margin, 0) + b2·min(net margin, 0) + b3·sales growth + b4·max(operating margin, 0) + sector
//   fair price = price · exp(line − actual)        range = ± one typical error of the line
//
// Fitted robustly (Huber weights, small ridge), refitted from the screener's own table, so every company is measured with the same figures.
// Test (487 US companies, Q1 2023–Q3 2026): rank link with the next 26 weeks +0.060, against +0.042 for the old estimate. See PEER_TEST.
import { isFinancialText } from './gu-fair-value';

export type PeerMarket = 'IN' | 'US';
export interface PeerRow { t: string; mc?: number | null; ps?: number | null; nmTTM?: number | null; opmTTM?: number | null; revTTMYoY?: number | null; revAYoY?: number | null; sec?: string | null; ind?: string | null }
export interface PeerModel { market: PeerMarket; n: number; r2: number; err: number; b: number[]; groups: string[]; med: { ps: number; nm: number; g: number } }
export interface PeerValue { gapPct: number; lowPct: number; highPct: number; fairPs: number; ps: number; n: number; r2: number; line: string }
export const PEER_BAND: Record<PeerMarket, [number, number]> = { US: [100, 10_000], IN: [100, 30_000] };   // the owner's small and mid caps ($M / ₹ Cr)
export const PEER_TEST = { names: 487, quarters: 15, from: 'Q1 2023', to: 'Q3 2026', ic26: 0.060, oldIc26: 0.042 };
export const PEER_MIN = 200;

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clip = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const group = (m: PeerMarket, r: PeerRow) => (m === 'US' ? r.sec : r.ind) || 'Other';
const features = (r: PeerRow): number[] | null => {
  const g = fin(r.revTTMYoY) ? r.revTTMYoY : r.revAYoY; if (!fin(r.nmTTM) || !fin(g)) return null;
  const nm = clip(r.nmTTM, -60, 40);
  return [1, Math.max(nm, 0), Math.min(nm, 0), clip(g, -30, 80), clip(fin(r.opmTTM) ? r.opmTTM : nm, 0, 50)];
};
const usable = (m: PeerMarket, r: PeerRow) => fin(r.mc) && r.mc > 0 && fin(r.ps) && r.ps > 0 && !isFinancialText(`${r.ind || ''} ${r.sec || ''}`) && !/blank checks?|real estate investment/i.test(r.ind || '') && !!features(r);

/** Solve A·x = y for a symmetric positive matrix (Gauss with pivoting). */
function solve(A: number[][], y: number[]): number[] | null {
  const n = y.length, M = A.map((r, i) => [...r, y[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    if (Math.abs(M[p][i]) < 1e-9) return null; [M[i], M[p]] = [M[p], M[i]];
    for (let k = i + 1; k < n; k++) { const f = M[k][i] / M[i][i]; if (f) for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return x;
}
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

export function fitPeers(market: PeerMarket, rows: readonly PeerRow[]): PeerModel | null {
  const [lo, hi] = PEER_BAND[market], use = rows.filter((r) => usable(market, r) && r.mc! >= lo && r.mc! <= hi); if (use.length < PEER_MIN) return null;
  const count = new Map<string, number>(); for (const r of use) { const g = group(market, r); count.set(g, (count.get(g) || 0) + 1); }
  const groups = [...count].filter(([, n]) => n >= 8).map(([g]) => g).sort(), at = new Map(groups.map((g, i) => [g, i]));
  const F = use.map((r) => features(r)!), y = use.map((r) => clip(Math.log(r.ps!), -3, 4)), G = use.map((r) => at.get(group(market, r)) ?? -1), k = 5 + groups.length;
  let b = new Array<number>(k).fill(0), w = use.map(() => 1);
  for (let pass = 0; pass < 4; pass++) {
    const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j && i > 0 ? 3 : 0))), v = new Array<number>(k).fill(0);
    F.forEach((f, r) => {
      const idx = G[r] < 0 ? f : [...f, 1], pos = (i: number) => (i < 5 ? i : 5 + G[r]);
      for (let i = 0; i < idx.length; i++) { v[pos(i)] += w[r] * idx[i] * y[r]; for (let j = 0; j < idx.length; j++) A[pos(i)][pos(j)] += w[r] * idx[i] * idx[j]; }
    });
    const x = solve(A, v); if (!x) return null; b = x;
    w = F.map((f, r) => 1 / Math.max(1, Math.abs(y[r] - lineOf(b, f, G[r])) / 0.8));
  }
  const res = F.map((f, r) => y[r] - lineOf(b, f, G[r])), mean = y.reduce((s, v) => s + v, 0) / y.length;
  return { market, n: use.length, r2: 1 - res.reduce((s, e) => s + e * e, 0) / y.reduce((s, v) => s + (v - mean) ** 2, 0), err: median(res.map(Math.abs)) * 1.4826, b, groups,
    med: { ps: median(use.map((r) => r.ps!)), nm: median(F.map((f) => f[1] + f[2])), g: median(F.map((f) => f[3])) } };
}
const lineOf = (b: number[], f: number[], g: number) => f.reduce((s, x, i) => s + x * b[i], 0) + (g >= 0 ? b[5 + g] : 0);
const pct = (v: number) => Math.round((Math.exp(v) - 1) * 100);
const sg = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}%`;

/** Reprice a snapshot's sales multiple if a newer issuer quote supplied
 * the market cap. Without both caps there is no defensible scaling. */
export function peerAtCap(row:PeerRow|null,cap:number|null):PeerRow|null {
  if(!row||!fin(row.mc)||row.mc<=0||!fin(row.ps)||row.ps<=0||!fin(cap)||cap<=0)return null;
  return cap===row.mc?row:{...row,mc:cap,ps:row.ps*(cap/row.mc)};
}

/** The fair price against the market price, %. Null when a figure is missing or the company is a lender. */
export function peerValue(m: PeerModel | null, r: PeerRow | null | undefined): PeerValue | null {
  if (!m || !r || !usable(m.market, r)) return null;
  const f = features(r)!, line = lineOf(m.b, f, m.groups.indexOf(group(m.market, r))), gap = clip(line - Math.log(r.ps!), -2.5, 1.4);
  const fair = Math.exp(gap + Math.log(r.ps!));
  return { gapPct: pct(gap), lowPct: pct(gap - m.err), highPct: pct(gap + m.err), fairPs: Math.round(fair * 100) / 100, ps: r.ps!, n: m.n, r2: Math.round(m.r2 * 100) / 100,
    line: `The market pays ${r.ps!.toFixed(2)}× yearly sales for it. Companies with its net margin (${sg(f[1] + f[2])}), growth (${sg(f[3])}) and sector get about ${fair.toFixed(2)}×.` };
}
/** The share's price against its peers, %: −50 = half the price of comparable companies (that is a fair price 100% higher). */
export const priceVsPeers = (p: Pick<PeerValue, 'gapPct'>) => Math.round((100 / (100 + p.gapPct) - 1) * 100);
/** 0–100 for the overall score: 50 = priced like its peers, 100 = half the price of its peers or less, 0 = double or more. */
export const cheapScore = (gapPct: number) => Math.round(clip(50 + (Math.log(1 + gapPct / 100) / Math.log(2)) * 50, 0, 100));
