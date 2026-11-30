// zzz1310e — INTELLIGENCE TAB: evidence from every extra source, as best-picks Evidence items. Pure (no I/O), unit-tested in
// lib/__tests__/zzz1310-intelligence.test.ts. Each builder returns [] when a figure is missing (never a silent pass).
// Points stay under the family caps of lib/best-picks/score FAMILY_CAP (the scorer caps them again).
import type { Evidence } from '@/lib/best-picks/score';
import type { RsRow } from '@/lib/rs-scanner/core';
import { inTopGroups, RSL_NEAR_NEW } from '@/lib/rs-scanner/core';
import { maEntry } from '@/lib/ma-entries';
import { isTradingDesk } from '@/lib/deal-round-trip';

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const f1 = (v: number) => (Math.round(v * 10) / 10).toString();

// ── relative strength (RS Scanner) ─────────────────────────────────────────────────────────────────────────────────────
export function rsEvidence(r: RsRow, market: 'IN' | 'US', today: string): Evidence[] {
  const out: Evidence[] = [];
  const e = (points: number, line: string, id: string): Evidence => ({ family: 'MOMENTUM', tool: 'RS Scanner', points, line, date: today, id: `rs:${market}:${r.t}:${id}` });
  if (r.rslLead) out.push(e(12, `RS line at a 52-week high while the price is still ${r.hiGap}% under its own high (strength before price)`, 'lead'));
  else if (r.rslD != null && r.rslD <= 5 && (r.rslG ?? 0) >= -RSL_NEAR_NEW) out.push(e(6, `RS line made a 52-week high ${r.rslD === 0 ? 'today' : `${r.rslD} session${r.rslD === 1 ? '' : 's'} ago`}`, 'rslnew'));
  if (r.rs4w != null && r.rs4w >= 15) out.push(e(10, `RS rank up ${r.rs4w} in 4 weeks (now ${r.rs})`, 'rising'));
  if (r.rs != null && r.rs >= 80 && r.stage !== 4 && inTopGroups(r)) out.push(e(8, `RS ${r.rs} in a leading group (${r.ind}: group #${r.grpRank} of ${r.grpN} by median RS)`, 'topgroup'));
  return out;
}

// ── technicals: chart patterns, trend template, entries, volume, movers (one stock-screener row) ──────────────────────────
const PATTERN_WORD: Record<string, string> = {
  vcp: 'VCP', multiyear_breakout: 'multi-year breakout', cup_handle: 'cup with handle', cup: 'cup', flat_base: 'flat base', ascending_base: 'ascending base',
  base_on_base: 'base on base', high_tight_flag: 'high tight flag', bull_flag: 'bull flag', ascending_triangle: 'ascending triangle',
  double_bottom: 'double bottom', inverse_hs: 'inverse head and shoulders', u_base: 'U base', ipo_base: 'IPO base',
};
const BEST_PATTERNS = new Set(['vcp', 'multiyear_breakout', 'cup_handle', 'high_tight_flag']);

