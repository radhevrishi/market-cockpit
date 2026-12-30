// zzz1503 — GET /api/v1/bets/overall?market=IN|US: the stored AI review of the whole Multibagger list, the state of a run and what a new one costs at
// most (no AI). POST {market, at} reads the list once with the stronger model, in the background. Owner only (lib/site-auth), once per list.
import { hasSiteSession } from '@/lib/site-session';
import { checkRateLimit } from '@/lib/rateLimit';
import { jobState, startJob } from '@/lib/ai-panel-job';
import { fenceDoc } from '@/lib/ai-fence';
import { activeModel, anthropicMessages, costOf, estimateCallUsd, modelConfigured, provider } from '@/lib/anthropic-meter';
import { strongModel } from '@/lib/ai-guidance-router';
import { kvGet, kvSetNX, kvSetDurable, kvGetDurable } from '@/lib/kv';
import { rawKey, readBets } from '@/lib/bets-server';
import type { Raw } from '@/lib/bets-catalyst';
import { above200, type BetMarket } from '@/lib/bets';
import { bodyOf, mustSay, overallKey, OVERALL_V, packs, TOOL, verifyOverall, type Overall } from '@/lib/bets-overall';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const send = (x: unknown, status = 200) => Response.json(x, { status, headers: { 'Cache-Control': 'no-store' } });
const mk = (v: unknown): BetMarket => (v === 'US' ? 'US' : 'IN');
const jobKey = (m: BetMarket) => `${overallKey(m)}:run`;

async function prepare(m: BetMarket) {
  const board = await readBets(m); if (!board) return null;
  const raws = await kvGet<Record<string, { raw: Raw[] }>>(rawKey(m)).catch(() => null), p = packs(board.bets, raws, m, board.at.slice(0,10)), strong = strongModel(provider(), activeModel()), must = mustSay(board.bets, p, m), body = bodyOf(p, fenceDoc, must);
  const model=strong??activeModel();
  return { board, p, must, strong, body, usd: estimateCallUsd(model, provider()==='openai'&&/^gpt-(?:[5-9]|\d{2})|^o\d/.test(model)?{...body,max_tokens:body.max_tokens*2+4000}:body) };
}
const costMemo: Partial<Record<BetMarket, { at: string; usd: number; companies: number }>> = {};

export async function GET(req: Request) {
  if(!await hasSiteSession(req))return send({error:'Sign in first.'},403);
  const m = mk(new URL(req.url).searchParams.get('market')), [last, job, board] = await Promise.all([kvGet<Overall>(overallKey(m)).catch(() => null), jobState(jobKey(m)), readBets(m)]);
  if (board && costMemo[m]?.at !== board.at) { const x = await prepare(m); if (x) costMemo[m] = { at: x.board.at, usd: x.usd, companies: x.p.length }; }
  return send({ ok: true, last: last?.v === OVERALL_V ? last : null, job, boardAt: board?.at ?? null, maxUsd: costMemo[m]?.usd ?? null, companies: costMemo[m]?.companies ?? null, ready: modelConfigured() });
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
  if(!await kvSetNX(jobKey(m)+':'+x.board.at,1,300))return send({error:'Review already requested. Check saved progress before retrying.'},409);
  const job = await startJob(jobKey(m), async () => {
    const r = await anthropicMessages('bets-overall', x.body, { signal: AbortSignal.timeout(240_000), ...(x.strong ? { openaiModel: x.strong } : {}), run: { promptVersion: OVERALL_V, docId: `${m}:${x.board.at}` } });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, error: r.status === 402 ? 'Your monthly AI budget is used up.' : 'The AI provider refused the request. Check your usage limit.' };
    const filed = j?.content?.find((c: any) => c?.type === 'tool_use' && c.name === TOOL)?.input, a = verifyOverall(filed, x.p, x.board.bets, x.must);
    if (!a.best.length) return { ok: false, error: 'The answer did not pass our checks. Nothing was stored.' };
    const usd = j?.usage ? costOf(j.model ?? x.strong ?? x.body.model, j.usage) : null;
    const out: Overall = { v: OVERALL_V, market: m, boardAt: x.board.at, session: x.board.session ?? null, at: new Date().toISOString(), listed: x.p.length, below: x.board.bets.filter((b) => !above200(b)).length, deep: x.p.filter((z) => z.docs.length).length, ...a, usd, model: j?.model ?? null, was: last ? { session: last.session, best: last.best.map((b) => b.t) } : null };
    await kvSetDurable(overallKey(m), out, 90 * 86_400);
    return { ok: true };
  });
  return send({ ok: true, job }, 202);
}
