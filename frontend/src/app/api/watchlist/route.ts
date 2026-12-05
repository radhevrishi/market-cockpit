import { NextResponse } from 'next/server';
import { kvGet, kvSet, isRedisAvailable } from '@/lib/kv';
import { rateLimitResponse } from '@/lib/rateLimit';
import { checkListSymbol, sameListSymbol } from '@/lib/instrument-id';   // zzz1092 (R1)

export const dynamic = 'force-dynamic';

// No hardcoded default — user's watchlist is the single source of truth (from Telegram bot or UI)
const DEFAULT_WATCHLIST: string[] = [];

const BOT_SECRET = process.env.MC_BOT_SECRET || '';

type WatchlistFlag = 'GREEN' | 'ORANGE' | 'RED' | null;
interface WatchlistFlags { [symbol: string]: WatchlistFlag; }
interface WatchlistMeta {
  flags: WatchlistFlags;
  addedDates: { [symbol: string]: string }; // ISO date when stock was added
  addedPrices: { [symbol: string]: number }; // Price when stock was added
}

function kvKey(chatId: string): string {
  return `watchlist:${chatId}`;
}

function kvMetaKey(chatId: string): string {
  return `watchlist-meta:${chatId}`;
}

/**
 * GET /api/watchlist?chatId=xxx
 * Returns the watchlist for a given chat ID
 * Uses Redis (persistent) → in-memory fallback → DEFAULT_WATCHLIST
 */
export async function GET(request: Request) {
  const limited = rateLimitResponse(request, 120, 60_000); // 120 req/min per IP
  if (limited) return limited;
  const { searchParams } = new URL(request.url);
  const chatId = searchParams.get('chatId') || 'default';

  // Try KV store (Redis or in-memory)
  const stored = await kvGet<string[]>(kvKey(chatId));
  const meta = await kvGet<WatchlistMeta>(kvMetaKey(chatId));

  const hasSavedList = Array.isArray(stored);
  const watchlist = hasSavedList ? stored : DEFAULT_WATCHLIST;

  return NextResponse.json({
    chatId,
    watchlist,
    count: watchlist.length,
    source: hasSavedList ? (isRedisAvailable() ? 'redis' : 'memory') : 'default',
    updatedAt: new Date().toISOString(),
    flags: meta?.flags || {},
    addedDates: meta?.addedDates || {},
    addedPrices: meta?.addedPrices || {},
  });
}

/**
 * POST /api/watchlist
 * Body: { chatId, watchlist, secret } or { chatId, action: 'add'|'remove', symbols: string[], secret }
 * Persists to Redis (if available) + in-memory
 */
