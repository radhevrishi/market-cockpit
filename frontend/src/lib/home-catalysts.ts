// zzz1365 — Home "Top catalysts": a mix of real catalyst types, not only results.
// Each ranking row's catalyst evidence is given a type from its family, tool and wording; the card
// then picks round-robin across types (results at most 2), best score first inside a type.

export type CatType = 'RESULTS' | 'GUIDANCE' | 'ORDER' | 'CAPACITY' | 'APPROVAL' | 'DEAL' | 'INSIDER' | 'WARRANT' | 'HIRE' | 'RATING' | 'TRANSFORM' | 'EVENT';

export const CAT_LABEL: Record<CatType, string> = {
  RESULTS: 'Results', GUIDANCE: 'Guidance raise', ORDER: 'Order win', CAPACITY: 'Capacity / capex', APPROVAL: 'Approval',
  DEAL: 'M&A / demerger', INSIDER: 'Insider / promoter buy', WARRANT: 'Warrants', HIRE: 'Strategic hire', RATING: 'Rating upgrade',
  TRANSFORM: 'Business change', EVENT: 'Event',
};

const CAT_FAMILIES = new Set(['EARNINGS', 'GUIDANCE', 'EVENT', 'RADAR', 'FLOW']);

export interface CatEvidence { family: string; tool?: string; line?: string; points?: number }

export function catTypeOf(e: CatEvidence): CatType | null {
  if (!CAT_FAMILIES.has(e.family)) return null;
  const t = String(e.tool || '');
  const l = String(e.line || '').toLowerCase();
  if (e.family === 'EARNINGS') return 'RESULTS';
  if (e.family === 'GUIDANCE') return 'GUIDANCE';
  if (e.family === 'FLOW') return 'INSIDER';
  if (e.family === 'RADAR') return 'TRANSFORM';
  if (t === 'Order book' || /\b(secured|bagged|received|won)\b[^.]{0,40}\borders?\b|\border(s)? (received|win|won)|\bletter of award|\bcontract (win|award)/.test(l)) return 'ORDER';
  if (t === 'Rating action' || /rating (upgrade|upgraded)|raised the outlook/.test(l)) return 'RATING';
  if (/warrant|preferential/.test(l)) return 'WARRANT';
  if (/usfda|\bfda\b|\beir\b|\banda\b|approval|approved/.test(l)) return 'APPROVAL';
  if (/acqui|merger|amalgamation|demerger|spin-?off|joint venture|\bjv\b|open offer|takeover|stake/.test(l)) return 'DEAL';
  if (/promoter|insider|buyback|bought/.test(l)) return 'INSIDER';
  if (/appoint|\bceo\b|\bcfo\b|\bcoo\b|managing director/.test(l)) return 'HIRE';
  if (/capacity|capex|commission|new plant|expansion|greenfield|brownfield/.test(l)) return 'CAPACITY';
  return 'EVENT';
}

export interface CatRow { key?: string; score?: number; evidence?: CatEvidence[] }

/** The row's lead catalyst: the strongest non-results one when it has one (results are the common case), else results. */
export function leadCatalyst<R extends CatRow>(r: R): { type: CatType; ev: CatEvidence; others: CatType[] } | null {
  const typed = (r.evidence || []).map((ev) => ({ ev, type: catTypeOf(ev) })).filter((x): x is { ev: CatEvidence; type: CatType } => x.type != null);
  if (!typed.length) return null;
  const nonResults = typed.filter((x) => x.type !== 'RESULTS').sort((a, b) => (b.ev.points ?? 0) - (a.ev.points ?? 0));
  const lead = nonResults[0] || typed[0];
  const others = [...new Set(typed.map((x) => x.type).filter((t) => t !== lead.type))];
  return { type: lead.type, ev: lead.ev, others };
}

/** Pick `n` rows, round-robin across catalyst types (best type first by its best score), results at most `maxResults`. */
export function pickDiverseCatalysts<R extends CatRow>(rows: R[], n = 8, maxResults = 2): Array<R & { cat: NonNullable<ReturnType<typeof leadCatalyst>> }> {
  const byType = new Map<CatType, Array<R & { cat: NonNullable<ReturnType<typeof leadCatalyst>> }>>();
  for (const r of [...rows].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))) {
    const cat = leadCatalyst(r);
    if (!cat) continue;
    const list = byType.get(cat.type) || [];
    list.push({ ...r, cat });
    byType.set(cat.type, list);
  }
  const types = [...byType.keys()].sort((a, b) => (byType.get(b)![0].score ?? 0) - (byType.get(a)![0].score ?? 0));
  const out: Array<R & { cat: NonNullable<ReturnType<typeof leadCatalyst>> }> = [];
  const used = new Map<CatType, number>();
  let progress = true;
  while (out.length < n && progress) {
    progress = false;
    for (const t of types) {
      if (out.length >= n) break;
      const i = used.get(t) || 0;
      if (t === 'RESULTS' && i >= maxResults) continue;
      const next = byType.get(t)![i];
      if (!next) continue;
      out.push(next); used.set(t, i + 1); progress = true;
    }
  }
  return out;
}
