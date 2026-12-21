import { assessRadarQuote } from '../concall-radar-decision';
import { EVIDENCE_LADDER } from '../transformation-analyzer';
import type { Transformation } from '../radar-transformation';
import type { ScreenRow } from '../screener/types';
import { frameworkOf, LADDER, PATTERN_BY_KEY, EVIDENCE_BANDS } from '../transformation-framework';
import { isLender, outOfUniverse, tradedOf, type Mkt } from './core';

// These are independent research views. They never increase the Convergence vote.
export type Lens = 'PROOF' | 'CASH';
export type Figures = Partial<ScreenRow> & Pick<ScreenRow, 't' | 'n'>;
export type Filing = Omit<Parameters<typeof frameworkOf>[0], 'insight'> & {
  insight?: { transformation?: Pick<Transformation, 'tier' | 'state' | 'gates' | 'evidence' | 'contradiction' | 'proofStage'> };
  speakers_parsed?: boolean; change_lines?: string[];
  symbol: string; filing_datetime: string; scored_from: string;
  evidence_items?: number[]; evidence_quote?: string; source_url?: string; attachment_url?: string | null;
  evidence_record?: { attribution?: string; quote_quality?: string; fiscal_period?: string | null };
  more_docs?: { filing_datetime: string; evidence_quote?: string }[];
};
type Test = { label: string; value: string; ok: boolean | null };
export interface Candidate {
  ticker: string; company: string; industry: string; quarter: string | null;
  pass: boolean; passed: number; tests: Test[]; growth: number | null;
  filing?: { date: string; url: string | null; quote: string; stage: number | null; phase: string; next: string; tier: string;
    items: string[]; total: number; patterns: string[]; speaker: string; period: string | null; peak: string | null };
}
export interface Research {
  market: Mkt; view: Lens; snapshot: string; radar: string | null; eligible: number;
  evaluated: number; matches: Candidate[]; review: Candidate[]; omitted: number;
  topGap?: { label: string; count: number };
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const fmt = (n: unknown, unit = '%') => finite(n) ? String(+n.toFixed(2)) + unit : '—';
const point = (label: string, value: string, ok: boolean | null): Test => ({ label, value, ok });
const day = 86400000;
function recent(date: string | undefined, now: number, days: number) {
  if (!date) return false;
  const stamp = Date.parse(date);
  return Number.isFinite(stamp) && stamp <= now && now - stamp <= days * day;
}
function cashDate(raw: string | undefined) {
  if (!raw) return;
  if (!/^[A-Za-z]{3} \d{4}$/.test(raw)) return raw;
  const start = new Date(raw + ' UTC');
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).toJSON() ?? undefined;
}
export function eligible(m: Mkt, r: Figures) {
  const industry = [r.ind, r.sec].filter(Boolean).join(' ');
  return !!industry && !isLender(industry) && !/\b(financials?|banking|insurers?|brokerage|reits?)\b/i.test(industry)
    && finite(r.mc) && finite(r.avgVol30) && r.avgVol30 > 0 && finite(r.px ?? r.scanPx)
    && (tradedOf(m, r) ?? 0) > 0 && !outOfUniverse(m, r);
}

// Use two distinct fiscal years. The India assembler copies annual ROCE into roceTTM.
// These are disclosed proxies, not incremental ROIC or reconstructed EBITDA.
function validation(m: Mkt, r: Figures, now: number): Test[] {
  const { revTTMYoY: rev, opmFY: fy, opmTTM: op, roceFY: current, roceP: prior, pe, epsTTMYoY: eps } = r;
  const cash = m === 'IN' ? r.fcfmTTM : r.fcfmT;
  const at = m === 'IN' ? r.fcfmAt : r.fcfmTAt;
  const dated = recent(cashDate(at), now, m === 'IN' ? 550 : 200);
  const peg = finite(pe) && finite(eps) && eps > 0 ? pe / eps : null;
  return [
    point('12-month sales growth ≥ 15%', fmt(rev), finite(rev) ? rev >= 15 : null),
    point('Operating margin ≥ 10% and stable or rising', 'FY ' + fmt(fy) + ' → trailing ' + fmt(op),
      finite(fy) && finite(op) ? op >= 10 && op >= fy : null),
    point(m === 'IN' ? 'Annual cash margin proxy > 0' : 'Trailing free cash flow margin > 0',
      fmt(cash) + ' · ' + (at || 'undated') + (dated ? '' : ' · check date'),
      finite(cash) && dated ? cash > 0 : null),
    point('Annual ROCE ≥ 12% and stable or rising', fmt(prior) + ' → ' + fmt(current),
      finite(prior) && finite(current) ? current >= 12 && current >= prior : null),
    point('P/E 4–40 and PEG ≤ 2', 'P/E ' + fmt(pe, '×') + ' · EPS growth ' + fmt(eps) + ' · PEG ' + fmt(peg, ''),
      finite(pe) && finite(eps) ? pe >= 4 && pe <= 40 && peg !== null && peg <= 2 : null),
  ];
}

