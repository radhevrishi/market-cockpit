import { NextResponse, type NextRequest } from 'next/server';
import {expectedToken,safeEqual,SITE_COOKIE} from '@/lib/site-auth';
import {previewBrokerSnapshot,confirmBrokerSnapshot} from '@/lib/broker-snapshot';
import { readPortfolioState, savePortfolioState, PortfolioConflict, requirePortfolioRevision } from '@/lib/portfolio-durable';

export const dynamic = 'force-dynamic';

const BOT_SECRET = process.env.MC_BOT_SECRET || '';

/* ── Types ─────────────────────────────────────────────── */
export interface PortfolioHolding {
  symbol: string;
  entryPrice: number;     // avg buy price in ₹
  quantity: number;        // number of shares
  weight: number;          // % allocation (0-100) — can be manual or auto-calculated
  addedAt: string;         // ISO date
  notes?: string;          // optional user notes
}

export interface PortfolioData {
  holdings: PortfolioHolding[];
  updatedAt: string;
}

function kvKey(chatId: string): string {
  return `portfolio:${chatId}`;
}

/**
 * GET /api/portfolio?chatId=xxx
 * Returns the full portfolio for a given chat ID
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const chatId = searchParams.get('chatId') || 'default';

  try {
  const stored = await readPortfolioState(kvKey(chatId));
  if (stored && stored.holdings && Array.isArray(stored.holdings)) {
    return NextResponse.json({
      chatId,
      holdings: stored.holdings,
      count: stored.holdings.length,
      source: 'durable',
      version: stored.version,
      exists: stored.exists,
      updatedAt: stored.updatedAt,
    },{headers:{'Cache-Control':'private, no-store'}});
  }

  return NextResponse.json({
    chatId,
    holdings: [],
    count: 0,
    source: 'default',
    version: 0,
    exists: false,
    updatedAt: new Date().toISOString(),
  });
  } catch { return NextResponse.json({error:'Portfolio storage unavailable'}, {status:503}); }
}

/**
 * POST /api/portfolio
 * Actions: 'set' (full replace), 'add', 'update', 'remove'
 * Body: { chatId, secret, action, holdings/holding/symbols }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { chatId = 'default', secret } = body;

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

    const existing = await readPortfolioState(kvKey(chatId));
    if(body.action==='broker-preview'||body.action==='broker-confirm'){
      const want=await expectedToken();
      const got=request.cookies.get(SITE_COOKIE)?.value||'';
      if(!isAdmin||!want||!got||!safeEqual(want,got))return NextResponse.json({error:'Owner login required for brokerage import'}, {status:403});
      if(typeof body.csv!=='string'||typeof body.account!=='string'||body.singleAccount!==true)return NextResponse.json({error:'A snapshot and explicit single-account confirmation are required'}, {status:400});
      requirePortfolioRevision(existing.version,body.baseVersion,true);
      if(body.action==='broker-preview'){
        try{
          const preview=previewBrokerSnapshot(existing.holdings,body.csv,body.account,existing.version,existing.snapshotCursor??null);
          // The client must confirm the same snapshot and revision; no write on preview.
          return NextResponse.json({ok:true,preview});
        }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Invalid snapshot'}, {status:400});}
      }
      let next:ReturnType<typeof confirmBrokerSnapshot>;
      try{
        next=confirmBrokerSnapshot(existing.holdings,body.csv,body.account,existing.version,existing.snapshotCursor??null,body.confirmation);
      }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Invalid confirmation'}, {status:409});}
      const saved=next.apply?await savePortfolioState(kvKey(chatId),existing,next.holdings,new Date().toISOString(),next.cursor):existing;
      return NextResponse.json({ok:true,holdings:saved.holdings,version:saved.version,updatedAt:saved.updatedAt,applied:next.apply});
    }
    requirePortfolioRevision(existing.version, body.baseVersion, body.action === 'set');
    let holdings: PortfolioHolding[] = existing.holdings.map(h=>({...h}));

    if (body.action === 'set' && Array.isArray(body.holdings)) {
      // Full replacement
      holdings = body.holdings.map((h: any) => ({
        symbol: String(h.symbol).trim().toUpperCase(),
        entryPrice: Number(h.entryPrice) || 0,
        quantity: Number(h.quantity) || 0,
        weight: Number(h.weight) || 0,
        addedAt: h.addedAt || new Date().toISOString(),
        notes: h.notes || '',
      })).filter((h: PortfolioHolding) => h.symbol.length > 0 && /^[A-Z0-9&-]+$/.test(h.symbol));
    } else if (body.action === 'add' && body.holding) {
      // Add or update a single holding
      const h = body.holding;
      const symbol = String(h.symbol).trim().toUpperCase();
      if (!symbol || !/^[A-Z0-9&-]+$/.test(symbol)) {
        return NextResponse.json({ error: 'Invalid symbol' }, { status: 400 });
      }

      const idx = holdings.findIndex(x => x.symbol === symbol);
      const newHolding: PortfolioHolding = {
        symbol,
        entryPrice: Number(h.entryPrice) || 0,
        quantity: Number(h.quantity) || 0,
        weight: Number(h.weight) || 0,
        addedAt: h.addedAt || new Date().toISOString(),
        notes: h.notes || '',
      };

      if (idx >= 0) {
        // Update existing — average the entry price if quantity changes
        const old = holdings[idx];
        if (h.averageIn && newHolding.quantity > 0 && old.quantity > 0) {
          const totalQty = old.quantity + newHolding.quantity;
          newHolding.entryPrice = ((old.entryPrice * old.quantity) + (newHolding.entryPrice * newHolding.quantity)) / totalQty;
          newHolding.quantity = totalQty;
        }
        holdings[idx] = { ...old, ...newHolding };
      } else {
        holdings.push(newHolding);
      }
    } else if (body.action === 'update' && body.holding) {
      // Update specific fields of an existing holding
      const symbol = String(body.holding.symbol).trim().toUpperCase();
      const idx = holdings.findIndex(x => x.symbol === symbol);
      if (idx < 0) {
        return NextResponse.json({ error: 'Holding not found' }, { status: 404 });
      }
      const updates = body.holding;
      if (updates.entryPrice !== undefined) holdings[idx].entryPrice = Number(updates.entryPrice);
      if (updates.quantity !== undefined) holdings[idx].quantity = Number(updates.quantity);
      if (updates.weight !== undefined) holdings[idx].weight = Number(updates.weight);
      if (updates.notes !== undefined) holdings[idx].notes = String(updates.notes);
    } else if (body.action === 'remove' && Array.isArray(body.symbols)) {
      const toRemove = new Set(
        body.symbols.map((s: string) => String(s).trim().toUpperCase())
      );
      holdings = holdings.filter(h => !toRemove.has(h.symbol));
    } else {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    // Auto-calculate weights if not set
    const totalValue = holdings.reduce((sum, h) => sum + (h.entryPrice * h.quantity), 0);
    if (totalValue > 0) {
      for (const h of holdings) {
        if (!h.weight || h.weight === 0) {
          h.weight = Math.round(((h.entryPrice * h.quantity) / totalValue) * 10000) / 100;
        }
      }
    }

    const data: PortfolioData = {
      holdings,
      updatedAt: new Date().toISOString(),
    };

    const saved = await savePortfolioState(kvKey(chatId), existing, data.holdings, data.updatedAt);

    return NextResponse.json({
      ok: true,
      chatId,
      holdings,
      count: holdings.length,
      action: body.action,
      storage: 'durable',
      version: saved.version,
      updatedAt: saved.updatedAt,
    });
  } catch (error) {
    if(error instanceof PortfolioConflict)return NextResponse.json({error:error.message}, {status:409});
    if(error instanceof SyntaxError)return NextResponse.json({error:'Invalid JSON'}, {status:400});
    return NextResponse.json({error:'Portfolio write not confirmed'}, {status:503});
  }
}
