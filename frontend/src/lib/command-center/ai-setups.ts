import { SCREENS, type AsRow, type ScreenResult } from '../ai-screeners/core';
import type { Research } from '../ai-screeners/research';
import { putBlock, type PutScreen } from '../options-ideas/put-screen';
import { normalizeDecisionSymbol } from '../decisions';

export const AI_SETUPS_ID = 'ai-setups';
export interface AiSetupHit { ticker: string; source: string; detail: string; score: number; date?: string }
export const AI_SOURCE_NAMES: Record<string, string> = {
  ...Object.fromEntries(SCREENS.map(s => [s.id, s.name])),
  CV: 'Convergence', PROOF: 'Execution Proof', CASH: 'Cash-backed Acceleration', PUTS: 'Long puts',
};

export function coreAiSetupHits(rows: readonly AsRow[]): AiSetupHit[] {
  return rows.flatMap(row => {
    const passes = SCREENS.map(s => s.id).filter(id => id !== 'SD' && row.res[id].pass);
    const hits: AiSetupHit[] = passes.map(source => ({
      ticker: row.t, source, detail: row.res[source].verdict, score: row.res[source].score,
    }));
    return passes.length >= 2 ? [...hits, { ticker: row.t, source: 'CV', detail: `${passes.length} passes`,
      score: Math.max(...hits.map(h => h.score)) }] : hits;
  });
}

export function researchAiSetupHits(research: Research): AiSetupHit[] {
  return research.matches.map(row => ({ ticker: row.ticker, source: research.view, detail: 'Pass', date: row.filing?.date,
    score: row.tests.length ? 100 * row.passed / row.tests.length : 0 }));
}

export function putAiSetupHits(data: { screen: PutScreen | null; fresh: boolean; now: string }, includeHistory = false): AiSetupHit[] {
  if (!data.screen) return [];
  const { rows, study } = data.screen;
  const current: AiSetupHit[] = rows.map(row => {
    const age = Date.parse(data.now) - Date.parse(row.contract?.checkedAt ?? '');
    const ready = data.fresh && !putBlock(row, study) && Number.isFinite(age) && age >= 0 && age <= 86_400_000;
    return { ticker: row.ticker, source: 'PUTS', date: row.asOf, detail: ready ? 'Buy-ready put' : 'Watch put', score: ready ? 100 : 0 };
  });
  const historical: AiSetupHit[] = (includeHistory ? data.screen.recentSignals ?? [] : []).map(row => ({
    ticker: row.ticker, source: 'PUTS', date: row.asOf, detail: 'Dated put setup', score: 0,
  }));
  return [...current, ...historical];
}

export function bookAiSetupHits(rows: readonly { t: string; found: boolean; res: ScreenResult | null }[]): AiSetupHit[] {
  return rows.flatMap(row => row.found && row.res ? [{
    ticker: row.t, source: 'SD', detail: row.res.klass || row.res.verdict, score: row.res.score,
  }] : []);
}

export function indexAiSetups(hits: readonly AiSetupHit[], source: string) {
  const groups = new Map<string, AiSetupHit[]>();
  for (const hit of hits) {
    if (source && hit.source !== source) continue;
    const ticker = normalizeDecisionSymbol(hit.ticker);
    if (!ticker) continue;
    const list = groups.get(ticker) ?? [];
    const previous = list.findIndex(h => h.source === hit.source);
    if (previous < 0) list.push(hit);
    else if (hit.score > list[previous].score) list[previous] = hit;
    groups.set(ticker, list);
  }
  return groups;
}