const setback = /\b(?:not|never|no longer|yet to|cancel\w*|delay\w*|terminat\w*|postpon\w*|withdraw\w*|suspend\w*|defer\w*|scrapp\w*|revok\w*|reject\w*|guidance cut|cut guidance)\b/i;
const prospective = /\b(?:will|would|may|might|expect\w*|plan(?:s|ned|ning)?|target(?:s|ed|ing)?|intend\w*|propos\w*|anticipat\w*|subject to|if|pending|aim(?:s|ing)?)\b/i;
function filingUrl(f: Filing) {
  for (const raw of [f.attachment_url, f.source_url]) {
    if (!raw) continue;
    try {
      const url = new URL(raw);
      if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    } catch { /* an unparseable source is not proof */ }
  }
  return null;
}

// The strongest evidence rung and the execution stage answer different questions.
// Use the actual change sentence from Radar, which may differ from its top keyword hit.
function milestone(kind: Transformation['proofStage'] | undefined, text: string, accelerating: boolean) {
  if (kind === 'Production' && /\b(commissioned|operational|ready|commenced|began|started)\b/i.test(text)) return 3;
  if ((kind === 'Qualification' || kind === 'Approval') && /\b(qualified|approved|approval|validated)\b/i.test(text)) return 4;
  if (kind === 'Order' && /\b(first|maiden|debut)\b/i.test(text) && /\b(order|contract)\b/i.test(text)) return 5;
  if (kind === 'Revenue' && /\b(first (?:(?:full )?(?:quarter|year|half) of )?(?:commercial )?revenues?|(?:revenue|sales)\b.{0,30}\b(?:commenced|began|started|kicked in)|began (?:generating|contributing) revenue)\b/i.test(text)) {
    return accelerating ? 7 : 6;
  }
  return null;
}

function execution(f: Filing, now: number, accelerating: boolean): { filing: NonNullable<Candidate['filing']>; tests: Test[] } {
  const fw = frameworkOf(f), tr = f.insight?.transformation;
  const peakQuote = f.evidence_quote?.trim() || '';
  const quote = tr?.evidence?.quote?.trim() || peakQuote;
  const src = f.evidence_record, url = filingUrl(f);
  const speaker = src?.attribution === 'MANAGEMENT' ? 'Management' : src?.attribution === 'COMPANY_DOCUMENT' ? 'Company document' : '';
  // A different sentence is attributable only when it came from the same
  // company document or from management-only turns in a parsed transcript.
  const attributable = quote === peakQuote || (f.change_lines?.includes(quote)
    && (src?.attribution === 'COMPANY_DOCUMENT' || (src?.attribution === 'MANAGEMENT' && f.speakers_parsed === true)));
  const usable = !!speaker && attributable && src?.quote_quality === 'USABLE' && f.scored_from === 'PDF'
    && !!peakQuote && !!tr?.evidence?.quote?.trim() && !!url && assessRadarQuote(quote).quality === 'USABLE';
  const negative = setback.test(quote) || setback.test(peakQuote) || !!f.more_docs?.some(d =>
    Date.parse(d.filing_datetime) >= Date.parse(f.filing_datetime) && setback.test(d.evidence_quote ?? ''));
  const flags = negative ? 'Possible setback in this or a later filing' : prospective.test(quote) || prospective.test(peakQuote) ? 'Forward-looking excerpt' : null;
  const drivers = fw.simultaneous.keys.filter(k => Object.prototype.hasOwnProperty.call(PATTERN_BY_KEY, k));
  const patterns = drivers.map(k => PATTERN_BY_KEY[k].name + ' (' + f.patterns?.find(p => p.key === k)?.hits + ' mentions)');
  const required = ['mechanism', 'primary_source', 'dated', 'not_routine', 'materiality', 'contradictions'];
  const confirmed = (tr?.tier === 'CONFIRMED' || tr?.tier === 'WATCH') && tr.evidence?.actual === 'ACTUAL'
    && tr.evidence.entity?.ok === true && !tr.contradiction && tr.state !== 'ROUTINE' && tr.state !== 'INSUFFICIENT'
    && required.every(key => tr.gates?.some(g => g.key === key && g.result === 'PASS'))
    && tr.gates.every(g => g.result === 'PASS')
    && f.caution_level === 0 && !fw.evidence.heldBack;
  const stage = flags || !usable || tr?.evidence?.actual !== 'ACTUAL' ? null : milestone(tr.proofStage, quote, accelerating);
  const phase = stage === null ? 'Milestone unverified' : LADDER[stage].name;
  const next = stage === null ? 'Verify a completed milestone in the source' : LADDER[stage + 1].name;
  const date = f.filing_datetime?.slice(0, 10) || '';
  const breadth = f.evidence_breadth;
  const items = EVIDENCE_LADDER.filter(e => f.evidence_items?.includes(e.score)).map(e => e.label).reverse();
  const validCount = (!f.evidence_items || items.length === breadth) && finite(breadth) && Number.isInteger(breadth) && breadth >= 0 && breadth <= 11;
  return {
    filing: { date, url, quote, stage, phase, next, tier: tr?.tier ?? 'Unrated',
      items, total: validCount ? breadth : 0, patterns, speaker: attributable && speaker ? speaker : 'Unattributed', period: src?.fiscal_period ?? null,
      peak: f.evidence_label || null },
    tests: [
      point('Dated company evidence within 90 days', flags || (!usable ? 'Check attribution, source or text' : date),
        !usable ? null : !flags && recent(f.filing_datetime, now, 90)),
      point('Execution stage 3–7', stage === null ? phase : stage + ' · ' + phase, stage === null ? null : true),
      point('At least 5 of 11 Radar evidence items', validCount ? breadth + '/11 · ' + EVIDENCE_BANDS[fw.evidence.shown].meaning : 'Unavailable', validCount ? breadth >= 5 : null),
      point('At least 3 distinct repeated drivers', patterns.join(' · ') || 'No repeated drivers', patterns.length >= 3),
      point('Radar confirms all eligibility checks', confirmed ? 'All six checks passed' : tr?.contradiction || fw.evidence.heldBack || tr?.gates?.find(g => g.result !== 'PASS')?.note || 'Confirmation incomplete', tr ? confirmed : null),
    ],
  };
}

