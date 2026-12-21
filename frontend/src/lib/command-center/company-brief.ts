// zzz1402 — Command Center 5-line company brief (pure). What the company does, its recent catalysts, where it sits on the
// 10-stage ladder, which of the 15 transformations show, and the Story → Evidence score. Only facts we already have; a missing
// piece says so instead of guessing.
import type { FeedEvent } from './event-feed';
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

export function companyBrief(x: BriefInput): BriefLine[] {
  const lines: BriefLine[] = [];
  const about = shortAbout(x.about);
  lines.push({ icon: '🏢', label: 'What it does', text: about ?? `${x.name}${x.industry ? ` — ${x.industry}` : ''} (no business description available)`, tone: about ? undefined : 'muted' });

  const since = new Date(Date.parse(x.today + 'T00:00:00Z') - 180 * 86_400_000).toISOString().slice(0, 10);
  const cats = [...x.events].filter((e) => e.importance >= 2 && !ROUTINE.has(e.kind) && e.date >= since && e.date <= x.today)
    .sort((a, b) => b.date.localeCompare(a.date) || b.importance - a.importance);
  const seen = new Set<string>(); const pick: FeedEvent[] = [];
  for (const e of cats) { const k = e.kind + ':' + e.title.slice(0, 40); if (seen.has(k)) continue; seen.add(k); pick.push(e); if (pick.length === 3) break; }
  if (pick.length) lines.push({ icon: '⚡', label: 'Catalysts', text: pick.map((e) => `${KIND_WORD[e.kind] ?? e.kind} ${day(e.date)}: ${clip(e.title, 110)}${e.grade ? ` (${e.grade})` : ''}`).join(' · '),
    tone: pick.some((e) => e.tone === 'neg') && !pick.some((e) => e.tone === 'pos') ? 'neg' : 'pos' });
  else if (x.evidence.length) lines.push({ icon: '⚡', label: 'Catalysts', text: x.evidence.slice(0, 3).map((e) => `${e.family}${e.date ? ` ${day(e.date.slice(0, 10))}` : ''}: ${clip(e.line, 110)}`).join(' · ') });
  else lines.push({ icon: '⚡', label: 'Catalysts', text: 'No notable filing or event in the last 6 months.', tone: 'muted' });

  const ti = x.ti;
  if (!ti) {
    const why = x.lender ? 'not scored for lenders (margins and FCF do not fit their accounts)' : 'not in the screener data';
    lines.push({ icon: '🪜', label: '10-stage ladder', text: `Ladder, transformations and evidence score ${why}.`, tone: 'muted' });
    return lines;
  }
  const get = (id: string) => ti.checks.find((c) => c.id === id);
  const stage = ti.stage ?? 0, st = get('stage');
  lines.push({ icon: '🪜', label: '10-stage ladder', text: stage ? `${st?.why ?? `stage ${stage}`}${stage >= 3 && stage <= 7 ? ' — in the 3–7 sweet spot' : stage > 7 ? ' — late, much already proven and likely priced' : ' — early, still mostly story'}` : 'No business-change evidence on file yet.',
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
