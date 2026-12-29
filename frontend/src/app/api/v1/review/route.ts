// zzz1485 — week, month and year review (owner only). GET ?p=week|month|year[&fresh=1] · ?view=remind (reminders + closed days, for Home)
import { NextRequest, NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  try {
    const s = await import('@/lib/review-server');
    if (q.get('view') === 'remind') {
      const [{ holidayAhead, closedDays }, { berlin }] = await Promise.all([import('@/lib/review'), import('@/lib/autopilot')]);
      await import('@/lib/nse-holidays-server').then((h) => h.warmNseHolidays()).catch(() => undefined);
      const d = berlin(new Date()).d; return json({ ok: true, remind: await s.reminders(), holiday: holidayAhead(d), shut: closedDays(d, 9) });
    }
    const p = q.get('p') === 'month' ? 'month' : q.get('p') === 'year' ? 'year' : 'week';
    if (q.get('fresh') === '1') return json({ ok: true, r: await s.buildReview(p), old: false });
    return json({ ok: true, ...(await s.readReview(p)) });
  } catch { return json({ ok: false, error: 'The review could not be read just now.' }, 503); }
}
