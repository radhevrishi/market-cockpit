// zzz1402 — Command Center 5-line company brief (pure). What the company does, its recent catalysts, where it sits on the
// 10-stage ladder, which of the 15 transformations show, and the Story → Evidence score. Only facts we already have; a missing
// piece says so instead of guessing.
import type { FeedEvent } from './event-feed';
import { isSlideRunOn } from '../radar-insight';
import { clausesOf } from '../ai-screeners/proof';
import type { ScreenResult, EvidenceLine, ScreenId } from '../ai-screeners/core';

export interface BriefLine { icon: string; label: string; text: string; tone?: 'pos' | 'neg' | 'muted' }
export interface BriefInput {
  name: string; industry: string | null; about: string | null; today: string;
  events: readonly FeedEvent[]; ti: ScreenResult | null; passes: readonly ScreenId[]; evidence: readonly EvidenceLine[]; lender?: boolean;
}

const ROUTINE = new Set(['MEETING', 'REPORT', 'OTHER', 'MGMT']);
const KIND_WORD: Record<string, string> = { RESULTS: 'Results', GUIDANCE: 'Guidance', ORDER: 'Order', CAPACITY: 'Capacity', RATING: 'Rating', DEAL: 'Deal', FUNDRAISE: 'Fund-raise', INSIDER: 'Insider', CORP_ACTION: 'Corporate action', LEGAL: 'Legal' };
const VERDICT_WORD: Record<string, string> = { BUILD: 'strong proof', ADD: 'good proof', WATCH: 'some proof', EARLY: 'early — little proof', AVOID: 'no proof yet', NA: 'not scored' };
const SCREEN_NAME: Record<string, string> = { TI: 'Transformation', EPS: 'EPS 5-bagger', HB: '100-bagger', EM: 'Earnings momentum', RC: 'Rotation', BB: 'Base breakout' };
/** cut at a word end, never mid-word */
export const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const sp = t.slice(0, n + 1).lastIndexOf(' '); return (sp > n * 0.6 ? t.slice(0, sp) : t.slice(0, n)).replace(/[\s,;:(·-]+$/, '') + '…'; };
const day = (d: string) => { const t = Date.parse(d + 'T00:00:00Z'); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : d; };

/** First one or two sentences of a business description, at most `max` characters. */
export function shortAbout(s: string | null, max = 240): string | null {
  if (!s) return null;
  const clean = s.replace(/\s+/g, ' ').trim();
  const parts = clean.match(/[^.!?]+(?:[.!?](?=\s|$)|$)/g) ?? [clean];
  let out = '';
  for (const p of parts) { const next = (out + ' ' + p.trim()).trim(); if (next.length > max && out) break; out = next; if (out.length >= max * 0.6) break; }
  return out.length > max ? out.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : out;
}

