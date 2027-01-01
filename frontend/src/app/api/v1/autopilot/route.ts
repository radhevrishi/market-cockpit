// zzz1483 — the autopilot's settings, trade log and last runs (owner only). GET · POST {action:'settings'|'back'|'run'}
import { NextRequest, NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: NextRequest) {
  try {
    const a = await import('@/lib/autopilot-server');
    const view=req.nextUrl.searchParams.get('view');
    if (view === 'support' || view === 'ipo') {
      const {supportStatus,supportPreview}=await import('@/lib/command-center/support-job');
      const market=req.nextUrl.searchParams.get('market');
      if (market==='IN'||market==='US') return json({ok:true,...await supportPreview(market,new Date(),view)});
      return json({ok:true,...await supportStatus(new Date(),view)});
    }
    if (req.nextUrl.searchParams.get('view') === 'trades') { const [trades, checks] = await Promise.all([a.readTrades(), a.readChecks()]); return json({ ok: true, trades: trades.slice(0, 400), checks }); }
    if (req.nextUrl.searchParams.get('view') === 'jobs') return json({ ok: true, ...(await (await import('@/lib/job-list')).jobList()) });
    if (req.nextUrl.searchParams.get('view') === 'message') { const { collectDigest } = await import('@/lib/daily-digest'), { digestText } = await import('@/lib/autopilot'); const k = req.nextUrl.searchParams.get('kind') === 'evening' ? 'evening' : 'morning'; return json({ ok: true, message: digestText(await collectDigest(k, new Date())) }); }
    const [settings, IN, US] = await Promise.all([a.autoSettings(), a.lastRun('IN'), a.lastRun('US')]);
    return json({ ok: true, settings, last: { IN, US } });
  } catch { return json({ ok: false, error: 'not readable just now' }, 503); }
}
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null) as any;
  try {
    const a = await import('@/lib/autopilot-server');
    if (b?.action === 'settings') return json({ ok: true, settings: await a.saveAutoSettings(b.settings) });
    if (b?.action === 'job-pause') return json({ ok: await (await import('@/lib/job-control')).pauseJob(String(b.name || ''), b.on === true) });
    if (b?.action === 'job-run') { const f = (globalThis as any).__MC_JOB_NOW__; return json({ ok: true, state: typeof f === 'function' ? f(String(b.name || '')) : 'off' }); }
    if (b?.action === 'back') return json({ ok: true, back: await a.bringBack() });
    if (b?.action === 'run') {
      const log: string[] = [], ctx = { deadline: Date.now() + 240_000, log: (m: string) => { log.push(m); } };
      const r = [await a.autopilotJob(ctx, 'IN'), await a.autopilotJob(ctx, 'US')];
      return json({ ok: r.every((x) => x.ok), log, error: r.map((x) => x.error).filter(Boolean).join(' · ') || null });
    }
    return json({ ok: false, error: 'unknown action' }, 400);
  } catch { return json({ ok: false, error: 'could not be saved, try again' }, 503); }
}
