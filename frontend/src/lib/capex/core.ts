// zzz1310c — CAPEX TRACKER: events → projects → ranking. Pure (no network, no clock unless passed).
//
// "The next PGEL starts with capex." PG Electroplast (Mar / May 2021) announced new plants for new products (washing machines,
// air conditioners) while it was a ~₹1,000 Cr company. The money was big next to what it already owned, it was a new step in the
// value chain, customers were already asking, and the share price had not moved yet. The score below rewards exactly that pattern
// and marks down what usually goes wrong: debt on a weak balance sheet, commodity sectors at the top of a cycle, repeated delays,
// new shares sold to pay for it, and large companies where one plant changes little.
//
// One project is seen many times (the board approval, the land, the news story, the commissioning). Events are grouped into
// projects (same company; same place / product / amount / capacity, or a few days apart). The project carries the most advanced
// stage, the latest stated amount, and a dated journey.

import { type CapexFacts, type CapexMarket, type CapexStage, STAGE_ORDER, STAGE_WORD, stageRank, cleanProduct, cleanPlace } from './extract';
import { rewardedWhy } from '../rewarded';

export type CapexSource = 'NSE' | 'BSE' | 'NEWS' | 'GAINERS' | 'SIGNALS' | 'CONCALL';
export const SOURCE_WORD: Record<CapexSource, string> = {
  NSE: 'NSE filing', BSE: 'BSE filing', NEWS: 'News', GAINERS: 'Gainers event', SIGNALS: 'Signals feed', CONCALL: 'Concall / presentation',
};

export interface CapexEvent {
  id: string;
  market: CapexMarket;
  ticker: string;
  company: string;
  date: string;                 // YYYY-MM-DD
  source: CapexSource;
  url: string | null;
  headline: string;
  text: string;                 // the words the facts were read from (≤ 900 chars)
  facts: CapexFacts;
  /** the attached PDF was read for this filing (amount / capacity / funding may come from it) */
  pdf?: boolean;
}

export interface CapexProject {
  key: string;
  market: CapexMarket;
  ticker: string;
  company: string;
  firstDate: string; lastDate: string;
  stage: CapexStage;
  planned: boolean;
  amount: number | null; amountUnit: 'INR_CR' | 'USD_M' | null;
  capFrom: number | null; capTo: number | null; capAdd: number | null; capUnit: string | null; capRatio: number | null;
  product: string | null; location: string | null;
  kind: CapexFacts['kind']; kindWhy: string | null;
  funding: CapexFacts['funding'];
  commissioning: string | null;
  delays: number;
  demand: string[];
  utilisation: number | null;
  events: CapexEvent[];         // newest first
  sources: CapexSource[];
}

// ── grouping ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const DAY = 86_400_000;
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;
const STOP = new Set(['the', 'and', 'for', 'of', 'new', 'plant', 'unit', 'facility', 'line', 'capacity', 'products', 'product', 'its', 'with', 'manufacturing', 'production']);
const words = (s: string | null) => new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));
const overlap = (a: Set<string>, b: Set<string>) => { for (const w of a) if (b.has(w)) return true; return false; };
const near = (a: number | null, b: number | null, tol: number) => a != null && b != null && a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) <= 1 + tol;

/** Can two sightings be the same project? Conflicting details (another place, another product, another size) say no. */
export function sameProject(a: Pick<CapexEvent, 'market' | 'ticker' | 'date' | 'facts'>, b: Pick<CapexEvent, 'market' | 'ticker' | 'date' | 'facts'>): boolean {
  if (a.market !== b.market || a.ticker !== b.ticker) return false;
  const gap = days(a.date, b.date);
  if (gap > 540) return false;
  const fa = a.facts, fb = b.facts;
  const la = words(fa.location), lb = words(fb.location);
  const pa = words(fa.product), pb = words(fb.product);
  if (la.size && lb.size && !overlap(la, lb)) return false;
  if (pa.size && pb.size && !overlap(pa, pb)) return false;
  if (fa.capTo != null && fb.capTo != null && fa.capUnit && fb.capUnit && fa.capUnit.toLowerCase() === fb.capUnit.toLowerCase() && !near(fa.capTo, fb.capTo, 0.15)) return false;
  const amountsClash = fa.amount != null && fb.amount != null && !near(fa.amount, fb.amount, 0.3);
  if (gap <= 10 && !amountsClash) return true;                                    // the same news a few days apart
  if (la.size && lb.size) return true;                                            // the same place
  if (pa.size && pb.size) return true;                                            // the same product
  if (!amountsClash && fa.amount != null && fb.amount != null) return true;       // the same amount
  if (fa.capTo != null && near(fa.capTo, fb.capTo, 0.15)) return true;            // the same capacity
  if (gap <= 45 && !amountsClash && (fa.amount == null || fb.amount == null)) return true;   // one sighting carries no detail
  return false;
}

