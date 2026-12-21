// zzz1402 — Command Center 5-line brief: what the company does (Yahoo profile), recent catalysts (official filing feed),
// 10-stage ladder, 15 transformations and the Story → Evidence score (AI Screeners' Transformation read). No AI model call.
import { NextRequest, NextResponse } from 'next/server';
import { cleanLabTicker } from '@/lib/company-lab/server';
import { yahooAbout } from '@/lib/us-prices';
import { GET as eventsGET } from '../events/route';
import { screenOne } from '@/lib/ai-screeners/server';
import { isLender } from '@/lib/ai-screeners/core';
import { companyBrief, briefEvidence } from '@/lib/command-center/company-brief';
import { companyTextEvidence } from '@/lib/transformational/next-pgel-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 40;
const memo = new Map<string, { at: number; v: unknown }>();
const ABOUT = new Map<string, { at: number; v: Awaited<ReturnType<typeof yahooAbout>> }>();

export async function GET(req: NextRequest) {
  const market = req.nextUrl.searchParams.get('market');
  const ticker = cleanLabTicker(req.nextUrl.searchParams.get('ticker') ?? '');
  if ((market !== 'US' && market !== 'IN') || !ticker) return NextResponse.json({ ok: false, error: 'Invalid market or ticker' }, { status: 400 });
  const key = `${market}:${ticker}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000 && req.nextUrl.searchParams.get('debug') !== '1') return NextResponse.json(hit.v, { headers: { 'Cache-Control': 'private, max-age=600' } });
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10);
  const aboutHit = ABOUT.get(key);
  const [about, ev, txt] = await Promise.all([
    aboutHit && Date.now() - aboutHit.at < 7 * 86_400_000 ? aboutHit.v : yahooAbout(ticker, market === 'IN' ? '.NS' : '').catch(() => null),
    // zzz1404 — the same feed as the Events panel (official filings + graded results + archives), not filings alone
    eventsGET(new NextRequest(new URL(`/api/v1/command-center/events?feed=1&market=${market}&ticker=${encodeURIComponent(ticker)}&days=200`, req.nextUrl.origin)))
      .then((r) => r.json()).then((j: any) => ({ events: Array.isArray(j?.events) ? j.events : [] })).catch(() => ({ events: [] as any[] })),
    // zzz1405 — the company's own text (radar lines, filings, guidance, capex, cards): the ladder used to read only the
    // Intelligence tab's evidence, which covers a few hundred names, so almost every company said "no evidence on file"
    companyTextEvidence(market, ticker).catch(() => null),
  ]);
  // zzz1405d — India: read the company's own newest concall transcript / investor presentation from the event feed (cached
  // PDF text, no AI) when the docs store has nothing for it — most small companies have no stored document
  const docDiag: string[] = [];
  if (market === 'IN' && txt && !txt.docs.length) {
    const DOC_RE = /transcript|investor presentation|earnings (call|presentation)|con\.? ?call|analysts?\/institutional|presentation/i;
    const urls: Array<{ url: string; date: string }> = ev.events.filter((e: any) => e?.url && /\.pdf(\?|$)/i.test(String(e.url)) && DOC_RE.test(`${e.title} ${e.detail ?? ''}`))
      .sort((a: any, b: any) => String(b.date).localeCompare(String(a.date))).slice(0, 2);
    const { extractPdfText } = await import('@/lib/pdf-text-extractor');
    // zzz1405e — no concall document in the exchange feed (it is only days deep): take screener.in's concall list (transcript / PPT)
    if (!urls.length) {
      const { fetchScreenerHtml } = await import('@/lib/earnings/screener-fetch');
      const { concallLinks } = await import('@/lib/gu-ai-check-server');
      for (const u of [`https://www.screener.in/company/${encodeURIComponent(ticker)}/consolidated/`, `https://www.screener.in/company/${encodeURIComponent(ticker)}/`]) {
        const got: any = await fetchScreenerHtml(u, 10_000).catch(() => null);
        docDiag.push(`screener ${u.includes('consolidated') ? 'consolidated' : 'standalone'}: ${got?.html ? `${got.html.length} bytes, concall documents ${concallLinks(got.html).length}` : `no page (${got?.error ?? 'failed'})`}`);
        if (!got?.html || !concallLinks(got.html).length) continue;
        const MI: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
        for (const l of concallLinks(got.html).slice(0, 2)) { const [mo, y] = l.date.split(/\s+/); urls.push({ url: l.url, date: MI[mo] ? `${y}-${MI[mo]}-01~` : '' }); }   // zzz1408: only the month is known — '~' prints as "Nov 2026", never an invented day
        break;
      }
    }
    for (const e of urls) {
      const pdf = await extractPdfText(String(e.url), { maxBytes: 15_000_000, timeoutMs: 15_000, parseTimeoutMs: 20_000 }).catch(() => null);
      docDiag.push(`${e.url.slice(0, 90)}: ${pdf?.text ? `${pdf.text.length} chars` : 'no text'}`);
      if (!pdf?.text) continue;
      for (const sen of pdf.text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z"])/)) {
        if (sen.length >= 40 && sen.length <= 360) txt.docs.push({ date: /~$/.test(String(e.date)) ? String(e.date) : String(e.date).slice(0, 10), line: sen.trim() });
        if (txt.docs.length >= 400) break;
      }
    }
  }
  const extra = briefEvidence(ev.events, txt, today);
  const one = await screenOne(market, ticker, extra).catch(() => null);
  if (about) { ABOUT.set(key, { at: Date.now(), v: about }); if (ABOUT.size > 500) ABOUT.delete(ABOUT.keys().next().value!); }
  const name = one?.name ?? ticker, industry = one?.ind ?? about?.industry ?? null;
  const lines = companyBrief({ name, industry, about: about?.summary ?? null, today, events: ev.events, ti: one?.ti ?? null,
    passes: one?.passes ?? [], evidence: one?.evidence ?? [], lender: isLender(industry) });
  const v = { ok: true, market, ticker, name, lines, at: new Date().toISOString() };
  if (req.nextUrl.searchParams.get('debug') === '1') return NextResponse.json({ ...v, evidence: extra, sources: txt && { radar: txt.radar.length, filings: txt.filings.length, guides: txt.guides.length, capex: txt.capex.length, headlines: txt.headlines.length, docs: txt.docs.length }, docDiag, ti: one?.ti });
  memo.set(key, { at: Date.now(), v }); if (memo.size > 300) memo.delete(memo.keys().next().value!);
  return NextResponse.json(v, { headers: { 'Cache-Control': 'private, max-age=600' } });
}