export function techEvidence(row: any, market: 'IN' | 'US', today: string): Evidence[] {
  if (!row) return [];
  const t = String(row.t || '').toUpperCase();
  const out: Evidence[] = [];
  const id = (k: string) => `tech:${market}:${t}:${k}`;
  // chart patterns (daily, completed sessions): a fresh breakout, or forming within 5% of the pivot
  const tags: any[] = Array.isArray(row.pat) ? row.pat : [];
  let bestTag: { pts: number; line: string; k: string } | null = null;
  for (const g of tags) {
    if (!g || g.b !== 'U' || !PATTERN_WORD[g.id] || g.lv) continue;
    const word = PATTERN_WORD[g.id];
    const extra = BEST_PATTERNS.has(g.id) ? 2 : 0;
    let cand: { pts: number; line: string; k: string } | null = null;
    if (g.s === 'b') cand = { pts: 10 + extra, line: `${word} breakout${fin(g.d) ? ` (${f1(Math.abs(g.d))}% past the pivot)` : ''}${fin(g.bx) && g.bx >= 1.5 ? ` on ${f1(g.bx)}× volume` : ''}`, k: `pat:${g.id}:b` };
    else if (g.s === 'f' && fin(g.d) && Math.abs(g.d) <= 5) cand = { pts: 7 + extra, line: `${word} forming, ${f1(Math.abs(g.d))}% from the pivot${fin(g.p) ? ` ${g.p}` : ''}`, k: `pat:${g.id}:f` };
    if (cand && (!bestTag || cand.pts > bestTag.pts)) bestTag = cand;
  }
  if (bestTag) out.push({ family: 'SETUP', tool: 'Chart patterns', points: bestTag.pts, line: bestTag.line, date: today, id: id(bestTag.k) });
  if (row.ttOk === 1) out.push({ family: 'SETUP', tool: 'Technicals', points: 6, line: 'Minervini trend template: all 6 rules pass', date: today, id: id('tt') });
  const ma = maEntry({ px: row.px, ema21: row.ema21, sma50: row.sma50, sma200: row.sma200, twSt: row.twSt, stage: row.stage });
  if (ma && ma.kind === 'ema21' && row.twSt === 2) out.push({ family: 'SETUP', tool: 'Entry Desk', points: 6, line: `Stage 2, ${ma.note} (short pullback entry)`, date: today, id: id('ema21') });
  if (fin(row.epD) && row.epD <= 5 && fin(row.epG) && row.epG > 0) out.push({ family: 'SETUP', tool: 'Technicals', points: 8, line: `episodic pivot: +${f1(row.epG)}% gap ${row.epD === 0 ? 'today' : `${row.epD} session${row.epD === 1 ? '' : 's'} ago`}${row.epE === 1 ? ', on results' : ''}`, date: today, id: id('ep') });
  // volume & accumulation (Volume Rules)
  if (row.accG === 'A' || row.accG === 'B') out.push({ family: 'VOLUME', tool: 'Volume', points: row.accG === 'A' ? 8 : 6, line: `accumulation grade ${row.accG}${fin(row.accS) ? ` (score ${Math.round(row.accS)})` : ''} — buyers in control`, date: today, id: id(`acc${row.accG}`) });
  if (fin(row.vboD) && row.vboD <= 5 && fin(row.vboX) && row.vboX >= 2) out.push({ family: 'VOLUME', tool: 'Volume', points: 6, line: `volume breakout ${row.vboD === 0 ? 'today' : `${row.vboD} session${row.vboD === 1 ? '' : 's'} ago`} on ${f1(row.vboX)}× average volume`, date: today, id: id('vbo') });
  if (fin(row.ppD) && row.ppD <= 3) out.push({ family: 'VOLUME', tool: 'Volume', points: 5, line: `pocket pivot ${row.ppD === 0 ? 'today' : `${row.ppD} session${row.ppD === 1 ? '' : 's'} ago`}`, date: today, id: id('pp') });
  if (fin(row.chg) && row.chg >= 5 && fin(row.rvol) && row.rvol >= 2) out.push({ family: 'VOLUME', tool: 'Movers', points: 5, line: `up ${f1(row.chg)}% on ${f1(row.rvol)}× normal volume`, date: today, id: id('move') });
  if (market === 'IN' && fin(row.dlvChg) && row.dlvChg >= 10) out.push({ family: 'VOLUME', tool: 'Volume', points: 4, line: `delivery share up ${f1(row.dlvChg)} points (10 vs 40 sessions)`, date: today, id: id('dlv') });
  return out;
}

/** Warnings from the same row (shown, never points): distribution building, provisional readings. */
export function techWarnings(row: any): string[] {
  const w: string[] = [];
  if (row?.distWarn === 1) w.push('distribution days piling up (sellers active)');
  // zzz1310 — anchored VWAP from the latest results (lib/anchored-vwap): below it = the average buyer since results is losing
  // zzz1312 — under 2% below is everyday noise, not a warning
  if ((row?.avwapErnSt === 'L' || row?.avwapErnSt === 'B') && typeof row?.pctFromErnVwap === 'number' && Math.abs(row.pctFromErnVwap) >= 2)
    w.push(`${Math.abs(row.pctFromErnVwap).toFixed(1)}% below its Earnings VWAP — buyers since results are under water`);
  return w;
}

// ── your stock-screener screens ────────────────────────────────────────────────────────────────────────────────────────
/** Screens that look for weakness or shorts are not a reason to buy. */
export const BEARISH_SCREEN_RE = /crash|short|bear|weak|avoid|stage\s*4|breakdown|topping|sell/i;
export function screenEvidence(t: string, market: 'IN' | 'US', passed: string[], today: string): Evidence[] {
  if (!passed.length) return [];
  const pts = passed.length >= 3 ? 8 : passed.length === 2 ? 6 : 4;
  return [{ family: 'SCREEN', tool: 'Your screens', points: pts, line: `passes ${passed.length} of your screens: ${passed.slice(0, 3).join(', ')}${passed.length > 3 ? ` +${passed.length - 3} more` : ''}`, date: today, id: `scr:${market}:${t}:${passed.length}` }];
}