/** Group sightings into projects (one company can have several). */
export function groupProjects(events: CapexEvent[]): CapexProject[] {
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const groups: CapexEvent[][] = [];
  const seen = new Set<string>();
  for (const e of sorted) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const g = groups.find((gr) => gr.some((x) => sameProject(x, e)));
    if (g) g.push(e); else groups.push([e]);
  }
  return groups.map(toProject);
}

/** zzz1313 — the end date a commissioning target points to ("Q2 FY28" → 2027-09-30, "FY27" → 2027-03-31, "March 2027", "2027",
 *  "18 months" from the sighting). Null when it cannot be read. */
export function targetDate(t: string | null, from: string): string | null {
  if (!t) return null;
  const s = t.toLowerCase().replace(/\s+/g, ' ');
  const fy = /fy\s?'?(\d{2,4})/.exec(s);
  const fyYear = fy ? (fy[1].length === 2 ? 2000 + Number(fy[1]) : Number(fy[1])) : null;
  const q = /q([1-4])/.exec(s), h = /h([12])/.exec(s);
  if (fyYear) {
    if (q) { const n = Number(q[1]); const ends = ['06-30', '09-30', '12-31', '03-31']; return `${n === 4 ? fyYear : fyYear - 1}-${ends[n - 1]}`; }
    if (h) return h[1] === '1' ? `${fyYear - 1}-09-30` : `${fyYear}-03-31`;
    return `${fyYear}-03-31`;
  }
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const mm = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.?\s*,?\s*(20\d{2})/.exec(s);
  if (mm) { const m = MON.indexOf(mm[1]) + 1; return new Date(Date.UTC(Number(mm[2]), m, 0)).toISOString().slice(0, 10); }
  const mo = /(\d{1,2})\s*(?:-|to)?\s*(\d{0,2})\s*months/.exec(s);
  if (mo) { const n = Number(mo[2] || mo[1]); const d = new Date(Date.parse(from)); if (isNaN(+d)) return null; d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); }
  const y = /\b(20[2-4]\d)\b/.exec(s);
  return y ? `${y[1]}-12-31` : null;
}

function toProject(g: CapexEvent[]): CapexProject {
  const newest = [...g].sort((a, b) => b.date.localeCompare(a.date));
  const lastWith = <K extends keyof CapexFacts>(k: K): CapexFacts[K] | null => { for (const e of newest) { const v = e.facts[k]; if (v != null && !(Array.isArray(v) && !v.length)) return v; } return null; };
  let stage: CapexStage = 'ANNOUNCED';
  for (const e of g) if (stageRank(e.facts.stage) > stageRank(stage)) stage = e.facts.stage;
  const kinds = g.map((e) => e.facts.kind);
  const kind = kinds.includes('NEW_PRODUCT') ? 'NEW_PRODUCT' : kinds.includes('EXPANSION') ? 'EXPANSION' : kinds.includes('MAINTENANCE') ? 'MAINTENANCE' : 'UNKNOWN';
  const kindWhy = g.find((e) => e.facts.kind === kind)?.facts.kindWhy ?? null;
  const funding = [...new Set(g.flatMap((e) => e.facts.funding))];
  const demand = [...new Set(g.flatMap((e) => e.facts.demand))];
  const amountEv = newest.find((e) => e.facts.amount != null);
  const first = newest[newest.length - 1];
  // zzz1313 — "commissioned" while the newest stated target date is still ahead of the newest sighting is a plan read as done
  // (GLASSWALL, TINNARUBR, HNDFDS): the project keeps the furthest stage the other sightings reached, marked as a plan
  const target = lastWith('commissioning') as string | null;
  const tDate = targetDate(target, newest[0].date);
  let planned = newest.every((e) => e.facts.planned || stageRank(e.facts.stage) < stageRank(stage)) && stage === 'ANNOUNCED';
  if ((stage === 'COMMISSIONED' || stage === 'RAMPING') && tDate && tDate > newest[0].date) {
    stage = 'ANNOUNCED';
    for (const e of g) if (e.facts.stage !== 'COMMISSIONED' && e.facts.stage !== 'RAMPING' && stageRank(e.facts.stage) > stageRank(stage)) stage = e.facts.stage;
    planned = true;
  }
  return {
    key: `${first.market}:${first.ticker}:${first.date}:${first.id.slice(0, 8)}`,
    market: first.market, ticker: first.ticker, company: newest.find((e) => e.company)?.company || first.ticker,
    firstDate: first.date, lastDate: newest[0].date,
    stage, planned,
    amount: amountEv?.facts.amount ?? null, amountUnit: amountEv?.facts.amountUnit ?? null,
    capFrom: lastWith('capFrom') as number | null, capTo: lastWith('capTo') as number | null, capAdd: lastWith('capAdd') as number | null,
    capUnit: lastWith('capUnit') as string | null, capRatio: lastWith('capRatio') as number | null,
    product: cleanProduct(lastWith('product') as string | null), location: cleanPlace(lastWith('location') as string | null),
    kind, kindWhy, funding,
    commissioning: lastWith('commissioning') as string | null,
    delays: g.filter((e) => e.facts.delay).length,
    demand, utilisation: lastWith('utilisation') as number | null,
    events: newest,
    sources: [...new Set(g.map((e) => e.source))],
  };
}

