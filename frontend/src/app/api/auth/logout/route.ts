import { NextResponse, type NextRequest } from 'next/server';
import { SITE_COOKIE } from '@/lib/site-auth';
import { revokeSiteSession } from '@/lib/site-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    await revokeSiteSession(req);
    const res = NextResponse.json({ ok: true }, { headers });
    res.cookies.set(SITE_COOKIE, '', {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0,
    });
    return res;
  } catch {
    return NextResponse.json({ ok: false, error: 'session_unavailable' }, { status: 503, headers });
  }
}
