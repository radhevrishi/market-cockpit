// zzz1166 — GET /api/v1/transformational?days=60&market=IN|US — the Transformational Gainers board: the events from AI Daily
// Gainers that can change future earnings, over the last 60 days, with themes (and which themes / companies are new this week).
import { NextRequest, NextResponse } from 'next/server';
import { buildBoard, type TgMarket } from '@/lib/transformational/core';
import { loadReviewed } from '@/lib/transformational/reviewed';
import { loadVerifies } from '@/lib/transformational/verify-server';
import { applyVerify } from '@/lib/transformational/verify';
import { patternReadsForItems } from '@/lib/transformational/next-pgel-server';   // zzz1310b / zzz1341
import { TRACK_KV } from '@/lib/transformational/track';   // zzz1410

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const days = Math.max(7, Math.min(90, Number(sp.get('days')) || 60));
  const m = (sp.get('market') || '').toUpperCase();
  const market: TgMarket | undefined = m === 'IN' || m === 'US' ? m : undefined;
  try {
    // zzz1168 — only the most important: rows saved under the first, looser rule that are neither a firm event nor a clear
    // multibagger read are not shown (the daily job re-saves each session under the current rule)
    // zzz1169 — every stored row passes today's review (clean text, industry theme, figures from the stock screener, takeover
    // targets / old events / small orders out, chance re-read) so the board is right now, not after the night job
    const raw = await loadReviewed(days + 7, market);
    // zzz1233 — held-back rows that were verified: accepted ones join the board, rejected / not verifiable are listed apart
    const vs = await loadVerifies(raw.filter((x) => x.needsCheck).map((x) => x.id));
    const all = raw.map((x) => applyVerify(x, vs.get(x.id)));
    const today = new Date().toISOString().slice(0, 10);
    const board = buildBoard(all, today, days);
    const decided = board.needsCheck.filter((x: any) => x.verify);
    // zzz1310b — the Next PGEL read per company (an extra field; nothing else on the board changes)
    // zzz1341 — and the Next Cupid read, and each company's scores after every reported quarter
    const [{ pgel, cupid, hist, changes }, track] = await Promise.all([
      patternReadsForItems(board.items),
      import('@/lib/kv').then((k) => k.kvGet(TRACK_KV)).catch(() => null),
    ]);
    return NextResponse.json({
      ok: true, ...board, track,
      needsCheck: board.needsCheck.filter((x: any) => !x.verify),
      rejected: decided, pgel, cupid, changes, patternHist: hist, verifiedCount: board.items.filter((x: any) => x.verify?.verdict === 'ACCEPTED').length,
      generatedAt: new Date().toISOString(),
    }, { headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 300) }, { status: 500 });
  }
}