// ── smart money: bulk / block deals (India, last session) ────────────────────────────────────────────────────────────
const FUND_RE = /\b(FUND|MUTUAL|MF\b|INSURANCE|ASSURANCE|PENSION|PROVIDENT|ASSET MANAGEMENT|AMC|CAPITAL|INVESTMENT|INVESTMENTS|PARTNERS|ADVISORS|HOLDINGS|TRUST|SOCIETE GENERALE|GOLDMAN|MORGAN STANLEY|NOMURA|BNP|CITIGROUP|SMALLCAP WORLD|GOVERNMENT PENSION|ABU DHABI|NORGES|VANGUARD|BLACKROCK|FIDELITY)\b/i;
export interface Deal { symbol: string; clientName: string; buySell: string; qty: number; price: number; date: string | null; kind: 'bulk' | 'block' }
/** Buy-side evidence per symbol: a fund buying ₹5 Cr+, or anyone (not a trading desk) buying ₹10 Cr+. Round trips are removed by the caller. */
export function dealEvidence(deals: Deal[], today: string): Map<string, Evidence> {
  const by = new Map<string, Evidence>();
  for (const d of deals) {
    if (!/buy/i.test(d.buySell) || isTradingDesk(d.clientName)) continue;
    if (!fin(d.qty) || !fin(d.price) || d.qty <= 0 || d.price <= 0) continue;
    const cr = d.qty * d.price / 1e7;
    const fund = FUND_RE.test(d.clientName);
    if (!(fund ? cr >= 5 : cr >= 10)) continue;
    const pts = fund ? (cr >= 25 ? 10 : 8) : 6;
    const sym = d.symbol.toUpperCase();
    const prev = by.get(sym);
    if (prev && prev.points >= pts) continue;
    by.set(sym, { family: 'FLOW', tool: 'Smart money', points: pts, line: `${d.clientName.slice(0, 50)} bought ₹${f1(cr)} Cr (${d.kind} deal${d.date ? `, ${d.date}` : ''})`, date: d.date || today, id: `deal:${sym}:${d.date || today}:${d.clientName.slice(0, 20)}` });
  }
  return by;
}

// ── special situations ───────────────────────────────────────────────────────────────────────────────────────────────
export function specsitEvidence(ev: any, today: string): Array<{ market: 'IN' | 'US'; ticker: string; e: Evidence }> {
  if (!ev || !ev.is_tradable || (ev.tier !== 'TIER_1' && ev.tier !== 'TIER_2') || ev.quarantine_reason) return [];
  const market: 'IN' | 'US' | null = ev.region === 'IN' ? 'IN' : ev.region === 'US' ? 'US' : null;
  if (!market) return [];
  const title = String(ev.primary_filing?.title || ev.target_name || ev.event_type || '').replace(/\s+/g, ' ').slice(0, 120);
  const d = typeof ev.primary_filing?.published_at === 'string' ? ev.primary_filing.published_at.slice(0, 10) : today;
  const kind = String(ev.event_type || '').replace(/_/g, ' ').toLowerCase();
  return (Array.isArray(ev.tickers) ? ev.tickers : []).slice(0, 2).map((t: string) => ({
    market, ticker: String(t).toUpperCase(),
    e: { family: 'EVENT' as const, tool: 'Special Situations', points: ev.tier === 'TIER_1' ? 12 : 8, line: `${kind}${title ? ` — ${title}` : ''} (${ev.tier === 'TIER_1' ? 'tier 1' : 'tier 2'})`, date: d, id: `ss:${ev.event_id}`, url: ev.primary_filing?.url || null },
  }));
}

// ── exchange filings: orders received and rating upgrades (India) ────────────────────────────────────────────────────
export function filingEvidence(f: any, rating: { kind: string; agency: string; newRating?: string } | null): Evidence | null {
  if (!f?.symbol) return null;
  const d = typeof f.filing_datetime === 'string' ? f.filing_datetime.slice(0, 10) : null;
  const subj = String(f.subject || '').replace(/\s+/g, ' ').slice(0, 110);
  if (f.filing_type === 'ORDER_RECEIPT') {
    if (f.bullish?.sentiment === 'BEARISH') return null;
    const high = !!f.is_high_bullish;
    return { family: 'EVENT', tool: 'Order book', points: high ? 10 : 6, line: `order received — ${subj || 'see the filing'}`, date: d, id: `ord:${f.content_hash || `${f.symbol}:${d}`}`, url: f.source_url || f.attachment_urls?.[0] || null };
  }
  if (rating && (rating.kind === 'UPGRADE' || rating.kind === 'OUTLOOK_UP')) {
    return { family: 'EVENT', tool: 'Rating action', points: rating.kind === 'UPGRADE' ? 8 : 5, line: `${rating.agency} ${rating.kind === 'UPGRADE' ? 'upgraded the rating' : 'raised the outlook'}${rating.newRating ? ` to ${rating.newRating}` : ''}`, date: d, id: `rat:${f.content_hash || `${f.symbol}:${d}`}`, url: f.source_url || null };
  }
  return null;
}

