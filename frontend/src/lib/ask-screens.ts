import {
  CC_SCREENS,
  runCc,
  sessionDone,
  trendGate,
  SHORT_SCREENS,
} from './command-center/screens';
import {
  researchSnapshot,
  RS_LENSES,
  SUPPORT_LENSES,
  runResearchLens,
} from './command-center/research-lenses';
import { BUILT_IN_SCREENS, cleanScreens, runScreen } from './screener/filters';
import type { ScreenRow, ScreenMarket } from './screener/types';

export function askScreens(
  rows: ScreenRow[],
  market: ScreenMarket,
  builtAt: string,
  custom: unknown,
) {
  const now = new Date(builtAt);
  const ctx = {
    market,
    now,
    sessionDone: sessionDone(market, now),
    liquidOnly: false,
    smallMid: false,
  };
  const names = new Map<string, string[]>(),
    coverage: { name: string; count: number }[] = [];
  const add = (name: string, matches: readonly ScreenRow[], short = false) => {
    const found = new Set<string>();
    for (const row of matches) {
      const why = trendGate(row);
      if (
        why === 'stretched' ||
        (why === 'under' && !short) ||
        found.has(row.t)
      )
        continue;
      found.add(row.t);
      names.set(row.t, [...(names.get(row.t) || []), name]);
    }
    coverage.push({ name, count: found.size });
  };
  for (const s of CC_SCREENS) add(s.name, runCc(rows, s, ctx));
  const research = researchSnapshot(rows, market, builtAt);
  for (const lens of [...RS_LENSES, ...SUPPORT_LENSES])
    add(lens.label, runResearchLens(rows, lens.id, ctx, research));
  const saved = cleanScreens(custom);
  for (const s of [...BUILT_IN_SCREENS, ...saved]) {
    if (s.market !== market || !s.filters.some((f) => !f.off)) continue;
    add(
      s.name,
      runScreen(rows, s.filters, now),
      SHORT_SCREENS.has('ss:' + s.id),
    );
  }
  return { names, coverage };
}