const month = (d: string) => new Date(Date.parse(d.slice(0, 7) + '-01T00:00:00Z')).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Green only for good news, red only for bad news, no colour for a mix or for something neutral (a rights issue, a MIXED result). */
export function catTone(es: readonly FeedEvent[]): 'pos' | 'neg' | undefined {
  const of = (e: FeedEvent) => (/\b(BLOCKBUSTER|STRONG)\b/.test(e.grade || '') ? 'pos' : /\bAVOID\b/.test(e.grade || '') ? 'neg' : e.grade ? null : e.kind === 'FUNDRAISE' ? null : e.tone);
  const t = es.map(of); const p = t.includes('pos'), n = t.includes('neg');
  return p && !n ? 'pos' : n && !p ? 'neg' : undefined;
}
export function isCatalystLine(line: string, family: string): boolean {
  if (/news release|for immediate|safe harbou?r|forward[- ]looking|(?:increase|decrease) (?:was|is) (?:primarily |mainly )?(?:due|attributable)|mark-to-market|incorporation of|^guidance (?:upgrade|downgrade)s?$/i.test(line.trim())) return false;
  if (/^(?:so|and|but|well|yes|no|okay|ok|see|now|actually)\b/i.test(line.trim())) return false;   // the middle of a spoken answer
  if (family === 'GUIDANCE') return /\d/.test(line);
  return clausesOf([line]).some((c) => !c.plan && !c.against && !c.other && HAPPENED_RE.test(c.t));
}
const HAPPENED_RE = /\b(commissioned|commenced|started|completed|won|bagged|received|secured|awarded|signed|acquired|launched|approved|approval|inaugurated|expanded|doubled|added|entered|qualified|orders? (?:worth|of|win)|contracts? (?:worth|of|win))\b/;
export function companyBrief(x: BriefInput): BriefLine[] {
  const lines: BriefLine[] = [];
  const about = shortAbout(x.about);
  lines.push({ icon: '🏢', label: 'What it does', text: about ?? `${x.name}${x.industry ? ` — ${x.industry}` : ''} (no business description available)`, tone: about ? undefined : 'muted' });

  const since = new Date(Date.parse(x.today + 'T00:00:00Z') - 180 * 86_400_000).toISOString().slice(0, 10);
  const cats = [...x.events].filter((e) => e.importance >= 2 && !ROUTINE.has(e.kind) && !/^(?:news release|for immediate)|for immediate release/i.test(e.title) && e.date >= since && e.date <= x.today)
    .sort((a, b) => b.date.localeCompare(a.date) || b.importance - a.importance);
  const seen = new Set<string>(); const pick: FeedEvent[] = [];
  for (const e of cats) { const k = e.kind + ':' + e.title.slice(0, 40); if (seen.has(k)) continue; seen.add(k); pick.push(e); if (pick.length === 3) break; }
  // zzz1408 — an extra line must be dated and say something that happened (or a guidance figure): no release boilerplate, no accounting
  // remark ("the increase was due to…"), no undated fragment, never our own score
  const extraCats = pick.every((e) => e.kind === 'RESULTS')
    ? x.evidence.filter((e) => ['EVENT', 'GUIDANCE', 'RADAR'].includes(e.family) && e.tool !== 'Next PGEL' && !!e.date && e.date >= since && isCatalystLine(e.line, e.family))
        .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 2)
    : [];
  const famWord: Record<string, string> = { EVENT: 'Event', GUIDANCE: 'Guidance', RADAR: 'Management' };
  if (pick.length) lines.push({ icon: '⚡', label: 'Catalysts', text: [...pick.slice(0, extraCats.length ? 1 : 3).map((e) => `${KIND_WORD[e.kind] ?? e.kind} ${day(e.date)}: ${clip(e.title, 110)}${e.grade ? ` (${e.grade})` : ''}`),
      ...extraCats.map((e) => `${famWord[e.family] ?? e.family}${e.date ? ` ${/~$/.test(e.date) ? month(e.date) : day(e.date.slice(0, 10))}` : ''}: ${clip(e.line, 110)}`)].join(' · '),
    tone: catTone(pick) });
  else if (extraCats.length) lines.push({ icon: '⚡', label: 'Catalysts', text: extraCats.map((e) => `${famWord[e.family] ?? e.family} ${/~$/.test(e.date!) ? month(e.date!) : day(e.date!.slice(0, 10))}: ${clip(e.line, 110)}`).join(' · ') });
  else lines.push({ icon: '⚡', label: 'Catalysts', text: 'No notable filing or event in the last 6 months.', tone: 'muted' });

  const ti = x.ti;
  if (!ti) {
    const why = x.lender ? 'not scored for lenders (margins and FCF do not fit their accounts)' : 'not in the screener data';
    lines.push({ icon: '🪜', label: '10-stage ladder', text: `Ladder, transformations and evidence score ${why}.`, tone: 'muted' });
    return lines;
  }
  const get = (id: string) => ti.checks.find((c) => c.id === id);
  const stage = ti.stage ?? 0, st = get('stage');
  lines.push({ icon: '🪜', label: '10-stage ladder', text: stage ? `${st?.why ?? `stage ${stage}`}${stage >= 3 && stage <= 7 ? ' — in the 3–7 sweet spot' : stage > 7 ? ' — a second round: check how much the price already reflects' : ' — early, still mostly story'}` : 'No business-change evidence on file yet.',
    tone: stage >= 3 && stage <= 7 ? 'pos' : stage ? undefined : 'muted' });
  const tr = get('tr');
  const trList = tr && tr.why !== 'none found' ? tr.why.split(', ') : [];
  lines.push({ icon: '🧬', label: '15 transformations', text: trList.length ? `${trList.length} showing: ${trList.join(', ')}${trList.length >= 3 ? ' — several at once' : ''}` : 'None of the 15 patterns shows in the filings and figures we have.',
    tone: trList.length >= 3 ? 'pos' : trList.length ? undefined : 'muted' });
  const ev = get('evid'), numbersOk = ti.checks.filter((c) => c.id.startsWith('v-') && c.state === 'pass').length;
  const others = x.passes.filter((p) => p !== 'TI' && SCREEN_NAME[p]).map((p) => SCREEN_NAME[p]);
  lines.push({ icon: '✅', label: 'Story → Evidence', text: `Score ${ti.score}/100 · ${VERDICT_WORD[ti.verdict] ?? ti.verdict} · evidence ${ev?.why.split(' — ')[0] ?? '—'} · numbers ${numbersOk}/5 pass${others.length ? ` · also passes: ${others.join(', ')}` : ''}${ti.missing.length ? ` · still missing: ${ti.missing.slice(0, 2).join('; ')}` : ''}`,
    tone: ti.verdict === 'BUILD' || ti.verdict === 'ADD' ? 'pos' : ti.verdict === 'AVOID' ? 'muted' : undefined });
  return lines;
}