export function evaluate(market: Mkt, view: Lens, r: Figures, now: number, f?: Filing): Candidate | null {
  if (!eligible(market, r)) return null;
  const checks = validation(market, r, now);
  const { revQYoY: q, revTTMYoY: t, epsQYoY: eps, nmTTM: margin, de } = r;
  let filing: Candidate['filing'];
  if (view === 'PROOF') {
    if (market !== 'IN' || !f || f.symbol.toUpperCase() !== r.t.toUpperCase()) return null;
    const evidence = execution(f, now, finite(q) && finite(t) && q >= 20 && q - t >= 5);
    filing = evidence.filing;
    checks.unshift(...evidence.tests);
  } else {
    checks.unshift(
      point('Quarterly sales growth ≥ 20% and ≥ 5 points above trailing growth',
        'Quarter ' + fmt(q) + ' vs trailing ' + fmt(t), finite(q) && finite(t) ? q >= 20 && q - t >= 5 : null),
      point('Quarterly EPS growth ≥ 20% and positive trailing net margin',
        'EPS ' + fmt(eps) + ' · margin ' + fmt(margin), finite(eps) && finite(margin) ? eps >= 20 && margin > 0 : null),
      point('Debt / equity from 0 to 0.8', fmt(de, '×'), finite(de) ? de >= 0 && de <= 0.8 : null),
    );
  }
  const passed = checks.filter(c => c.ok === true).length;
  return { ticker: r.t, company: r.n, industry: r.ind || r.sec || '', quarter: r.q ?? null, tests: checks, filing,
    passed, pass: passed === checks.length, growth: finite(q) && finite(t) ? +(q - t).toFixed(2) : null };
}

export function rankCandidates(candidates: Candidate[]) {
  const sorted = candidates.slice().sort((a, b) => b.passed - a.passed
    || (b.filing?.total ?? 0) - (a.filing?.total ?? 0)
    || (b.growth ?? -Infinity) - (a.growth ?? -Infinity) || a.ticker.localeCompare(b.ticker));
  const matches = sorted.filter(r => r.pass);
  const others = sorted.filter(r => !r.pass);
  // Never truncate matches. Bound only the diagnostic examples, and report the omitted count.
  const review = others.filter(r => r.passed >= r.tests.length - 2).slice(0, 50);
  let topGap: Research['topGap'];
  if (!matches.length) {
    const counts = new Map<string, number>();
    for (const candidate of others) {
      for (const check of candidate.tests) {
        if (check.ok !== true) counts.set(check.label, (counts.get(check.label) ?? 0) + 1);
      }
    }
    for (const [label, count] of counts) if (!topGap || count > topGap.count) topGap = { label, count };
  }
  return { matches, review, omitted: others.length - review.length, ...(topGap ? { topGap } : {}) };
}
