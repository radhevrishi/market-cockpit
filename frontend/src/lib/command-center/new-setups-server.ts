import { dbQuery } from '../db';
import { ensureSchema } from '../db-migrate';
import { marketDate } from '../exchange-calendar';
import { publicationQuery } from '../screener/build-lease';
import { BUILT_IN_SCREENS, runScreen } from '../screener/filters';
import { isOtherPreset, REJECT_SCANNER_ID } from '../screener/other-presets';
import type { ScreenMarket, ScreenRow } from '../screener/types';
import { CC_SCREENS, runCc, sessionDone } from './screens';
import { CONVERGENCE_ID, collectEvidence, rankConvergence } from './convergence';
import { NEW_SETUPS_KIND, TRACKED_BUILT_INS, observeSetups, setupsInWindow, type SetupHistory, type SetupSource } from './new-setups';

const KEY = 'market';
const tracked = new Set<string>(TRACKED_BUILT_INS);
const SELECT = 'SELECT payload FROM screener_store WHERE market = $1 AND ticker = $2 AND kind = $3';

export async function archiveNewSetups(market: ScreenMarket, rows: ScreenRow[], hash: string, checkedAt: string) {
  if (!rows.length) return;
  const args = [market, KEY, NEW_SETUPS_KIND];
  const previous = (await publicationQuery<{ payload: SetupHistory }>(SELECT, args))[0]?.payload ?? null;
  const now = new Date(checkedAt);
  const date = marketDate(market, now);
  if (previous?.hash === hash && marketDate(market, new Date(previous.checkedAt)) === date) return;
  const ctx = { market, now, sessionDone: sessionDone(market, now), smallMid: false, liquidOnly: false };
  const makeSource = (id: string, name: string, members: readonly ScreenRow[]): SetupSource => ({
    id, name, tickers: [...new Set(members.map(r => r.t))],
  });
  const sources = CC_SCREENS.map(s => makeSource(s.id, s.name, runCc(rows, s, ctx)));
  for (const s of BUILT_IN_SCREENS) {
    if (s.market === market && (tracked.has(s.id) || (isOtherPreset(s.id) && s.id !== REJECT_SCANNER_ID))) sources.push(makeSource(`ss:${s.id}`, s.name, runScreen(rows, s.filters, now)));
  }
  const prime = rankConvergence(rows, ctx, collectEvidence(rows, ctx, [], checkedAt));
  sources.push(makeSource(CONVERGENCE_ID, 'Prime Setups · All Screens', prime.map(c => c.row)));
  const state = observeSetups(previous, sources, date, checkedAt, hash);
  await publicationQuery(
    `INSERT INTO screener_store (market, ticker, kind, payload, updated_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (market, ticker, kind) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at
     WHERE screener_store.updated_at <= EXCLUDED.updated_at`,
    [...args, JSON.stringify(state), checkedAt],
  );
}

export async function readNewSetups(market: ScreenMarket, now = new Date()) {
  if (!(await ensureSchema())) throw Error('Screener archive unavailable');
  const state = (await dbQuery<{ payload: SetupHistory }>(SELECT, [market, KEY, NEW_SETUPS_KIND]))[0]?.payload;
  const today = marketDate(market, now);
  return { market, today, baseline: state?.baseline ?? null, checkedAt: state?.checkedAt ?? null,
    sources: state?.sources.map(({ id, name }) => ({ id, name })) ?? [], entries: setupsInWindow(state?.entries ?? [], today) };
}
