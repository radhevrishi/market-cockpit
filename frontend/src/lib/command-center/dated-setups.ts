import { prevTradingDay } from '../exchange-calendar';
import type { ScreenRow } from '../screener/types';
import { CC_SCREENS, runCc, type CcCtx } from './screens';
import { setupsInWindow, type SetupEntry } from './new-setups';

export function ccDatedSignals(rows: readonly ScreenRow[], ctx: CcCtx, today: string): SetupEntry[] {
  const readable = rows.filter(r => r.scan?.session === 'completed' && r.scan.asOf === r.scanAt && r.scanAt && !r.pxLive && !r.pxConflict && !r.cc);
  const entries: SetupEntry[] = [];
  for (const id of ['daily-gainers', 'volume-surge', 'pocket-pivot', 'golden-cross']) {
    const screen = CC_SCREENS.find(s => s.id === id)!;
    for (const r of runCc(readable, screen, { ...ctx, sessionDone: 1 })) {
      let date = r.scanAt!;
      const age = id === 'golden-cross' ? r.gcD : id === 'pocket-pivot' ? r.ppD : 0;
      if (typeof age !== 'number' || !Number.isInteger(age) || age < 0 || age > 6) continue;
      for (let j = 0; j < age; j++) date = prevTradingDay(ctx.market, date);
      entries.push({ source: id, date, ticker: r.t, basis: 'evidence' });
    }
  }
  return setupsInWindow(entries, today);
}
