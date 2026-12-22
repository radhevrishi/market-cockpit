// zzz1415 — "Why is this name missing?" on Conviction Beats India. On the bench: every criterion with the company's figure (the same
// probes the filter uses). Not on the bench: its newest graded result says why (filed before the start date, or graded MIXED / AVOID).
import type { ConvictionEntry } from './conviction-beats';
import { cbCriteriaCheck, cbCriterionResults, type ConvFilters } from './conviction-filter-india';
import { CB_CRITERION_NAME, cbCompany, cbIsRemoved } from './india-cb-view';
import { absentAnswer, chooseAnswer, decide, type WhyAnswer, type WhyStep } from './why-missing';
import { fmtSearchDate, normalizeTicker, rankMatches, SCORE_TICKER_EXACT } from './earnings-search';

export interface CbWhyInput {
  entries: readonly ConvictionEntry[]; older: readonly ConvictionEntry[]; benchSince: string | null; filters: ConvFilters;
  shown: (e: ConvictionEntry) => boolean; extra: (e: ConvictionEntry) => WhyStep[];
  /** graded results on file (the search the Earnings page uses) */
  search?: (q: string) => Promise<GradedHit[]>;
}
export interface GradedHit { ticker: string; company?: string; filing_date?: string; tier?: string; quarter?: string }

async function searchGraded(q: string): Promise<GradedHit[]> {
  const r = await fetch(`/api/v1/earnings/search?q=${encodeURIComponent(q)}&limit=25`, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j?.results)) throw new Error(`the graded results could not be read (HTTP ${r.status})`);
  if (j._idx === 0) throw new Error('the graded results store returned nothing, try again in a minute');
  return j.results;
}
const id = (e: ConvictionEntry) => ({ t: String(e.ticker || ''), n: cbCompany(e) });

export function cbSteps(e: ConvictionEntry, f: ConvFilters): WhyStep[] {
  const whole = cbCriteriaCheck(e, f), hides = whole.state === 'fail';
  const steps = cbCriterionResults(e, f).map((r): WhyStep => ({
    // the whole check decides: a single miss it lets through is a note
    label: CB_CRITERION_NAME[r.key] || r.key, ok: r.state === 'unknown' || (r.state === 'fail' && !hides) ? null : r.state === 'pass',
    detail: r.state === 'pass' ? undefined : r.state === 'unknown' ? `${r.text}, so it is not checked and does not hide the name` : r.text,
  }));
  if (hides && !steps.some((s) => s.ok === false)) steps.push({ label: 'Your criteria together', ok: false, detail: whole.failed.join('; ') });
  return steps;
}
export async function whyCbIndia(q: string, d: CbWhyInput): Promise<WhyAnswer> {
  // only an exact ticker is answered at once: the bench holds some companies only, so a partial match is asked back
  const want = normalizeTicker(q), exact = (e: { ticker?: string | null }) => normalizeTicker(e.ticker) === want;
  const on = d.entries.find(exact);
  if (on) {
    const { t, n } = id(on);
    const gone: WhyStep[] = cbIsRemoved(on) ? [{ label: 'Still on the current bench', ok: null, detail: 'this browser has it, the server list no longer does' }] : [];
    return decide(t, n, [{ label: 'On the bench', ok: true, detail: `${on.tier}, filed ${fmtSearchDate(on.filing_date)}` }, ...gone, ...cbSteps(on, d.filters), ...d.extra(on)], { listed: d.shown(on) });
  }
  const old = d.older.find(exact);
  if (old) {
    const { t, n } = id(old);
    return decide(t, n, [{ label: `Filed on or after ${d.benchSince ? fmtSearchDate(d.benchSince) : 'the start date of this tab'}`, ok: false, detail: `${old.tier}, filed ${fmtSearchDate(old.filing_date)}` }, ...cbSteps(old, d.filters)], { listed: false });
  }
  const here = rankMatches([...d.entries, ...d.older].map((e) => ({ ticker: id(e).t, company: id(e).n }) as GradedHit), q, 25);
  let graded: GradedHit[] = [];
  try { graded = await (d.search ?? searchGraded)(q); } catch (e) { if (!here.length) throw e; }
  const hits = rankMatches(graded, q, 25);
  if (hits[0]?.score !== SCORE_TICKER_EXACT) {
    const names = [...new Map([...here, ...hits].map((h) => [normalizeTicker(h.row.ticker), h.row])).values()];
    if (names.length) return chooseAnswer(q, names.slice(0, 8).map((h) => ({ t: normalizeTicker(h.ticker), n: h.company || h.ticker })));
    return absentAnswer(q, 'No graded India result is on file for this company.', [{ label: 'What this means', ok: null, detail: 'It has not reported in the period we keep, or its filing was not graded. Search it on Earnings Opportunities, where you can grade one company.' }]);
  }
  const r = hits[0].row, top = r.tier === 'BLOCKBUSTER' || r.tier === 'STRONG';
  const before = !!d.benchSince && !!r.filing_date && r.filing_date.slice(0, 10) < d.benchSince.slice(0, 10);
  return decide(r.ticker, r.company || r.ticker, [
    { label: 'Graded BLOCKBUSTER or STRONG', ok: top, detail: `${r.tier || 'no grade'}${r.quarter ? ` for ${r.quarter}` : ''}, filed ${fmtSearchDate(r.filing_date)}` },
    ...(d.benchSince ? [{ label: `Filed on or after ${fmtSearchDate(d.benchSince)}`, ok: !before, detail: fmtSearchDate(r.filing_date) }] : []),
  ], { listed: false, unclear: 'The bench has not picked it up, or you removed it. "Rebuild" adds results from the last weeks again.' });
}
