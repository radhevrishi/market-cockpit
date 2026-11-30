// zzz1310f — GET /api/market/macro-cycle → RADHEV MACRO payload: cycle phase (FRED classifier), dual label, risk tilt, late-cycle
// sub-regime, curve move (bull / bear steepener …), VIX term structure, indicator tiles with history and z-scores, playbook,
// entry triggers, theme types A / B / C with the 25 themes, sizing inputs and golden rules. ?refresh=1 rebuilds both caches.
import { NextResponse } from 'next/server';
import { getMacro } from '@/lib/macro/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(req: Request) {
  const url = new URL(req.url);
  try {
    const p = await getMacro(url.searchParams.get('refresh') === '1');
    return NextResponse.json({ ok: true, ...p }, { headers: { 'Cache-Control': 'private, max-age=120' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: 'Macro data is being built — try again in a minute.', detail: String(e?.message || e).slice(0, 160) });
  }
}
