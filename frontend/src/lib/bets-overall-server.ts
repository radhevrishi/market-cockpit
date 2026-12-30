// zzz1504 — runs the AI review of the whole Multibagger list: on a click (route) and by itself after each session (jobs bets-review-in / -us; the owner
// chose "Every trading day" on 30 Dec 2026). One review per finished session, at most two paid tries, inside the monthly AI budget. Server only.
import { startJob } from './ai-panel-job';
import { fenceDoc } from './ai-fence';
import { activeModel, anthropicMessages, costOf, estimateCallUsd, modelConfigured, provider } from './anthropic-meter';
import { strongModel } from './ai-guidance-router';
import { kvGet, kvSet, kvSetDurable, kvSetNX } from './kv';
import { rawKey, readBets } from './bets-server';
import type { Raw } from './bets-catalyst';
import { above200, type BetMarket } from './bets';
import { bodyOf, mustSay, overallKey, OVERALL_V, packs, TOOL, verifyOverall, type Overall } from './bets-overall';

export const jobKey = (m: BetMarket) => `${overallKey(m)}:run`;
export const reviewJob = (m: BetMarket) => (m === 'US' ? 'bets-review-us' : 'bets-review-in');
/** a review that would cost more than this waits for a click */
export const AUTO_MAX_USD = 0.25;

export async function prepare(m: BetMarket) {
  const board = await readBets(m); if (!board) return null;
  const raws = await kvGet<Record<string, { raw: Raw[] }>>(rawKey(m)).catch(() => null), p = packs(board.bets, raws, m, board.at.slice(0, 10)), strong = strongModel(provider(), activeModel()), must = mustSay(board.bets, p, m), body = bodyOf(p, fenceDoc, must), model = strong ?? activeModel() ?? body.model;
  // reasoning models may use up to twice the answer length plus 4,000 tokens (#99)
  return { board, p, must, strong, body, usd: estimateCallUsd(model, provider() === 'openai' && /^gpt-(?:[5-9]|\d{2})|^o\d/.test(model) ? { ...body, max_tokens: body.max_tokens * 2 + 4000 } : body) };
}
type Ready = NonNullable<Awaited<ReturnType<typeof prepare>>>;
export async function review(m: BetMarket, x: Ready, last: Overall | null): Promise<{ ok: boolean; error?: string }> {
  const r = await anthropicMessages('bets-overall', x.body, { signal: AbortSignal.timeout(240_000), ...(x.strong ? { openaiModel: x.strong } : {}), run: { promptVersion: OVERALL_V, docId: `${m}:${x.board.at}` } });
  const j: any = await r.json().catch(() => null);
  if (!r.ok) return { ok: false, error: r.status === 402 ? 'Your monthly AI budget is used up.' : 'The AI provider refused the request. Check your usage limit.' };
  const filed = j?.content?.find((c: any) => c?.type === 'tool_use' && c.name === TOOL)?.input, a = verifyOverall(filed, x.p, x.board.bets, x.must);
  if (!a.best.length) return { ok: false, error: 'The answer did not pass our checks. Nothing was stored.' };
  const usd = j?.usage ? costOf(j.model ?? x.strong ?? x.body.model, j.usage) : null;
  const out: Overall = { v: OVERALL_V, market: m, boardAt: x.board.at, session: x.board.session ?? null, at: new Date().toISOString(), listed: x.p.length, below: x.board.bets.filter((b) => !above200(b)).length, deep: x.p.filter((z) => z.docs.length).length, ...a, usd, model: j?.model ?? null, was: last ? { session: last.session, best: last.best.map((b) => b.t) } : null };
  await kvSetDurable(overallKey(m), out, 90 * 86_400);
  return { ok: true };
}
/** one request at a time for one list, on a click or by itself (two processes) */
export const claim = (m: BetMarket, at: string) => kvSetNX(`${jobKey(m)}:${at}`, 1, 300);
/** Does the list of this session still need a review? A holiday, a rebuild after a deploy or a second list of the same day costs nothing. */
export const autoDue = (session: string | null | undefined, last: Pick<Overall, 'session' | 'v'> | null, tried: { s: string; n: number } | null): 'run' | 'done' | 'tried' =>
  !session || (last?.v === OVERALL_V && !!last.session && last.session >= session) ? 'done' : tried?.s === session && tried.n >= 2 ? 'tried' : 'run';

export async function autoReview(m: BetMarket): Promise<{ ok: boolean; note: string }> {
  if (!modelConfigured()) return { ok: true, note: 'no AI provider is set up' };
  const x = await prepare(m); if (!x) return { ok: false, note: 'the list is not built yet' };
  const s = x.board.session, key = `${overallKey(m)}:auto`, [last, tried] = await Promise.all([kvGet<Overall>(overallKey(m)).catch(() => null), kvGet<{ s: string; n: number }>(key).catch(() => null)]), due = autoDue(s, last, tried);
  if (due === 'done') return { ok: true, note: `${s}: this session has its review, nothing to pay` };
  if (due === 'tried') return { ok: false, note: `${s}: two tries failed, waits for the next session or a click` };
  if (x.usd > AUTO_MAX_USD) return { ok: false, note: `${s}: would cost up to $${x.usd.toFixed(2)}, more than $${AUTO_MAX_USD} a review` };
  if (!x.p.length) return { ok: true, note: `${s}: no eligible company` };
  if (!await claim(m, x.board.at)) return { ok: true, note: 'a review was already requested' };
  let end: (r: { ok: boolean; error?: string }) => void = () => undefined; const done = new Promise<{ ok: boolean; error?: string }>((r) => { end = r; });
  let mine = false;
  const st = await startJob(jobKey(m), async () => {
    mine = true;
    await kvSet(key, { s, n: tried && tried.s === s ? tried.n + 1 : 1 }, 7 * 86_400);
    const r = await review(m, x, last).catch((e) => ({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) })); end(r); return r;
  });
  if (!mine && st.state === 'running') return { ok: true, note: 'a review is already running' };
  const r = await done;
  return { ok: r.ok, note: r.ok ? `${s}: ${x.p.length} companies compared` : `${s}: ${r.error}` };
}