export async function POST(request: Request) {
  const limited = rateLimitResponse(request, 30, 60_000); // 30 writes/min per IP
  if (limited) return limited;
  try {
    const body = await request.json();
    const { chatId = 'default', secret } = body;

    // ── Flag update action (no secret needed — UI action) ──
    if (body.action === 'set-flag' && body.symbol && body.flag !== undefined) {
      const meta = await kvGet<WatchlistMeta>(kvMetaKey(chatId)) || { flags: {}, addedDates: {}, addedPrices: {} };
      const sym = String(body.symbol).trim().toUpperCase();
      if (body.flag === null || body.flag === 'NONE') {
        delete meta.flags[sym];
      } else {
        meta.flags[sym] = body.flag as WatchlistFlag;
      }
      await kvSet(kvMetaKey(chatId), meta);
      return NextResponse.json({ ok: true, symbol: sym, flag: meta.flags[sym] || null });
    }

    // ── Set added price for tracking ──
    if (body.action === 'set-price' && body.symbol && body.price !== undefined) {
      const meta = await kvGet<WatchlistMeta>(kvMetaKey(chatId)) || { flags: {}, addedDates: {}, addedPrices: {} };
      const sym = String(body.symbol).trim().toUpperCase();
      meta.addedPrices[sym] = body.price;
      if (!meta.addedDates[sym]) meta.addedDates[sym] = new Date().toISOString().slice(0, 10);
      await kvSet(kvMetaKey(chatId), meta);
      return NextResponse.json({ ok: true, symbol: sym, addedPrice: body.price });
    }

    // Auth check for watchlist modification actions
    // PATCH zzz88 — single-tenant: allow admin chatId (5057319640) without secret.
    // Restores click-to-edit on /portfolio and /watchlists dashboard pages.
    // External tools still need the secret if it's set.
    const ADMIN_CHATID = process.env.NEXT_PUBLIC_CHAT_ID || '5057319640';
    const isAdmin = String(chatId) === ADMIN_CHATID;
    if (!isAdmin) {
      if (!BOT_SECRET || secret !== BOT_SECRET) {
        return NextResponse.json({ error: 'Unauthorized — server secret not configured or token mismatch' }, { status: 401 });
      }
    }

    let updated: string[] = [];

    // zzz1092 (retest R1) — every symbol is checked by the shared validator. Market prefixes (NSE:, BSE:, US:, NYSE:, NASDAQ:)
    // and dotted US tickers (BRK.B) are KEPT as written. If any entry is invalid the WHOLE save is refused (HTTP 400, nothing
    // written) and the bad entries are listed — never filtered out quietly behind ok:true.
    const checkAll = (arr: unknown[]) => {
      const checks = arr.map(checkListSymbol);
      const rejected = checks.filter((c) => !c.ok).map((c) => ({ symbol: c.value, reason: (c as { reason: string }).reason }));
      return { values: checks.filter((c) => c.ok).map((c) => c.value), rejected };
    };
    if (body.watchlist && Array.isArray(body.watchlist)) {
      // Full replacement
      const c = checkAll(body.watchlist);
      if (c.rejected.length) return NextResponse.json({ ok: false, error: `Not saved: ${c.rejected.length} symbol${c.rejected.length === 1 ? '' : 's'} not valid`, rejected: c.rejected }, { status: 400 });
      updated = [...new Set(c.values)];
    } else if (body.action === 'add' && Array.isArray(body.symbols)) {
      const current = await kvGet<string[]>(kvKey(chatId)) || [...DEFAULT_WATCHLIST];
      const c = checkAll(body.symbols);
      if (c.rejected.length) return NextResponse.json({ ok: false, error: `Not saved: ${c.rejected.length} symbol${c.rejected.length === 1 ? '' : 's'} not valid`, rejected: c.rejected }, { status: 400 });
      const toAdd = c.values.filter((v) => !current.some((x) => sameListSymbol(x, v)));
      updated = [...current, ...toAdd];

      // Auto-set addedDate for new symbols
      const meta = await kvGet<WatchlistMeta>(kvMetaKey(chatId)) || { flags: {}, addedDates: {}, addedPrices: {} };
      const today = new Date().toISOString().slice(0, 10);
      for (const sym of toAdd) {
        if (!meta.addedDates[sym]) meta.addedDates[sym] = today;
      }
      await kvSet(kvMetaKey(chatId), meta);
    } else if (body.action === 'remove' && Array.isArray(body.symbols)) {
      const current = await kvGet<string[]>(kvKey(chatId)) || [...DEFAULT_WATCHLIST];
      const toRemove = body.symbols.map((s: string) => String(s).trim().toUpperCase());
      updated = current.filter((s: string) => !toRemove.some((r: string) => r === s || sameListSymbol(r, s)));
    } else {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    // Persist to KV store (no TTL — watchlist should persist forever)
    await kvSet(kvKey(chatId), updated); // no TTL: the user's Telegram watchlist (record); watchlist-meta likewise

    return NextResponse.json({
      ok: true,
      chatId,
      watchlist: updated,
      count: updated.length,
      action: body.action || 'replace',
      storage: isRedisAvailable() ? 'redis' : 'memory',
    });
  } catch (error) {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
}
