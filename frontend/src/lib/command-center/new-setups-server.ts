import { dbQuery } from '../db';
import { ensureSchema } from '../db-migrate';
import { IBD_LEADERS_ID, IBD_LEADERS_NAME, rankIbdLeaders, weekLastSession } from './ibd-leaders';
import { addDays, lastCompletedSession, marketDate } from '../exchange-calendar';
import { publicationQuery } from '../screener/build-lease';
import { BUILT_IN_SCREENS, runScreen } from '../screener/filters';
import { TV_REPLACEMENT_FILES } from '../screener/tv-replacement';
import { rankTechnicalShortlist } from './research-shortlists';
import { REJECT_SCANNER_ID } from '../screener/other-presets';
import type { ScreenMarket, ScreenRow } from '../screener/types';
import { AI_SOURCE_NAMES, indexAiSetups } from './ai-setups';
import { eligible, evaluate } from '../ai-screeners/research';
import { PROOF_SETUPS_KIND } from './proof-setups';
import { ccDatedSignals } from './dated-setups';
import { CC_SCREENS, runCc, sessionDone } from './screens';
import { CONVERGENCE_ID, collectEvidence, rankConvergence } from './convergence';
import { NEW_SETUPS_KIND, observeSetups, setupsInWindow, type SetupHistory, type SetupSource } from './new-setups';

const KEY = 'market';
const TECHNICAL_PRESETS = new Set(TV_REPLACEMENT_FILES.flatMap(file => file.kind === 'screener' ? file.screens ?? [] : []));

const SELECT = 'SELECT payload FROM screener_store WHERE market = $1 AND ticker = $2 AND kind = $3';