// ── company facts used by the score (all optional: a missing one is "not known", never a pass or a fail) ──────────────
export interface CompanyFacts {
  mcap?: number | null;          // ₹ Cr / $ M
  sales?: number | null;         // last 4 quarters, same money
  netBlock?: number | null;      // net fixed assets (India, latest)
  netBlock3y?: number | null;    // net fixed assets 3 years back
  cwip?: number | null;          // capital work in progress
  netWorth?: number | null;
  de?: number | null;            // debt ÷ equity
  salesCagr3y?: number | null;   // %
  p3m?: number | null; p1y?: number | null; rs?: number | null;
  sector?: string | null; industry?: string | null;
  /** order wins / customer events of this company in the last 6 months (other feeds) */
  orderEvents?: number;
  /** equity raised in the last 12 months (QIP / preferential / rights), from other filings */
  equityRaise?: boolean;
}

export type CapBand = 'SMALL' | 'MID' | 'LARGE' | 'UNKNOWN';
export function capBand(market: CapexMarket, mcap: number | null | undefined): CapBand {
  if (mcap == null || !(mcap > 0)) return 'UNKNOWN';
  if (market === 'IN') return mcap < 5_000 ? 'SMALL' : mcap < 30_000 ? 'MID' : 'LARGE';
  return mcap < 2_000 ? 'SMALL' : mcap < 10_000 ? 'MID' : 'LARGE';
}

const CYCLICAL_RE = /\b(?:steel|iron|ferro|alloy|metals?|aluminium|aluminum|copper|zinc|mining|minerals?|coal|cement|sugar|paper|pulp|petrochem|refin\w*|oil|gas\b|crude|fertili[sz]er|commodity\s+chemicals?|textiles?|yarn|spinning|polyester|plastics?\s+raw|PVC|caustic|soda\s+ash|shipping|tankers?|homebuild\w*)\b/i;

export interface ScoreFactor { id: string; name: string; points: number; max: number; why: string; known: boolean }
export interface ScoredProject extends CapexProject {
  score: number;
  factors: ScoreFactor[];
  penalties: ScoreFactor[];
  band: CapBand;
  sizePct: number | null;        // capex ÷ the base it was compared with, %
  sizeBase: string | null;       // which base ('net fixed assets', 'market cap' …)
  rewarded: boolean | null;
  facts: CompanyFacts;
  /** large caps are shown but never ranked at the top */
  ranked: boolean;
}

const fmtMoney = (v: number, u: 'INR_CR' | 'USD_M' | null) => (u === 'USD_M' ? `$${v >= 1000 ? `${(v / 1000).toFixed(1)}B` : `${Math.round(v)}M`}` : `₹${Math.round(v).toLocaleString('en-IN')} Cr`);
const pct = (v: number) => `${Math.round(v)}%`;

/** The PGEL-pattern score for one project, 0–100, with every factor in words. */
/** zzz1311 — banks, NBFCs, insurers, AMCs, brokers: their "capex" lines are branches, loan books or IT — never a plant. */
export const LENDER_RE = /\b(bank|banks|banking|nbfc|non[- ]banking|finance|financ\w+|lending|lender|microfinance|housing finance|insurance|insurer|asset management|amc|broking|stock ?broker|capital markets?|depositor|exchange and data)\b/i;
export function isLender(f: Pick<CompanyFacts, 'sector' | 'industry'>): boolean { return LENDER_RE.test(`${f.industry || ''} ${f.sector || ''}`); }

