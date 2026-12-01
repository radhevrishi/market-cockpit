// zzz1316 — Capex Tracker "Best ranked" summary: one overall number per company from every lens on the page.
// Base = the Verdict composite (capex quality × timing 40%, multibagger DNA 35%, forensics 25% — already fused there).
// On top: fresh capex news (the ranked news score), a clean turnaround in inflection / re-rating, the buy window.
// A forensic veto or "needs data" never ranks; the reasons say what moved the number. Pure, no price input beyond what the lenses hold.
export interface SummaryInput {
  composite: number; veto: boolean; call: string;
  decision: string; entryShort: string; stage: string;
  mbScore: number | null; fxGrade: string;
  newsScore: number | null; newsStage?: string | null;
  taGrade: string | null; taPhase: string | null;
}
export interface SummaryOut { overall: number | null; tier: 'TOP' | 'GOOD' | 'WATCH' | 'OUT'; reasons: string[]; blocked: string | null }

export function summaryRank(x: SummaryInput): SummaryOut {
  if (x.veto || /DO NOT TOUCH/.test(x.call)) return { overall: null, tier: 'OUT', reasons: [], blocked: 'forensic veto' };
  if (/NEEDS DATA/.test(x.call)) return { overall: null, tier: 'OUT', reasons: [], blocked: 'not enough figures' };
  const reasons: string[] = [`fused verdict ${Math.round(x.composite)}`];
  let v = x.composite;
  if (x.newsScore != null && x.newsScore >= 40) {
    const add = Math.min(10, Math.round((x.newsScore - 40) / 3));
    if (add > 0) { v += add; reasons.push(`capex news ${x.newsScore} (+${add})`); }
  }
  const window = x.entryShort.startsWith('BUY') || x.entryShort.startsWith('EARLY OK');
  if (window && (x.decision === 'ANCHOR BUY' || x.decision === 'CORE BUY')) { v += 4; reasons.push(`buy window open (${x.entryShort}) +4`); }
  if (x.stage === 'F') { v -= 6; reasons.push('Stage F — the inflection has printed −6'); }
  if ((x.taGrade === 'A' || x.taGrade === 'B') && x.taPhase && /PHASE_3|PHASE_4/.test(x.taPhase)) { v += 3; reasons.push(`turnaround ${x.taGrade} in ${/PHASE_3/.test(x.taPhase) ? 'inflection' : 're-rating'} +3`); }
  if (x.fxGrade === 'FLAGS') reasons.push('forensic flags (already −15 in the verdict)');
  const overall = Math.max(0, Math.min(100, Math.round(v)));
  const tier = overall >= 75 ? 'TOP' : overall >= 62 ? 'GOOD' : overall >= 50 ? 'WATCH' : 'OUT';
  return { overall, tier, reasons, blocked: null };
}
