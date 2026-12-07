// ─────────────────────────────────────────────────────────────────────────────
// /api/market/sector-map  (zzz513)
//
// The NSE quotes feed returns sector="Other" (and an empty industry) for a large
// chunk of small/micro-caps, which made the Risk Desk's "sector exposure" and
// Position Sizing's guardrails collapse into one giant "Other"/"Unknown" bucket.
//
// zzz1333: our own India Stock Screener snapshot carries each company's sector (as screener.in prints it) for every listed
// company. This route builds a { NSE_CODE: sector } map from it, caches it, and serves it so any page can resolve a real
// sector without guessing. (It used to read the frozen screener.in CSV download.)
// ─────────────────────────────────────────────────────────────────────────────

import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';


const norm = (s: string) => (s || '').toUpperCase().replace(/\.(NS|BO|NSE|BSE)$/i, '').trim();

// zzz513b — curated fallback for well-known NSE names that aren't in any of the
// bundled Screener screens (so they'd otherwise read "Unclassified"). Labels use
// the exact Screener "Industry Group" taxonomy so they merge with the CSV map.
// The CSV map always WINS over this; curated only fills genuine gaps.
const CURATED: Record<string, string> = {
  JAMNAAUTO: 'Auto Components', SCHAEFFLER: 'Auto Components', NRBBEARING: 'Auto Components',
  MENONBE: 'Auto Components', LUMAXTECH: 'Auto Components', LUMAXIND: 'Auto Components',
  ALKYLAMINE: 'Chemicals & Petrochemicals', HSCL: 'Chemicals & Petrochemicals',
  TANFACIND: 'Chemicals & Petrochemicals', JUBLINGREA: 'Chemicals & Petrochemicals',
  ULTRAMAR: 'Chemicals & Petrochemicals', NOCIL: 'Chemicals & Petrochemicals',
  VIYASH: 'Pharmaceuticals & Biotechnology', NGLFINE: 'Pharmaceuticals & Biotechnology',
  BETA: 'Pharmaceuticals & Biotechnology', GUFICBIO: 'Pharmaceuticals & Biotechnology',
  WENDT: 'Industrial Products', TIMETECHNO: 'Industrial Products', GOODLUCK: 'Industrial Products',
  JNKINDIA: 'Industrial Products', CARBORUNIV: 'Industrial Products', GRPLTD: 'Industrial Products',
  EXICOM: 'Electrical Equipment', SBCL: 'Electrical Equipment', MARINE: 'Electrical Equipment',
  ASTRAMICRO: 'Aerospace & Defense', PARAS: 'Aerospace & Defense', AVANTEL: 'Aerospace & Defense',
  TATATECH: 'IT - Services', PICCADIL: 'Beverages', IFBAGRO: 'Beverages',
  DREDGECORP: 'Engineering Services', DEEPINDS: 'Oil', JINDRILL: 'Oil',
  IRMENERGY: 'Gas', GAIL: 'Gas',
};

let _cache: { map: Record<string, string>; count: number; at: number } | null = null;
const TTL_MS = 6 * 60 * 60 * 1000; // 6h — the snapshot is rebuilt hourly

// zzz1333 — from our own India Stock Screener snapshot (every listed company, screener.in's Sector / Industry as read by our
// builder), not the frozen screener.in CSV download (public/data/screener, last written in October and only the owner's screens).
async function buildMap(): Promise<{ map: Record<string, string>; count: number }> {
  const map: Record<string, string> = {};
  try {
    const { getSnapshot } = await import('@/lib/screener/snapshot-cache');
    const snap = await getSnapshot('IN');
    for (const r of (snap?.rows || []) as any[]) {
      const t = norm(String(r?.t || '')); const sec = String(r?.sec || r?.ind || '').trim();
      if (t && sec && !map[t]) map[t] = sec;
    }
  } catch { /* no snapshot yet: curated list only */ }
  // Fill remaining gaps from the curated list (the snapshot always wins).
  for (const [t, s] of Object.entries(CURATED)) { if (!map[t]) map[t] = s; }
  return { map, count: Object.keys(map).length };
}

export async function GET() {
  const now = Date.now();
  if (!_cache || now - _cache.at > TTL_MS) {
    const { map, count } = await buildMap();
    _cache = { map, count, at: now };
  }
  return NextResponse.json(
    { count: _cache.count, sectors: _cache.map, generated_at: new Date(_cache.at).toISOString() },
    { headers: { 'Cache-Control': 'public, max-age=1800' } },
  );
}
