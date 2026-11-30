// zzz1310e — INTELLIGENCE TAB: from scored candidates to the ranked lists the page shows. Pure.
//   READY     no veto, small / mid: the shortlist
//   WATCH     has a catalyst, blocked by a veto (reason shown)
//   TECH      chart / strength only — no catalyst yet ("technical leaders")
//   LARGE     a large company: shown for context, never ranked at the top
//   REJECTED  you rejected it in the logbook and nothing is new since
import type { Scored, Family, Evidence } from '@/lib/best-picks/score';
import { CATALYST_FAMILIES } from '@/lib/best-picks/score';
import { TOOL_HREF } from './inventory';

export type IntelList = 'READY' | 'WATCH' | 'TECH' | 'LARGE' | 'REJECTED';
export const LIST_ORDER: IntelList[] = ['READY', 'WATCH', 'TECH', 'LARGE', 'REJECTED'];
export const LIST_WORD: Record<IntelList, string> = {
  READY: 'Ready — evidence from 2+ families, healthy trend, no veto',
  WATCH: 'Watch — has a catalyst, blocked by one or more checks',
  TECH: 'Technical leaders — strength / chart only, no catalyst yet',
  LARGE: 'Large companies — context only, never ranked at the top',
  REJECTED: 'You rejected these, and nothing new since',
};

export interface IntelEvidence { family: Family; tool: string; points: number; line: string; date: string | null; url: string | null; href: string | null }
export interface IntelRow {
  key: string; market: 'IN' | 'US'; ticker: string; company: string; list: IntelList; score: number;
  families: Family[]; familyCount: number; hubs: string[];
  evidence: IntelEvidence[]; quality: string[]; vetoes: string[]; warnings: string[]; excluded: string | null;
  held: boolean; watch: boolean; isNew: boolean;
  entry: Scored['entry']; rs: number | null; mc: number | null; stage: number | null; industry: string | null; px: number | null; chg: number | null;
  resultsOn: string | null;
}

const hrefOf = (tool: string, market: 'IN' | 'US'): string | null => {
  const h = TOOL_HREF[tool];
  if (!h) return null;
  return market === 'US' && h === '/multibagger?tab=technicals-ind' ? '/multibagger?tab=technicals-usa' : market === 'US' && h === '/earnings-opportunities' ? '/us-earnings-opportunities' : h;
};

export function listOf(s: Scored): IntelList {
  if (s.excluded) return /large company/.test(s.excluded) ? 'LARGE' : 'REJECTED';
  const catalysts = s.families.filter((f) => CATALYST_FAMILIES.includes(f)).length;
  if (!catalysts) return 'TECH';
  return s.vetoes.length ? 'WATCH' : 'READY';
}

/** One page row per scored company. `prevIds`: evidence ids of the last run per key — a name or id not seen before is NEW. */
export function toRows(scored: Scored[], watchSet: Set<string>, prevIds: Record<string, string[]> | null, extraWarnings?: Map<string, string[]>): IntelRow[] {
  const rows: IntelRow[] = scored.map((s) => {
    const key = `${s.market}:${s.ticker}`;
    const ev: IntelEvidence[] = s.evidence.map((e: Evidence) => ({ family: e.family, tool: e.tool, points: e.points, line: e.line, date: e.date, url: e.url ?? null, href: hrefOf(e.tool, s.market) }));
    const prev = prevIds?.[key];
    const isNew = !!prevIds && (!prev || s.evidence.some((e) => !e.id.startsWith('entry:') && !prev.includes(e.id)));
    return {
      key, market: s.market, ticker: s.ticker, company: s.company, list: listOf(s), score: s.score,
      families: s.families, familyCount: s.familyCount, hubs: [...new Set(ev.map((e) => e.tool))],
      evidence: ev, quality: s.quality, vetoes: s.vetoes, warnings: [...s.warnings, ...(extraWarnings?.get(key) || [])], excluded: s.excluded,
      held: s.held, watch: watchSet.has(key), isNew,
      entry: s.entry, rs: s.tech?.rs ?? null, mc: s.tech?.mc ?? null, stage: s.tech?.stage ?? null, industry: s.tech?.industry ?? null,
      px: s.tech?.px ?? null, chg: s.tech?.chg ?? null, resultsOn: s.resultsOn,
    };
  });
  const li = (l: IntelList) => LIST_ORDER.indexOf(l);
  rows.sort((a, b) => li(a.list) - li(b.list) || b.score - a.score || b.familyCount - a.familyCount || a.ticker.localeCompare(b.ticker));
  return rows;
}

/** Keep the page light: every READY / WATCH / held / watch-list name, the best `techMax` technical leaders, `largeMax` large ones. */
export function trimRows(rows: IntelRow[], techMax = 150, largeMax = 40): IntelRow[] {
  let tech = 0, large = 0;
  return rows.filter((r) => {
    if (r.list === 'READY' || r.list === 'WATCH' || r.list === 'REJECTED' || r.held || r.watch) return true;
    if (r.list === 'TECH') return ++tech <= techMax;
    return ++large <= largeMax;
  });
}

export function evidenceIds(scored: Scored[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const s of scored) out[`${s.market}:${s.ticker}`] = s.evidence.map((e) => e.id);
  return out;
}