export async function archiveNewSetups(market: ScreenMarket, rows: ScreenRow[], hash: string, checkedAt: string, baseline = false) {
  if (!rows.length) return;
  const args = [market, KEY, NEW_SETUPS_KIND];
  const previous = (await publicationQuery<{ payload: SetupHistory }>(SELECT, args))[0]?.payload ?? null;
  const now = new Date(checkedAt);
  const date = marketDate(market, now);
  const allNamed = BUILT_IN_SCREENS.filter(s => s.market === market && s.id !== REJECT_SCANNER_ID && s.filters.length);
  const existing = new Set(previous?.sources.map(s => s.id));
  const previousIbd = previous?.ibdWeekly;
  const close = lastCompletedSession(market, now);
  const canArchiveIbd = !baseline && weekLastSession(close, market) === close && (!previousIbd || previousIbd.session < close);
  const missingSources = allNamed.some(s => !existing.has(`ss:${s.id}`)) || !existing.has('technicals-best');
  if (previous?.hash === hash && marketDate(market, new Date(previous.checkedAt)) === date
      && !missingSources && !canArchiveIbd && (baseline || previous.sources.some(s => s.id.startsWith('ai:')))) return;
  const ctx = { market, now, sessionDone: sessionDone(market, now), smallMid: false, liquidOnly: false };
  const makeSource = (id: string, name: string, members: readonly ScreenRow[]): SetupSource => ({
    id, name, tickers: [...new Set(members.map(r => r.t))],
  });
  const sources = CC_SCREENS.map(s => makeSource(s.id, s.name, runCc(rows, s, ctx)));
  const technicalMembers = new Set<string>();
  for (const s of allNamed) {
    const matches = runScreen(rows, s.filters, now);
    sources.push(makeSource(`ss:${s.id}`, s.name, matches));
    if (TECHNICAL_PRESETS.has(s.id)) for (const row of matches) technicalMembers.add(row.t.toUpperCase());
  }
  sources.push({ id: 'technicals-best', name: 'Technicals', tickers: rankTechnicalShortlist(rows, technicalMembers, now).map(h => h.ticker) });
  if (!baseline) {
    // Use the same evidence and screen engine as AI Screeners. Per-account Hold / Sell stays private.
    const { aiHitsForSnapshot } = await import('../ai-screeners/server');
    const cash = rows.filter(r => eligible(market, r) && evaluate(market, 'CASH', r, now.getTime())?.pass);
    sources.push(makeSource('ai:CASH', AI_SOURCE_NAMES.CASH, cash));
    const aiHits = await aiHitsForSnapshot(market, rows).catch(() => null);
    if (aiHits) {
      const byTicker = indexAiSetups(aiHits, '');
      for (const [source, name] of Object.entries(AI_SOURCE_NAMES)) {
        if (['PROOF', 'CASH', 'PUTS', 'SD'].includes(source)) continue;
        const tickers = [...byTicker].filter(([, hits]) => hits.some(h => h.source === source)).map(([t]) => t);
        sources.push({ id: `ai:${source}`, name, tickers });
      }
    } else for (const source of previous?.sources ?? []) if (source.id.startsWith('ai:') && source.id !== 'ai:CASH') sources.push(source);
  }
  const prime = rankConvergence(rows, ctx, collectEvidence(rows, ctx, [], checkedAt));
  sources.push(makeSource(CONVERGENCE_ID, 'Prime Setups · All Screens', prime.map(c => c.row)));
  let ibdWeekly = previousIbd;
  if (canArchiveIbd) {
    const rank = rankIbdLeaders(rows, now, market, true);
    if (rank.session === close && rank.evaluated >= 100 && (market === 'US' || rank.weeklyRead >= 100)) ibdWeekly = { session: close, leaders: rank.leaders };
  }
  if (ibdWeekly) sources.push({ id: IBD_LEADERS_ID, name: IBD_LEADERS_NAME, tickers: ibdWeekly.leaders.map(r => r.ticker) });
  const state = observeSetups(previous, sources, date, checkedAt, hash);
  if (ibdWeekly && state !== previous) state.ibdWeekly = ibdWeekly;
  if (state === previous) return;
  const entries = new Map(state.entries.map(e => [`${e.source}:${e.ticker}`, e]));
  for (const entry of ccDatedSignals(rows, ctx, date)) {
    const key = `${entry.source}:${entry.ticker}`;
    const old = entries.get(key);
    if (!old || (old.basis === 'evidence' && old.date < entry.date)) entries.set(key, entry);
  }
  state.entries = [...entries.values()];
  await publicationQuery(
    `INSERT INTO screener_store (market, ticker, kind, payload, updated_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (market, ticker, kind) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at
     WHERE screener_store.updated_at <= EXCLUDED.updated_at`,
    [...args, JSON.stringify(state), checkedAt],
  );
}

export async function readNewSetups(market: ScreenMarket, now = new Date()) {
  if (!(await ensureSchema())) throw Error('Screener archive unavailable');
  const today = marketDate(market, now);
  const [results, proof] = await Promise.all([
    dbQuery<{ payload: SetupHistory }>(SELECT, [market, KEY, NEW_SETUPS_KIND]),
    market === 'IN' ? dbQuery<{ ticker: string; payload: Record<string, true> }>(
      "SELECT ticker, payload FROM screener_store WHERE market = 'IN' AND kind = $1 AND ticker BETWEEN $2 AND $3",
      [PROOF_SETUPS_KIND, addDays(today, -6), today],
    ) : [],
  ]);
  const state = results[0]?.payload;
  const filed = proof.flatMap(row => Object.keys(row.payload).map(ticker => ({
    source: 'ai:PROOF', date: row.ticker, ticker, basis: 'evidence' as const,
  })));
  const sources = state?.sources.map(({ id, name }) => ({ id, name })) ?? [];
  if (market === 'IN') sources.push({ id: 'ai:PROOF', name: AI_SOURCE_NAMES.PROOF });
  return { market, today, ...(state?.ibdWeekly ? { ibdWeekly: state.ibdWeekly } : {}), baseline: state?.baseline ?? null, checkedAt: state?.checkedAt ?? null,
    sources, entries: setupsInWindow([...(state?.entries ?? []), ...filed], today) };
}