// zzz1405 — the company's own evidence turned into the TI families (pure). Only business-change text counts as EVENT; routine
// filings (meetings, trading window, newspaper ads) are left out so a busy filer does not look transformed.
export interface TextEvidence { radar: string[]; filings: string[]; orders: number; guides: Array<{ date: string; line: string }>; raised: string | null; cut: string | null; capex: Array<{ date: string; line: string }>; headlines: string[]; docs?: Array<{ date: string; line: string }> }
const CHANGE_RE = /\b(order|contract|letter of (award|intent)|capacity|commission|new (plant|facility|line|product|segment)|plant|expansion|capex|acquisition|acquire|merger|joint venture|approval|approved|launch|export|agreement|supply|qualif|backward integration|value[- ]added|utili[sz]ation|margin|debt[- ]free|deleverag|market share)/i;
const ROUTINE_RE = /\b(trading window|newspaper|board meeting|intimation of (the )?board|loss of share certificate|duplicate share|investor meet|analyst meet|schedule of|compliance certificate|regulation 74|closure of)/i;
export function briefEvidence(events: readonly FeedEvent[], t: TextEvidence | null, today: string): EvidenceLine[] {
  const out: EvidenceLine[] = []; const seen = new Set<string>();
  const push = (family: string, tool: string, line: string, date: string | null) => {
    const l = line.replace(/\s+/g, ' ').trim(); if (l.length < 12) return;
    const k = family + ':' + l.slice(0, 60).toLowerCase(); if (seen.has(k)) return; seen.add(k);
    out.push({ family, tool, line: l.slice(0, 300), date });
  };
  const since = new Date(Date.parse(today + 'T00:00:00Z') - 365 * 86_400_000).toISOString().slice(0, 10);
  for (const e of events) {
    if (e.date < since || e.importance < 2) continue;
    const line = `${e.title}${e.detail ? ' — ' + e.detail : ''}`;
    if (e.kind === 'RESULTS' && e.grade && /BLOCKBUSTER|STRONG/.test(e.grade)) push('EARNINGS', 'Results', `${e.grade} results`, e.date);
    else if (e.kind === 'GUIDANCE' && e.tone !== 'neg') push('GUIDANCE', 'Filing', line, e.date);
    else if (e.kind === 'INSIDER' && e.tone === 'pos') push('FLOW', 'Insider trade', line, e.date);
    else if (['ORDER', 'CAPACITY', 'DEAL', 'APPROVAL', 'PRODUCT'].includes(String(e.kind)) && e.tone !== 'neg') push('EVENT', 'Filing', line, e.date);
  }
  if (!t) return out;
  // a management sentence, not slide text / a page footer / a table run (zzz1405b)
  const sentence = (l: string) => !isSlideRunOn(l) && !/\bpage \d+ of \d+\b/i.test(l) && /^[A-Z"'(]/.test(l.trim()) && (l.match(/\d/g) ?? []).length < l.length / 6
    && /\b(we|our|the company|has|have|is|are|was|were|will)\b/i.test(l);
  for (const l of t.radar.filter(sentence).slice(0, 8)) push('RADAR', 'Concall / presentation', l, null);
  let nd = 0;
  for (const d of t.docs ?? []) if (nd < 8 && sentence(d.line) && CHANGE_RE.test(d.line)) { nd++; push('RADAR', 'Concall / presentation', d.line, d.date); }
  for (const g of t.guides) if (!/period not stated/i.test(g.line) && /[a-z]{3,}.*\d|\d.*[a-z]{3,}/i.test(g.line) && !isSlideRunOn(g.line)) push('GUIDANCE', 'Guidance', g.line, g.date);
  if (t.raised && (!t.cut || t.raised > t.cut)) push('GUIDANCE', 'Guidance', `Guidance raised ${t.raised}`, t.raised);
  for (const c of t.capex.slice(0, 4)) push('EVENT', 'Capex', c.line, c.date);
  for (const l of [...t.headlines, ...t.filings]) if (CHANGE_RE.test(l) && !ROUTINE_RE.test(l) && out.length < 30) push('EVENT', 'Filing', l, null);
  return out;
}
