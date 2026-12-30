// zzz1503 — GET /api/v1/bets/overall?market=IN|US: the stored AI review of the whole Multibagger list, the state of a run and what a new one costs at
// most (no AI). POST {market, at} reads the list once with the stronger model, in the background. Owner only (lib/site-auth), once per list. The daily run by itself: lib/bets-overall-server.
import { hasSiteSession } from '@/lib/site-session';
import { checkRateLimit } from '@/lib/rateLimit';
import { jobState, startJob } from '@/lib/ai-panel-job';
import { modelConfigured } from '@/lib/anthropic-meter';
import { kvGet, kvGetDurable } from '@/lib/kv';
import { readBets } from '@/lib/bets-server';
import type { BetMarket } from '@/lib/bets';
import { overallKey, OVERALL_V, readable, type Overall } from '@/lib/bets-overall';
import { claim, jobKey, prepare, review, reviewJob } from '@/lib/bets-overall-server';
import { isStopped } from '@/lib/job-control';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const send = (x: unknown, status = 200) => Response.json(x, { status, headers: { 'Cache-Control': 'no-store' } });
const mk = (v: unknown): BetMarket => (v === 'US' ? 'US' : 'IN');

const costMemo: Partial<Record<BetMarket, { at: string; usd: number; companies: number }>> = {};

export async function GET(req: Request) {
  if (!await hasSiteSession(req)) return send({ ok: false, error: 'Sign in first.' }, 403);
  const m = mk(new URL(req.url).searchParams.get('market')), [last, job, board, off] = await Promise.all([kvGet<Overall>(overallKey(m)).catch(() => null), jobState(jobKey(m)), readBets(m), isStopped(reviewJob(m)).catch(() => false)]);
  if (board && costMemo[m]?.at !== board.at) { const x = await prepare(m); if (x) costMemo[m] = { at: x.board.at, usd: x.usd, companies: x.p.length }; }
  return send({ ok: true, last: readable(last?.v) ? last : null, job, boardAt: board?.at ?? null, maxUsd: costMemo[m]?.usd ?? null, companies: costMemo[m]?.companies ?? null, ready: modelConfigured(), auto: !off });
}

export async function POST(req: Request) {
  if (!req.headers.get('content-type')?.startsWith('application/json') || req.headers.get('sec-fetch-site') !== 'same-origin' || !(await hasSiteSession(req))) return send({ ok: false, error: 'Sign in first.' }, 403);
  if (!checkRateLimit('bets-overall', 4, 60_000).allowed) return send({ ok: false, error: 'Wait a minute and try again.' }, 429);
  const q = await req.json().catch(() => null), m = mk(q?.market); if(q?.market!=='IN'&&q?.market!=='US')return send({error:'Choose a market.'},400); if (!modelConfigured()) return send({ ok: false, error: 'No AI provider is set up.' }, 503);
  const x = await prepare(m); if (!x) return send({ ok: false, error: 'The list is being built. Try again in a few minutes.' }, 503);
  if (q?.at !== x.board.at) return send({ ok: false, error: 'The list is newer than this page. Reload it first.' }, 409);
  if(!x.p.length||q.count!==x.p.length)return send({error:'Eligible company count changed. Refresh first.'},409);
  const last = await kvGetDurable<Overall>(overallKey(m));
  if (last?.boardAt === x.board.at && last.v === OVERALL_V) return send({ ok: true, job: { state: 'done' }, last });
  if (!await claim(m, x.board.at)) return send({ ok: false, error: 'Review already requested. Check saved progress before retrying.' }, 409);
  const job = await startJob(jobKey(m), () => review(m, x, last));
  return send({ ok: true, job }, 202);
}
