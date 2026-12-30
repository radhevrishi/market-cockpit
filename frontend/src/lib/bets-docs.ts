// zzz1492 — reads what listed companies filed themselves, for the Catalyst question of Multibagger Bets: screener.in's list of exchange
// announcements (it shows the newest five, so they are kept here and the record grows) and the newest earnings call transcript and presentation.
// Free text, no AI. A slice a run: pages once a day, each PDF once. KV bets-docs:v2:IN (v1 kept too few sentences of a paper; its announcements are taken over).
import { kvGet, kvSet } from './kv';
import { yieldToServer } from './screener/yield';

export interface DocLine { x: string; d: string | null; u: string | null; s: string }
interface Rec { at: string; /** page could be read */ ok: boolean; pending?: Array<{url:string;date:string;kind:string}>; ann: DocLine[]; pdf: Record<string, { d: string; s: string; l: string[] }> }
type Store = Record<string, Rec>;
const KEY = 'bets-docs:v2:IN', OLD = 'bets-docs:v1:IN', DAY = 86_400_000, TTL = 200 * 86_400;
const MI: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const linesOf = (r: Rec): DocLine[] => [...r.ann, ...Object.entries(r.pdf).flatMap(([u, p]) => p.l.map((x) => ({ x, d: p.d, u, s: p.s })))];
const young = (d: string | null, days: number, now: number) => !d || now - Date.parse(d) < days * DAY;

export interface Docs { by: Map<string, DocLine[]>; /** companies whose own papers were looked at */ read: Set<string>; /** newest papers that could not be opened, by company */ missed: Map<string, string[]>; pdfs: number; pdfFailed: number }
/** Text of the listed companies; `tickers` in order of importance. */
export async function companyDocs(tickers: string[], deadline: number): Promise<Docs> {
  const now = Date.now(); let old = await kvGet<Store>(KEY).catch(() => null);
  if (!old) old = Object.fromEntries(Object.entries((await kvGet<Store>(OLD).catch(() => null)) ?? {}).map(([t, r]) => [t, { ...r, ok: false, pdf: {} }]));
  const st: Store = Object.fromEntries(Object.entries(old).filter(([, r]) => young(r.at, 90, now)));
  let pdfs = 0, pdfFailed = 0;
  const [{ fetchScreenerHtml }, { parseAnnouncements }, { concallLinks }, { extractPdfText }, { paperLines }] = await Promise.all([import('./earnings/screener-fetch'), import('./ai-gainers/screener-company'), import('./gu-ai-check-server'), import('./pdf-text-extractor'), import('./bets-catalyst')]);
  const want = new Map<string, Array<{ url: string; date: string; kind: string }>>();
  let i = 0;
  const pages = async () => {
    while (i < tickers.length) {
      const t = tickers[i++], r = st[t];
      if(r?.pending) want.set(t,r.pending);
      if ((r?.ok && now - Date.parse(r.at) < 20 * 3_600_000) || Date.now() > deadline - 90_000) continue;
      let html: string | null = null;
      for (const u of [`https://www.screener.in/company/${encodeURIComponent(t)}/consolidated/`, `https://www.screener.in/company/${encodeURIComponent(t)}/`]) { html = (await fetchScreenerHtml(u, 12_000).catch(() => null))?.html ?? null; if (html) break; }
      if (!html) continue;
      const seen = new Set<string>();
      const ann = [...parseAnnouncements(html).flatMap(a=>[a.summary,a.subject].map(x=>({ x: x || '', d: a.dateIso?.slice(0, 10) ?? null, u: a.url, s: 'exchange filing' }))), ...(r?.ann ?? [])].filter((a) => { if (!a.x || !young(a.d, 200, now) || seen.has(a.x)) return false; seen.add(a.x); return true; }).slice(0, 60);
      const pdf = Object.fromEntries(Object.entries(r?.pdf ?? {}).filter(([, p]) => young(p.d, 220, now)));
      st[t] = { at: new Date().toISOString(), ok: true, ann, pdf };
      const links = concallLinks(html), pick = [links.find((l) => l.kind === 'TRANSCRIPT'), links.find((l) => l.kind === 'PRESENTATION')];
      want.set(t, pick.filter((l): l is NonNullable<typeof l> => l != null && !pdf[l.url]));
      await yieldToServer();
    }
  };
  await Promise.all([pages(), pages(), pages()]);
  const jobs = tickers.flatMap((t) => (want.get(t) ?? []).map((l) => ({ t, l })));
  let j = 0;
  const read = async () => {
    while (j < jobs.length && Date.now() < deadline - 40_000) {
      const { t, l } = jobs[j++], [mo, y] = l.date.split(/\s+/), d = MI[mo] ? `${y}-${MI[mo]}-01` : null;
      if (!d || !young(d, 220, now)) {want.set(t,(want.get(t)??[]).filter(x=>x.url!==l.url));continue;}
      const got = await extractPdfText(l.url, { maxBytes: 25_000_000, timeoutMs: 30_000, parseTimeoutMs: 20_000 }).catch(() => null);
      if (!got?.text) { pdfFailed++; continue; }
      pdfs++;
      st[t].pdf[l.url] = { d, s: l.kind === 'TRANSCRIPT' ? 'earnings call' : 'investor presentation', l: paperLines(got.text) };
      if (pdfs % 25 === 0) await kvSet(KEY, st, TTL).catch(() => null);
      await yieldToServer();
    }
  };
  await Promise.all([read(), read()]);
  for(const [t,links] of want) st[t].pending=links.filter(l=>!st[t].pdf[l.url]);
  await kvSet(KEY, st, TTL).catch((e) => console.warn('[bets-docs]', (e as Error)?.message || e));
  const mine = tickers.filter((t) => st[t]);
  return { by: new Map(mine.map((t) => [t, linesOf(st[t])])), missed: new Map(mine.flatMap((t) => { const l = [...new Set((st[t].pending ?? []).map((p) => (p.kind === 'TRANSCRIPT' ? 'earnings call' : 'presentation')))]; return st[t].ok && l.length ? [[t, l] as [string, string[]]] : []; })), read: new Set(mine.filter(t=>{const r=st[t];return r.ok && now-Date.parse(r.at)<2*DAY && !r.pending?.length && linesOf(r).some(l=>!!l.d && young(l.d,200,now))})), pdfs, pdfFailed };
}
