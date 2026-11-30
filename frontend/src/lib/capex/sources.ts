// zzz1310c — turn what other parts of the app already collect into capex sightings. Pure (no network).
//   NSE / BSE filings  — the same announcement windows the concall live feed reads (subject + the exchange's detail line,
//                        and the attached PDF's text when the job read it)
//   News               — the news archive (180 days, India + USA), headline + summary, one or two tagged companies
//   Gainers events     — Transformational Gainers rows of kind CAPACITY (new facility / production start / capacity)
//   Signals            — intelligence signals of type Capex/Expansion (NSE + Moneycontrol + Google News); their value
//                        estimates are NOT used (often heuristic) — the amount is read from the words only
//   Concall lines      — Transformation Radar management sentences about capacity (change lines + the evidence quote)
import { extractCapex, isCapexText, type CapexMarket } from './extract';
import type { CapexEvent, CapexSource } from './core';

/** Small stable hash for ids (FNV-1a, 32-bit, hex). */
export function hashId(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
const day = (iso: string | null | undefined): string | null => {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return null;
  return new Date(t + 330 * 60_000).toISOString().slice(0, 10);   // the exchanges' calendar day (IST)
};
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** company-name key for matching a BSE scrip code / news name to an NSE symbol */
export function nameKey(n: string | null | undefined): string {
  return String(n || '').toLowerCase().replace(/\b(ltd|limited|pvt|private|corp(?:oration)?|inc|company|co|the|india)\b/g, '').replace(/[^a-z0-9]/g, '');
}

function make(source: CapexSource, market: CapexMarket, ticker: string, company: string, date: string, url: string | null, headline: string, text: string, key: string, usdInr?: number, pdf = false): CapexEvent | null {
  const t = clean(text);
  if (!ticker || !date || !isCapexText(t)) return null;
  return {
    id: `${source}:${hashId(`${market}|${ticker}|${key}`)}`,
    market, ticker: ticker.toUpperCase(), company: clean(company) || ticker, date, source, url,
    headline: clip(clean(headline) || t, 220), text: clip(t, 900), facts: extractCapex(t, market, usdInr), ...(pdf ? { pdf: true } : {}),
  };
}

export interface FilingLike {
  exchange: 'NSE' | 'BSE'; symbol: string; company_name: string; subject: string; detail?: string; filing_datetime: string;
  attachment_urls: string[]; source_url: string; content_hash: string;
}

/** A filing → a sighting. `bseToNse` maps a BSE filing to its NSE symbol (by company name); `pdfText` = the attachment's text. */
export function filingToEvent(f: FilingLike, bseToNse: (f: FilingLike) => string | null, pdfText?: string | null, usdInr?: number): CapexEvent | null {
  const d = day(f.filing_datetime);
  if (!d) return null;
  const ticker = f.exchange === 'NSE' ? f.symbol : (bseToNse(f) || f.symbol);
  const head = [f.subject, f.detail].filter(Boolean).join(' — ');
  if (!isCapexText(head) && !(pdfText && isCapexText(pdfText.slice(0, 6000)))) return null;
  const body = pdfText ? `${head}. ${pdfText.slice(0, 6000)}` : head;
  return make(f.exchange, 'IN', ticker, f.company_name, d, f.attachment_urls[0] || f.source_url, head, body, f.content_hash, usdInr, !!pdfText);
}

export interface NewsLike { id: string; publishedAt: string; title: string; summary: string | null; url: string | null; region: string | null; tickers: string[]; source?: string | null }

/** A news item → sightings (one per tagged company; round-ups tagging more than two companies are skipped). */
export function newsToEvents(n: NewsLike, marketOf: (ticker: string, region: string | null) => CapexMarket | null, nameOf: (m: CapexMarket, t: string) => string | null, usdInr?: number): CapexEvent[] {
  const tickers = (n.tickers || []).filter(Boolean);
  if (!tickers.length || tickers.length > 2) return [];
  const d = day(n.publishedAt);
  if (!d) return [];
  const text = `${n.title}. ${n.summary || ''}`;
  const out: CapexEvent[] = [];
  for (const t of tickers) {
    const m = marketOf(t, n.region);
    if (!m) continue;
    const e = make('NEWS', m, t, nameOf(m, t) || t, d, n.url, n.title, text, n.id, usdInr);
    if (e) out.push(e);
  }
  return out;
}

/** A Transformational Gainers row of kind CAPACITY → a sighting. */
export function gainersToEvent(x: any, usdInr?: number): CapexEvent | null {
  if (!x || x.kind !== 'CAPACITY' || (x.market !== 'IN' && x.market !== 'US')) return null;
  const d = String(x.eventDate || x.sessionDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const text = [x.headline, x.whatChanged, x.quote].filter(Boolean).join('. ');
  return make('GAINERS', x.market, String(x.ticker || ''), x.company || x.ticker, d, x.sourceUrl || null, x.headline || '', text, String(x.id || `${x.ticker}|${d}`), usdInr);
}

/** An intelligence signal of type Capex/Expansion → a sighting (India). */
export function signalToEvent(s: any, usdInr?: number): CapexEvent | null {
  if (!s || s.eventType !== 'Capex/Expansion' || !s.symbol) return null;
  const d = day(s.date) || String(s.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const text = [s.headline, s.segment, s.timeline].filter(Boolean).join('. ');
  return make('SIGNALS', 'IN', String(s.symbol), s.company || s.symbol, d, s.sourceUrl || null, s.headline || '', text, `${s.symbol}|${d}|${clean(s.headline).slice(0, 80)}`, usdInr);
}

const CAP_LINE_RE = /\bcapacity\b|\bcapex\b|\bnew\s+(?:plant|facility|line|unit)|\bcommission|\bgreenfield|\bbrownfield|\bcommercial\s+production/i;
/** Transformation Radar management sentences about capacity → sightings (India). */
export function radarToEvents(r: any, usdInr?: number): CapexEvent[] {
  if (!r?.symbol) return [];
  const d = day(r.filing_datetime);
  if (!d) return [];
  const lines: string[] = [...(Array.isArray(r.change_lines) ? r.change_lines : []), r.evidence_quote].map(clean).filter((l) => l.length > 20 && CAP_LINE_RE.test(l));
  const out: CapexEvent[] = [];
  for (const l of [...new Set(lines)].slice(0, 3)) {
    const e = make('CONCALL', 'IN', String(r.symbol), r.company_name || r.symbol, d, r.attachment_url || r.source_url || null, `${r.doc_label || 'Concall'}: ${l}`, l, `${r.attachment_url || r.source_url}|${l.slice(0, 100)}`, usdInr);
    if (e) out.push(e);
  }
  return out;
}

const ORDER_SUBJ_RE = /bagging\s*\/\s*receiving|receiving\s+of\s+orders|receipt\s+of\s+order|letter\s+of\s+(?:award|intent)|\bwork\s+order|\border\s+(?:received|win|worth)|bagged/i;
const EQUITY_SUBJ_RE = /\bQIP\b|qualified\s+institution|preferential\s+(?:issue|allotment)|rights\s+issue|issue\s+of\s+warrants/i;
/** Other filings that the score reads: order wins (demand) and equity raises (dilution). */
export function filingSignals(f: FilingLike): { order: boolean; equity: boolean } {
  const t = `${f.subject} ${f.detail || ''}`;
  return { order: ORDER_SUBJ_RE.test(t), equity: EQUITY_SUBJ_RE.test(t) };
}