export function scoreProject(p: CapexProject, f: CompanyFacts = {}): ScoredProject {
  const factors: ScoreFactor[] = [];
  const penalties: ScoreFactor[] = [];
  const add = (id: string, name: string, points: number, max: number, why: string, known = true) => factors.push({ id, name, points, max, why, known });
  const pen = (id: string, name: string, points: number, why: string) => penalties.push({ id, name, points: -Math.abs(points), max: 0, why, known: true });
  const unit = p.amountUnit;

  // 1 · size of the capex next to the company (25)
  let sizePct: number | null = null, sizeBase: string | null = null;
  // zzz1311 — an amount larger than 1.5× the whole company's market value is not a believable plant budget (ESAF's ₹25,475 Cr
  // was a loan book; RAMCOCO's ₹20,000 Cr a revenue target) — it is not used for size, and the row says so
  if (p.amount != null && f.mcap != null && f.mcap > 0 && p.amount > f.mcap) {
    pen('amount', 'Amount looks wrong', 0, `${fmtMoney(p.amount, unit)} is more than the company's whole market value — probably not the capex figure (loan book, revenue target or industry size); not used`);
    p = { ...p, amount: null };
  }
  if (p.amount != null) {
    const bases: Array<[number | null | undefined, string]> = [[f.netBlock, 'net fixed assets'], [f.netWorth, 'net worth'], [f.mcap, 'market cap']];
    for (const [b, name] of bases) if (b != null && b > 0) { sizePct = (p.amount / b) * 100; sizeBase = name; break; }
  }
  if (sizePct != null && sizeBase) {
    const scale = sizeBase === 'market cap' ? [30, 15, 7, 3] : [100, 50, 25, 10];
    let pts = sizePct >= scale[0] ? 25 : sizePct >= scale[1] ? 20 : sizePct >= scale[2] ? 13 : sizePct >= scale[3] ? 6 : 2;
    // zzz1315 — 5×+ the plant it owns AND over 40% of its market value: possible, but often a mis-read (a multi-year total, a
    // group figure, lakhs read as crore) — counted as a medium size until a filing confirms it
    if (sizeBase === 'net fixed assets' && sizePct >= 500 && f.mcap != null && p.amount! > 0.4 * f.mcap) { pts = Math.min(pts, 13); pen('amount-check', 'Check the amount', 0, `${fmtMoney(p.amount!, unit)} is ${(sizePct / 100).toFixed(0)}× its plant and ${Math.round((p.amount! / f.mcap) * 100)}% of its market value — confirm in the filing (counted as medium size)`); }
    add('size', 'Size next to the company', pts, 25, `${fmtMoney(p.amount!, unit)} is ${pct(sizePct)} of ${sizeBase}${sizeBase === 'market cap' ? ' (fixed assets not known)' : ''}`);
  } else if (p.capRatio != null && p.capRatio > 1) {
    const r = p.capRatio;
    const pts = r >= 2 ? 20 : r >= 1.5 ? 14 : r >= 1.25 ? 8 : 3;
    add('size', 'Size next to the company', pts, 25, `capacity goes to ${r.toFixed(2).replace(/\.?0+$/, '')}× (${p.amount == null ? 'amount not stated' : 'company figures not known'})`);
  } else {
    add('size', 'Size next to the company', 0, 25, p.amount != null ? `${fmtMoney(p.amount, unit)} stated, but the company's assets are not known` : 'amount and capacity step not stated — not known', false);
  }

  // 2 · new product / value-chain step (15)
  if (p.kind === 'NEW_PRODUCT') add('kind', 'New product or value-chain step', 15, 15, p.kindWhy || 'new product');
  else if (p.kind === 'EXPANSION') add('kind', 'New product or value-chain step', 8, 15, p.kindWhy || 'more capacity for the same business');
  else if (p.kind === 'MAINTENANCE') { add('kind', 'New product or value-chain step', 0, 15, p.kindWhy || 'upkeep, not growth'); pen('maint', 'Maintenance capex', 15, 'replacement / upkeep does not grow earnings'); }
  else add('kind', 'New product or value-chain step', 4, 15, 'what the money is for is not clear — not known', false);

  // 3 · funding (12)
  const fu = p.funding;
  const de = f.de ?? null;
  if (fu.includes('EQUITY')) add('funding', 'How it is paid for', 3, 12, 'new shares (QIP / preferential / rights) — existing holders are diluted');
  else if (fu.includes('INTERNAL') && !fu.includes('DEBT')) add('funding', 'How it is paid for', 12, 12, 'own cash (internal accruals)');
  else if (fu.includes('INTERNAL') && fu.includes('DEBT')) add('funding', 'How it is paid for', de != null && de <= 0.5 ? 9 : 5, 12, `mix of own cash and debt${de != null ? ` · debt ÷ equity ${de.toFixed(2)}` : ' · debt ÷ equity not known'}`);
  else if (fu.includes('DEBT')) add('funding', 'How it is paid for', de != null && de <= 0.5 ? 7 : de != null && de <= 1 ? 4 : 0, 12, `debt${de != null ? ` · debt ÷ equity ${de.toFixed(2)}` : ' · debt ÷ equity not known'}`);
  else if (de != null) add('funding', 'How it is paid for', de <= 0.3 ? 8 : de <= 1 ? 4 : 0, 12, `funding not stated · debt ÷ equity ${de.toFixed(2)} (${de <= 0.3 ? 'room to pay from own cash' : de <= 1 ? 'some room' : 'little room'})`);
  else add('funding', 'How it is paid for', 0, 12, 'funding and debt not known', false);

  // 4 · company size (10) — small and mid caps only rank
  const band = capBand(p.market, f.mcap);
  const mcTxt = f.mcap != null ? (p.market === 'IN' ? `₹${Math.round(f.mcap).toLocaleString('en-IN')} Cr` : `$${Math.round(f.mcap).toLocaleString('en-US')}M`) : '';
  if (band === 'SMALL') add('band', 'Small company', 10, 10, `small cap (${mcTxt})`);
  else if (band === 'MID') add('band', 'Small company', 6, 10, `mid cap (${mcTxt})`);
  else if (band === 'LARGE') add('band', 'Small company', 0, 10, `large cap (${mcTxt}) — one plant changes little; shown, not ranked at the top`);
  else add('band', 'Small company', 0, 10, 'market cap not known', false);

  // 5 · demand evidence (15)
  const dem: string[] = [...p.demand];
  if ((f.orderEvents || 0) > 0) dem.push(`${f.orderEvents} order / customer event${f.orderEvents === 1 ? '' : 's'} in 6 months`);
  const demPts = Math.min(15, (p.utilisation != null && p.utilisation >= 85 ? 7 : p.utilisation != null && p.utilisation >= 75 ? 5 : 0) + (p.demand.includes('orders in hand') ? 5 : 0) + (p.demand.includes('customers committed') ? 5 : 0) + (p.demand.includes('current capacity is full') ? 5 : 0) + Math.min(6, (f.orderEvents || 0) * 3));
  add('demand', 'Demand already there', demPts, 15, dem.length ? dem.join(' · ') : 'no orders, customers or utilisation stated — not known', dem.length > 0);

  // 6 · past capex delivered (10)
  if (f.netBlock != null && f.netBlock3y != null && f.netBlock3y > 0 && f.salesCagr3y != null) {
    const nbGrowth = (f.netBlock / f.netBlock3y - 1) * 100;
    const assetCagr = (Math.pow(f.netBlock / f.netBlock3y, 1 / 3) - 1) * 100;
    if (nbGrowth < 15) add('track', 'Earlier capex paid off', f.salesCagr3y >= 15 ? 7 : 4, 10, `little capex in the last 3 years (fixed assets ${nbGrowth >= 0 ? '+' : ''}${pct(nbGrowth)}); sales grew ${pct(f.salesCagr3y)} a year`);
    else if (f.salesCagr3y >= assetCagr * 0.8 && f.salesCagr3y >= 12) add('track', 'Earlier capex paid off', 10, 10, `fixed assets +${pct(nbGrowth)} in 3 years and sales kept up (${pct(f.salesCagr3y)} a year)`);
    else { add('track', 'Earlier capex paid off', 2, 10, `fixed assets +${pct(nbGrowth)} in 3 years but sales grew only ${pct(f.salesCagr3y)} a year`); pen('track', 'Earlier capex has not earned yet', 5, 'the last round of plants has not turned into sales yet'); }
  } else if (f.salesCagr3y != null) {
    add('track', 'Earlier capex paid off', f.salesCagr3y >= 20 ? 6 : f.salesCagr3y >= 10 ? 4 : 1, 10, `sales grew ${pct(f.salesCagr3y)} a year over 3 years (fixed-asset history not known)`, false);
  } else add('track', 'Earlier capex paid off', 0, 10, 'history not known', false);

  // 7 · price not already rewarded (8)
  const rw = rewardedWhy({ p3m: f.p3m, p1y: f.p1y, rs: f.rs });
  if (rw.rewarded === true) { add('price', 'Price has not run yet', 0, 8, `already rewarded: ${rw.why.join(' · ')}`); pen('rewarded', 'Already rewarded', 10, 'the share price may already pay for this plant'); }
  else if (rw.rewarded === false) add('price', 'Price has not run yet', 8, 8, `not run yet${f.p3m != null ? ` (3 months ${f.p3m >= 0 ? '+' : ''}${pct(f.p3m)})` : ''}`);
  else add('price', 'Price has not run yet', 4, 8, 'price history not known', false);

  // 8 · stage (5) — an approved / building project is the early entry; commissioned is proof
  const st = p.stage;
  add('stage', 'Stage', st === 'ANNOUNCED' ? 2 : st === 'COMMISSIONED' || st === 'RAMPING' ? 4 : 5, 5, `${STAGE_WORD[st]}${p.planned ? ' (still a plan)' : ''}${p.commissioning ? ` · target ${p.commissioning}` : ''}`);

  // penalties
  if (fu.includes('DEBT') && !fu.includes('INTERNAL') && de != null && de > 1) pen('weak-debt', 'Debt on a weak balance sheet', 15, `borrowed money with debt ÷ equity already ${de.toFixed(2)}`);
  else if (fu.includes('DEBT') && de != null && de > 1.5) pen('weak-debt', 'Debt on a weak balance sheet', 10, `debt ÷ equity already ${de.toFixed(2)}`);
  const sectorTxt = `${f.sector || ''} ${f.industry || ''}`;
  const cyc = CYCLICAL_RE.exec(sectorTxt);
  if (cyc) pen('cyclical', 'Commodity / cyclical sector', 10, `${(f.industry || f.sector || cyc[0]).trim()} — capacity added at a cycle top often meets falling prices`);
  if (p.delays > 0) pen('delay', 'Delays', Math.min(16, 8 * p.delays), `${p.delays} report${p.delays === 1 ? '' : 's'} of a delay or a revised timeline`);
  if (fu.includes('EQUITY') || f.equityRaise) pen('dilution', 'New shares sold', 6, fu.includes('EQUITY') ? 'the capex is paid with new shares' : 'the company raised equity in the last year');

  const raw = factors.reduce((s, x) => s + x.points, 0) + penalties.reduce((s, x) => s + x.points, 0);
  let score = Math.max(0, Math.min(100, Math.round(raw)));
  if (p.kind === 'MAINTENANCE') score = Math.min(score, 30);
  if (band === 'LARGE') score = Math.min(score, 45);
  // zzz1317 — size not known (no amount, no capacity step next to the company): never above 60, so a sized project leads
  const sz = factors.find((x) => x.id === 'size');
  if (sz && !sz.known) score = Math.min(score, 60);
  return { ...p, score, factors, penalties, band, sizePct: sizePct != null ? Math.round(sizePct) : null, sizeBase, rewarded: rw.rewarded, facts: f, ranked: band !== 'LARGE' && !isLender(f) };
}

/** Ranked: small / mid caps first by score, large caps always after them; ties → newest first. */
export function rankProjects(list: ScoredProject[]): ScoredProject[] {
  return [...list].sort((a, b) => Number(b.ranked) - Number(a.ranked) || b.score - a.score || b.lastDate.localeCompare(a.lastDate));
}

/** "Size vs company" bucket for the page filter. */
export function sizeBucket(p: Pick<ScoredProject, 'sizePct' | 'sizeBase' | 'capRatio'>): 'BIG' | 'MEDIUM' | 'SMALL' | 'UNKNOWN' {
  if (p.sizePct != null && p.sizeBase) {
    const big = p.sizeBase === 'market cap' ? 15 : 50, med = p.sizeBase === 'market cap' ? 5 : 20;
    return p.sizePct >= big ? 'BIG' : p.sizePct >= med ? 'MEDIUM' : 'SMALL';
  }
  if (p.capRatio != null) return p.capRatio >= 1.5 ? 'BIG' : p.capRatio >= 1.2 ? 'MEDIUM' : 'SMALL';
  return 'UNKNOWN';
}

export { STAGE_ORDER, STAGE_WORD };
