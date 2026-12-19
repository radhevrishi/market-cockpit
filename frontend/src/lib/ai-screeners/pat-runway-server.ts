import { dbQuery } from '../db';
import { readGgLedgers } from '../growth-guidance-ledger';
import { INTEL_KEY, type IntelPayload } from '../intelligence/run';
import { kvGet } from '../kv';
import type { InRaw } from '../screener/in-assemble';
import { getSnapshot, type SnapshotData } from '../screener/snapshot-cache';
import type { ScreenRow } from '../screener/types';
import { yieldToServer } from '../screener/yield';
import { evaluatePatCandidate, patEligible, patFinancials, rankPatCandidates, type PatCandidate, type PatFinancials, type PatResearch } from './pat-runway';

const DAY = 86_400_000;
let cache: { snapshot: string; until: number; work: Promise<PatResearch> } | null = null;

async function loadFinancials(rows: ScreenRow[], now: number) {
  const companyRows = new Map(rows.filter(patEligible).map(r => [r.t.toUpperCase(), r]));
  const tickers = [...companyRows.keys()];
  const result = new Map<string, { row: ScreenRow; financials: PatFinancials }>();
  for (let i = 0; i < tickers.length; i += 150) {
    const stored = await dbQuery<{ ticker: string; raw: InRaw; basis: string | null }>(
      `SELECT ticker, payload->'raw' AS raw, payload->>'basis' AS basis
       FROM screener_store WHERE market = 'IN' AND kind = 'fund' AND ticker = ANY($1::text[]) AND payload ? 'raw'`,
      [tickers.slice(i, i + 150)],
    );
    for (const f of stored) {
      const ticker = f.ticker.toUpperCase();
      const row = companyRows.get(ticker);
      if (!row || !f.raw?.T) continue;
      const financials = patFinancials(f.raw, f.basis, now);
      if (financials) result.set(ticker, { row, financials });
    }
    await yieldToServer();
  }
  return result;
}

async function build(snap: SnapshotData, now: number): Promise<PatResearch> {
  const [financials, intel] = await Promise.all([
    loadFinancials(snap.rows, now),
    kvGet<IntelPayload>(INTEL_KEY).catch(() => null),
  ]);
  const intelTime = Date.parse(intel?.at ?? '');
  const recent = intel != null && intelTime <= now && now - intelTime <= 7 * DAY ? intel : null;
  const evidence = new Map(recent?.rows.filter(r => r.market === 'IN' && financials.has(r.ticker.toUpperCase()))
    .map(r => [r.ticker.toUpperCase(), r.evidence] as const));
  const results: PatCandidate[] = [];
  const tickers = [...financials.keys()];
  for (let i = 0; i < tickers.length; i += 150) {
    const batch = tickers.slice(i, i + 150);
    const guides = await readGgLedgers(batch, 'IN');
    for (const ticker of batch) {
      const { row, financials: f } = financials.get(ticker)!;
      const candidate = evaluatePatCandidate(row, f, evidence.get(ticker) ?? [], guides.get(ticker) ?? [], now);
      if (candidate) results.push(candidate);
    }
    await yieldToServer();
  }
  return { market: 'IN', view: 'PAT', snapshot: snap.builtAt, intelAt: recent?.at ?? null, rows: rankPatCandidates(results) };
}

export async function getPatResearch(): Promise<PatResearch | null> {
  const snap = await getSnapshot('IN');
  const now = Date.now();
  const stamp = Date.parse(snap?.builtAt ?? '');
  if (!snap?.rows.length || !Number.isFinite(stamp) || stamp > now || now - stamp > 7 * DAY) return null;
  if (cache?.snapshot === snap.builtAt && cache.until > now) return cache.work;
  const work = build(snap, now).catch(error => {
    if (cache?.work === work) cache = null;
    throw error;
  });
  cache = { snapshot: snap.builtAt, until: now + 30 * 60_000, work };
  return work;
}