// ── Signals (filed orders / deals rated BUY or ADD on actual values) ─────────────────────────────────────────────────
export function signalEvidence(s: any): Evidence | null {
  if (!s?.symbol || s.isNegative || s.confidenceType !== 'ACTUAL') return null;
  const act = String(s.decision || s.action || '').toUpperCase();
  if (act !== 'BUY' && act !== 'ADD') return null;
  if (s.source === 'deal' && isTradingDesk(s.buyerSeller)) return null;
  const pts = s.impactLevel === 'HIGH' || s.catalystStrength === 'STRONG' ? 10 : 7;
  return { family: 'EVENT', tool: 'Signals', points: pts, line: `${String(s.headline || s.eventType || 'signal').slice(0, 110)} — Signals: ${act}${fin(s.pctRevenue) ? ` (${f1(s.pctRevenue)}% of revenue)` : ''}`, date: typeof s.date === 'string' ? s.date.slice(0, 10) : null, id: `sig:${s.symbol}:${s.date}:${s.eventType}` };
}

// ── themes ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
export function inflectionEvidence(ind: { id: string; name: string; top: number }, co: { ticker: string; large: boolean; rewarded: boolean | null }, market: 'IN' | 'US', today: string): Evidence | null {
  if (co.large || !fin(ind.top) || ind.top < 40) return null;
  return { family: 'THEME', tool: 'Inflection Radar', points: ind.top >= 70 ? 8 : 4, line: `${ind.name}: industry inflection signal ${Math.round(ind.top)}/100${co.rewarded ? ' (price already ran)' : ''}`, date: today, id: `inf:${market}:${ind.id}:${co.ticker}` };
}
export function chokeEvidence(theme: { name: string; qualifies?: boolean }, c: { ticker: string; jstage: string; exposure: string }, market: 'IN' | 'US', today: string): Evidence | null {
  if (!theme.qualifies || !c.ticker) return null;
  const j = Number(String(c.jstage).replace(/\D/g, '')) || 0;
  return { family: 'THEME', tool: 'Choke-Point Themes', points: j >= 2 ? 10 : 6, line: `${theme.name}: ${String(c.exposure).toLowerCase()} exposure, stage ${c.jstage} (from operating evidence)`, date: today, id: `choke:${market}:${theme.name}:${c.ticker}` };
}
export function themeRotationEvidence(theme: { id: string; name: string; verdict: string }, ticker: string, market: 'IN' | 'US', today: string): Evidence | null {
  if (theme.verdict !== 'BUY' && theme.verdict !== 'EARLY BUY') return null;
  return { family: 'THEME', tool: 'Theme Rotation', points: theme.verdict === 'BUY' ? 6 : 5, line: `member of ${theme.name} — theme verdict ${theme.verdict}`, date: today, id: `tr:${market}:${theme.id}:${ticker}` };
}

// ── zzz1310 — capex ranking (Capex Tracker) and Next PGEL (Transformational Gainers) ─────────────────────────────
/** A ranked capex project (lib/capex) of the last 120 days with a PGEL-pattern score of 60+ — small / mid caps only. */
export function capexEvidence(p: { ticker: string; company: string; score: number; ranked: boolean; lastDate: string; key: string; stage: string; product: string | null; amount: number | null; amountUnit: 'INR_CR' | 'USD_M' | null; sizePct: number | null; sizeBase: string | null }, today: string): Evidence | null {
  if (!p.ranked || p.score < 60) return null;
  const age = (Date.parse(today) - Date.parse(p.lastDate)) / 86_400_000;
  if (!(age >= 0 && age <= 120)) return null;
  const amt = p.amount == null ? 'amount not stated' : p.amountUnit === 'USD_M' ? `$${Math.round(p.amount)}M` : `₹${Math.round(p.amount).toLocaleString('en-IN')} Cr`;
  const size = p.sizePct != null && p.sizeBase ? ` (${Math.round(p.sizePct)}% of ${p.sizeBase})` : '';
  return { family: 'EVENT', tool: 'Capex Tracker', points: p.score >= 75 ? 16 : 10, line: `Capex ${p.stage.toLowerCase().replace(/_/g, ' ')}: ${p.product || 'new capacity'} — ${amt}${size} · capex score ${p.score}`, date: p.lastDate, id: `capex:${p.key}`, url: '/capex-tracker' };
}
/** Next PGEL score ≥ 60 confirms a name already on the list (never opens one). */
export function pgelEvidence(ticker: string, p: { score: number; stage?: string | null; known?: number; total?: number }, today: string): Evidence | null {
  if (!(p.score >= 60)) return null;
  return { family: 'RADAR', tool: 'Next PGEL', points: p.score >= 75 ? 10 : 6, line: `Next PGEL score ${p.score}${p.stage ? ` · ${p.stage}` : ''}${p.known != null && p.total ? ` (${p.known} of ${p.total} tests known)` : ''}`, date: today, id: `pgel:${ticker}:${p.score >= 75 ? 'hi' : 'ok'}`, url: '/transformational-gainers' };
}
