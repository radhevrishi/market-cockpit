// zzz1490 — server part of "Multibagger Bets": collects what the other tabs already hold for every small and mid cap, asks the company questions
// first and reads the chart only where they leave a chance (plus the strongest charts, for "leave alone"). Stored data and free daily prices, no AI.
// Written by the jobs bets-in / bets-us after each session → KV bets:v3:<market>.
import {disclosed,recover} from './bets-filings';
import { kvGet, kvSet } from './kv';
import { yieldToServer } from './screener/yield';
import { cleanFilingLine } from './filing-text';
import { answer, atClose, BETS_V, MIN_CORE, order, type Bet, type BetIn, type BetMarket, type BetsAnswer, type Plant } from './bets';
import { mergePlants, utilOf } from './bets-plants';
import { catOf, catsOf, goalOf, putOff, type Cat, type Raw } from './bets-catalyst';
import { companyDocs, type Docs } from './bets-docs';
import { readChart, type ChartRead, type DayBar } from './bets-chart';

export const betsKey = (m: BetMarket) => `bets:v${BETS_V}:${m}`;
/** A figure for "Q3 2026" stated after that quarter ended: the source gave the filing's quarter, not the period of the figure, so the period is left out. */
const pastQuarter = (t: string, d: string | null): string => t.replace(/ Q([1-4]) (20\d\d)(?=:)/, (z, q, y) => (d && Date.parse(d) > Date.UTC(+y, +q * 3, 20) ? '' : z));
export const rawKey = (m: BetMarket) => `bets-texts:v1:${m}`;
const eventWords=/\b(?:commissioned|commenced|awarded|signed|secured|contracts?|orders?|capacity expansion|launched|FDA|USFDA|acquired)\b/i;
const INDEX: Record<BetMarket, string> = { IN: 'NIFTYBEES', US: 'SPY' };
const bare = (t: unknown) => String(t ?? '').toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/, '').replace(/\.(NS|BO)$/, '').trim();
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s);

/** Completed daily bars, India with missing sessions filled and splits adjusted: the same bars the sell rule reads. */
export async function betBars(m: BetMarket, t: string): Promise<DayBar[] | null> {
  const [{ getDailySeries }, { sessionState }, { fillIndiaFromBhav }, { adjustIndiaGaps }] = await Promise.all([import('./chart-data'), import('./exit-rule-server'), import('./india-bhav-fill'), import('./exit-rule')]);
  let s = await getDailySeries(m, t, '5y').catch(() => null);
  if (m === 'IN' && (!s || !Array.isArray(s.bars) || s.bars.length < 220)) { const b = await getDailySeries(m, t, '5y', 'BSE').catch(() => null); if (b && Array.isArray(b.bars) && b.bars.length > (s?.bars?.length ?? 0)) s = b; }
  if (!s || !Array.isArray(s.bars) || s.bars.length < 2) return null;
  let bars = m === 'IN' ? (await fillIndiaFromBhav(s.bars, t)).bars : s.bars;
  if (!Array.isArray(bars) || !bars.length || bars.some((b,i)=>!b || !Number.isFinite(b.t) || b.t<=0 || b.t>8.64e15 || (i>0 && bars[i-1].t>=b.t) || ![b.o,b.h,b.l,b.c].every(v=>Number.isFinite(v)&&v>0) || b.h<b.l || (b.v!=null&&(!Number.isFinite(b.v)||b.v<0)))) return null;
  const { today, unfinished } = sessionState(m);
  if (unfinished && isoDay(bars[bars.length - 1].t) === today) bars = bars.slice(0, -1);
  if (m === 'IN') bars = adjustIndiaGaps(bars).bars;
  return bars.filter((b) => b.o > 0 && b.h > 0 && b.l > 0 && b.c > 0).slice(-640).map((b) => ({ d: isoDay(b.t), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 }));
}

type Parts = Pick<BetIn, 'book' | 'theme' | 'raise' | 'guide' | 'ladder' | 'plant' | 'projects'> & { raw: Raw[]; ready: Cat[] };
/** Long-running spending themes for the Tailwind question. Narrower than the list of the gainers page, which also calls refineries and all chemicals structural. */
const SPENDING = new Set(['AI / data-centre infrastructure', 'Power grid / transformers / T&D', 'Power generation & gas turbines', 'Renewables / solar / storage', 'Defence & aerospace', 'Railways & metro', 'Electronics / EMS / semiconductors', 'Pharma CDMO / API / healthcare']);
const SPEND_NAME: Record<string, string> = { 'Pharma CDMO / API / healthcare': 'Medicines and their ingredients' };
/** Where the exchange's industry word misleads: what the company really makes. */
const MAKES: Record<string, { name: string; theme?: string }> = {
  'IN:OLECTRA': { name: 'Electric buses' }, 'IN:BEPL': { name: 'Engineering plastics (ABS)' }, 'IN:VADILALIND': { name: 'Ice cream' }, 'IN:SHAILY': { name: 'Precision plastics, injection pens' }, 'IN:SOTL': { name: 'Transformer oils and lubricants' },
  'IN:HALDYNGL': { name: 'Glass bottles' }, 'IN:MTARTECH': { name: 'Precision parts for nuclear, space and clean energy', theme: 'Power generation & gas turbines' }, 'IN:TANAA': { name: 'Aircraft parts and airfield', theme: 'Defence & aerospace' },
};
/** Everything the other tabs know, by ticker. A source that fails is named and leaves its answers open. */
async function collect(m: BetMarket, rows: any[]): Promise<{ of: (r: any) => Parts; failed: string[] }> {
  const failed: string[] = [], now = Date.now(), young = (d: string | null | undefined, days: number) => !!d && now - Date.parse(d) < days * 86_400_000;
  const part = async <T,>(name: string, f: () => Promise<T | null>): Promise<T | null> => { try { const v = await f(); if (v == null) failed.push(name); await yieldToServer(); return v; } catch (e) { console.warn(`[bets] ${m} ${name}:`, (e as Error)?.message || e); failed.push(name); return null; } };
  const T = await import('./transformational/core'), add = (by: Map<string, Raw[]>, t: string, x: Raw) => { const l = by.get(t); if (l) l.push(x); else by.set(t, [x]); };

  const book = await part('results', async () => { const b = await (await import('./results-book-server')).getBook(m); return b ? new Map(b.rows.map((r) => [bare(r.t), { tier: String(r.tier), q: r.q ?? null, fd: r.fd }])) : null; });
  const raise = await part('guidance changes', async () => {
    const [{ readBoard }, { changeText }] = await Promise.all([import('./guidance-board/server'), import('./guidance-board/view')]), b = await readBoard(m); if (!b) return null;
    const by = new Map<string, NonNullable<BetIn['raise']>>();
    for (const r of [...b.rows].sort((x, y) => x.d.localeCompare(y.d))) if (r.k !== 'UNSURE' && young(r.d, 120)) by.set(bare(r.t), { kind: r.k, d: r.d, change: cut(changeText(r), 120), cred: r.cred ? { label: r.cred.label, p: r.cred.p } : null, url: r.src?.u ?? null });
    return by;
  });
  const rot = await part('sector rotation', async () => {
    const v = (await (await import('./rotation-engine/server')).getRotation(m)).value; if (!v) return null;
    const g = new Map(v.groups.map((x) => [x.id, x]));
    const quad = (id: string | null | undefined) => { const x = id ? g.get(id) : undefined; if (!x) return null; const q = x.board?.quad ?? x.est?.quad; return { name: x.name, x3: x.x3, flow: x.board ? q === 'Leading' || q === 'Improving' : x.x3 != null ? x.x3 >= 0 : null }; };
    return { by: new Map(v.stocks.map((s) => [bare(s.t), quad(s.th) ?? quad(s.ind)])), ind: (name: string | null) => quad(name ? `ind:${name}` : null) };
  });
  const tg = await part('company events', async () => {
    const by = new Map<string, Raw[]>(), theme = new Map<string, string>();
    for (const x of await (await import('./transformational/reviewed')).loadReviewed(200, m)) {
      const t = bare(x.ticker); if (x.theme && x.theme !== T.OTHER_THEME) theme.set(t, x.theme);
      if (['RESULTS','GUIDANCE','TURNAROUND'].includes(x.kind) && !eventWords.test(T.bestHeadline(x))) continue;
      const own = x.evidence === 'official' && !x.needsCheck, pct = own ? x.orderToRevenuePct ?? null : null;
      add(by, t, { text: T.bestHeadline(x), d: (x.eventDate || x.sessionDate).slice(0, 10), src: x.needsCheck ? 'news, not certain' : own ? 'exchange filing' : 'press', url: x.sourceUrl ?? null, own, pct, of: pct != null ? 'yearly sales' : null });
    }
    return { by, theme };
  });
  // every text the other tabs keep: radar lines, filings, press releases (USA: 8-K), order and plant sightings
  const text = await part('stored company texts', async () => {
    const st = await (await import('./ai-screeners/text-store')).readTextStore(m); if (!st) return null;
    const by = new Map<string, Raw[]>();
    for (const [t, l] of Object.entries(st.by)) for (const e of l) if (typeof e.line==='string' && (e.family !== 'GUIDANCE' && e.family !== 'EARNINGS' || eventWords.test(e.line))) add(by, bare(t), { text: e.line, d: e.date ? e.date.slice(0, 10) : null, src: m === 'US' ? 'SEC filing' : 'company papers', url: null, own: true });
    return by;
  });
  const filings = m !== 'IN' ? null : await part('exchange filings', async () => {
    const by = new Map<string, Raw[]>();
    const q = await (await import('./db')).dbQuery<{ symbol: string; day: string; title: string; text: string | null; url: string | null }>("SELECT symbol, to_char(d,'YYYY-MM-DD') AS day, title, text, url FROM filing_archive WHERE market='IN' AND d > now() - interval '200 days' AND symbol=ANY($1::text[]) AND (kind IN ('ORDER','CAPACITY','DEAL','APPROVAL','PRODUCT') OR (kind IN ('OTHER','REPORT','GUIDANCE','RESULTS') AND concat_ws(' ',title,text) ~* 'approv|FDA|launch|commission|contract|award|capacity|selects|commercial production')) ORDER BY d DESC, id LIMIT 20000", [rows.map(r=>bare(r.t))]);
    if (!q) throw Error('Exchange archive unavailable');
    for (const f of q) for(const line of new Set([f.title,f.text])) if(line) add(by, bare(f.symbol), { text: line, d: f.day, src: 'exchange filing', url: f.url, own: true });
    return by;
  });
  const plantCats = new Map<string, Cat[]>(), put = (by: Map<string, Cat[]>, t: string, x: Cat) => { const l = by.get(t); if (l) l.push(x); else by.set(t, [x]); };
  const plant = await part('new plants', async () => {
    const [{ capexBoard }, { STAGE_WORD }] = await Promise.all([import('./capex/server'), import('./capex/core')]), by = new Map<string, Plant[]>();
    for (const p of (await capexBoard(m)).projects) {
      const t = bare(p.ticker), done = p.stage==='COMMISSIONED'||p.stage==='RAMPING';
      if (p.sizePct != null || p.amount != null || p.product) put(plantCats, t, { k: 'PLANT', t: cut(`${p.product ? `${p.product}: ` : 'New capacity (product not stated): '}${(STAGE_WORD[p.stage] ?? String(p.stage)).toLowerCase()}${p.commissioning ? `, due ${p.commissioning}` : ''}`, 150), d: p.lastDate?.slice(0, 10) ?? null, done, pct: p.sizePct != null && p.sizeBase === 'net fixed assets' && p.sizePct <= 500 ? Math.round(p.sizePct) : null, of: p.sizePct != null && p.sizeBase === 'net fixed assets' && p.sizePct <= 500 ? 'net fixed assets' : null,
        amt: p.amount == null ? null : p.amountUnit === 'USD_M' ? `$${Math.round(p.amount)}M` : `₹${Math.round(p.amount).toLocaleString('en-IN')} Cr`, src: 'capex tracker', url: p.events[0]?.url ?? null, own: true });
      const tracked=by.get(t)??[];
      tracked.push({ stage: STAGE_WORD[p.stage] ?? String(p.stage), amount: p.amount == null ? null : p.amountUnit === 'USD_M' ? `$${Math.round(p.amount)}M` : `₹${Math.round(p.amount).toLocaleString('en-IN')} Cr`, size: p.sizePct != null && p.sizeBase ? `${Math.round(p.sizePct)}% of ${p.sizeBase}` : null,
        product: p.product, use: p.utilisation, due: p.commissioning, delays: p.delays, funding: [...p.funding].map(String), date: p.lastDate, url: p.events[0]?.url ?? null });
      by.set(t,tracked);
    }
    return by;
  });
  const guide = await part('guidance', async () => {
    const [{ getUniverseBundle, buildUniverseResponse }, { buildLibrary }] = await Promise.all([import('./guidance-universe-service'), import('./company-library')]);
    const recs = buildUniverseResponse(await getUniverseBundle(now), { market: m }).records as any[], by = new Map<string, NonNullable<BetIn['guide']>>(), rank: Record<string, number> = { EPS: 0, PAT: 1, REVENUE: 2 };
    for (const e of buildLibrary(recs, [], rows, m)) {
      const l = e.lines.filter((x) => x.low != null && !x.check && x.metric in rank && young(x.date, 200)).sort((x, y) => rank[x.metric] - rank[y.metric] || String(y.date).localeCompare(String(x.date)))[0];
      if (l) by.set(bare(e.t), { metric: l.metric, period: l.period, text: `${l.text} ${l.metric === 'REVENUE' ? 'sales' : 'profit'}`, low: l.low!, date: l.date, url: l.url });
    }
    return by;
  });
  const ladder = await part('transformation ladder', async () => (await import('./ai-screeners/server')).ladderFor(m, rows));

  // how fast each industry sells more, against the middle industry of the market
  const mid = (a: number[]) => { const q = [...a].sort((x, y) => x - y); return q.length ? q[q.length >> 1] : null; }, inds = new Map<string, number[]>();
  for (const r of rows) if (typeof r.revTTMYoY === 'number' && r.ind) { const l = inds.get(r.ind); if (l) l.push(r.revTTMYoY); else inds.set(r.ind, [r.revTTMYoY]); }
  const indG = new Map([...inds].filter(([, v]) => v.length >= 5).map(([k, v]) => [k, mid(v)!])), gAll = mid([...indG.values()]);

  return { failed, of: (r) => {
    const t = bare(r.t), ind: string | null = r.ind ?? r.sec ?? null, g = rot?.by.get(t) ?? rot?.ind(r.ind ?? null) ?? null, mk = MAKES[`${m}:${t}`];
    // a hospital is not a medicine maker, whatever the wide theme says
    const care = /hospital|healthcare service|nursing|diagnos/i.test(ind ?? ''), wide = mk?.theme ?? tg?.theme.get(t) ?? T.themeOf([], ind, r.n).theme, spend = wide && SPENDING.has(wide) && !(care && wide.startsWith('Pharma')) ? wide : null;
    const name = mk?.name ?? (spend ? SPEND_NAME[spend] ?? spend : ind ?? g?.name ?? null), rs = raise?.get(t) ?? null;
    const ready: Cat[] = [...(plantCats.get(t) ?? []),...(m==='IN'?disclosed(t,now):[])];
    if (rs?.kind === 'RAISE') ready.push({ k: 'GUIDE', t: `Guidance raised: ${pastQuarter(rs.change, rs.d)}`, d: rs.d, done: true, pct: null, of: null, amt: null, src: 'company guidance', url: rs.url, own: true });
    const plants = mergePlants(plant?.get(t) ?? []);
    return { book: book?.get(t) ?? null, raise: rs, projects: plants, plant: plants[0] ?? null, guide: guide?.get(t) ?? null, ladder: ladder?.get(t) ?? null, ready, raw: [...(tg?.by.get(t) ?? []), ...(filings?.get(t) ?? []), ...(text?.get(t) ?? [])],
      theme: name ? { name, structural: !!spend, flow: g?.flow ?? null, x3: g?.x3 ?? null, g: r.ind ? indG.get(r.ind) ?? null : null, gAll, label: ind } : null };
  } };
}
const LOOKED: Record<BetMarket, string[]> = { IN: ['exchange filings', 'the newest earnings call and presentation', 'orders and events', 'the capex tracker', 'guidance changes'], US: ['SEC press releases', 'orders and events', 'the capex tracker', 'guidance changes'] };
/** all texts of one company → its catalysts */
function catalysts(m: BetMarket, r: any, raw: Raw[], ready: Cat[]): Cat[] {
  const mc = typeof r.mc === 'number' ? r.mc : null, sales = mc != null && r.ps > 0 ? mc / r.ps : null;
  return catsOf(putOff([...ready, ...raw.flatMap(x=>{
    const first=catOf(x,m,sales,mc);
    if(!x.own || x.pct!=null || !eventWords.test(x.text))return [first];
    const parts=x.text.split(/(?<=[a-z0-9]\.)(?=\s+[A-Z])|\n+/).slice(0,12);
    return parts.length<2?[first]:[first,...parts.filter(p=>eventWords.test(p)).map(text=>catOf({...x,text:text.trim()},m,sales,mc))];
  })], raw));
}

const running = new Map<BetMarket, Promise<BetsAnswer>>();
/** One calculation at a time per market. */
export function buildBets(m: BetMarket, deadline = Date.now() + 12 * 60_000): Promise<BetsAnswer> {
  const r = running.get(m); if (r) return r;
  const p = run(m, deadline).finally(() => running.delete(m)); running.set(m, p); return p;
}
async function run(m: BetMarket, deadline: number): Promise<BetsAnswer> {
  const [{ getSnapshot }, { outOfUniverse, isLender, CYCLICAL_RE }] = await Promise.all([import('./screener/snapshot-cache'), import('./ai-screeners/core')]);
  const snap = await getSnapshot(m), rows: any[] = Array.isArray(snap?.rows)?(snap?.rows??[]).filter(r=>typeof r?.t==='string'&&bare(r.t)):[];
  if (!rows.length) throw new Error('the stock screener has no data yet');
  const C = await collect(m, rows), out: Record<string, number> = {}, list: Array<{ x: BetIn; b: Bet }> = [], texts = new Map<string, { raw: Raw[]; ready: Cat[]; more?: Raw[] }>();
  let k = 0;
  for (const r of rows) {
    if (++k % 200 === 0) await yieldToServer();
    const why = outOfUniverse(m, r) ?? (isLender(r.ind ?? r.sec ?? null) ? 'bank or lender' : null);
    if (why) { out[why] = (out[why] ?? 0) + 1; continue; }
    const { raw, ready, ...known } = C.of(r), row = { ...r, t: bare(r.t) };
    const x: BetIn = { m, r: row, ...known, cats: catalysts(m, row, raw, ready), looked: LOOKED[m], read: m === 'US' && raw.some(x=>x.own && x.text?.trim()), cyclical: CYCLICAL_RE.test(String(r.ind ?? '')), chart: null };
    texts.set(row.t, { raw, ready }); list.push({ x, b: answer(x) });
  }
  const scored = list.length, clean = list.filter((z) => z.b.co !== 'fail'), open = clean.filter((z) => z.b.core >= MIN_CORE), up = (r: any) => r.px > r.ema50 && r.ema50 > r.ema200;
  // charts that look good on companies that fail: only the most traded, to say "leave alone"
  const tempting = list.filter((z) => z.b.co === 'fail' && up(z.x.r)).sort((a, b) => (b.b.adv ?? 0) - (a.b.adv ?? 0)).slice(0, 150), todo = [...open, ...tempting];
  const ix = await betBars(m, INDEX[m]); if (!ix?.length) throw new Error('no index prices');
  // the listed companies' own papers (India): pages and PDFs, a slice a run; catalysts are worked out again with them
  const docs: Docs | null = m === 'IN' ? await companyDocs([...open].sort((a, b) => a.x.cats.length - b.x.cats.length || (b.b.core - a.b.core)).map((z) => z.x.r.t), Math.min(deadline - 4 * 60_000, Date.now() + 7 * 60_000)).catch((e) => { console.warn('[bets] papers:', (e as Error)?.message || e); C.failed.push("the companies' own papers"); return null; }) : null;
  if (docs) for (const z of open) {
    const t = z.x.r.t, own = texts.get(t)!; z.x.read = docs.read.has(t); z.x.missed = docs.missed.get(t);
    own.more = (docs.by.get(t) ?? []).map((l) => ({ text: l.x, d: l.d, src: l.s, url: l.u, own: true })); z.x.cats = catalysts(m, z.x.r, [...own.raw, ...own.more], own.ready); z.b = answer(z.x);
  }
  if (docs) console.log(`[bets] ${m} papers: ${docs.read.size} of ${open.length} companies, ${docs.pdfs} PDFs read, ${docs.pdfFailed} not readable`);
  if (m === 'US') {   // sentences of the newest SEC press releases, read one company at a time
    const { companyTextEvidence } = await import('./transformational/next-pgel-server'); let i = 0; const until = Math.min(deadline - 4 * 60_000, Date.now() + 6 * 60_000);
    await Promise.all([0, 1, 2].map(async () => {
      while (i < open.length && Date.now() < until) {
        const z = open[i++], t = z.x.r.t, own = texts.get(t)!, e = await companyTextEvidence('US', t).catch(() => null); if (!e) continue;
        const more: Raw[] = [...e.filings.map((x) => ({ text: x, d: null, src: 'SEC press release', url: null, own: true })), ...e.docs.map((l) => ({ text: l.line, d: l.date, src: 'company document', url: null, own: true })), ...e.capex.map((l) => ({ text: l.line, d: l.date, src: 'capex tracker', url: null, own: true }))];
        z.x.read = z.x.read || more.length > 0; own.more = more; z.x.cats = catalysts('US', z.x.r, [...own.raw, ...more], own.ready); z.b = answer(z.x); await yieldToServer();
      }
    }));
  }
  const { noticesOf } = await import('./bets-overall'), today = new Date().toISOString().slice(0, 10);
  for (const z of open) { const own = texts.get(z.x.r.t)!, l = noticesOf([...own.raw, ...(own.more ?? [])], today), g = z.x.cats.length ? null : goalOf(own.raw, m), u = utilOf([...own.raw, ...(own.more ?? [])]); if (l.length || g || u) { z.x.notice = l; z.x.goal = g ?? undefined; z.x.util = u ?? undefined; z.b = answer(z.x); } }
  const index = new Map(ix.map((b) => [b.d, b.c])), session = ix[ix.length - 1].d, bets: Bet[] = []; let i = 0, charts = 0, late = 0, old = 0;
  const work = async () => {
    while (i < todo.length) {
      const z = todo[i++]; let ch: ChartRead | null = null, before: number | null = null;
      if (Date.now() < deadline) { const b = await betBars(m, z.x.r.t).catch(() => null); if (b) { ch = readChart(b, index, m); before = b[b.length - 2]?.c ?? null; await yieldToServer(); } } else late++;
      // prices that stopped earlier than the index say nothing about today
      if (ch && ch.d < session) { ch = null; old++; }
      if (ch) charts++;
      const b = ch ? answer({ ...z.x, r: atClose(z.x.r, ch.c, before), chart: ch }) : z.b;
      if (b.co !== 'fail' || (b.ch?.trend === 'yes' && b.ch.baseState === 'yes' && b.ch.buy === 'yes')) bets.push(b);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  bets.sort(order);
  const failed = [...C.failed, ...(late ? [`charts of ${late} companies`] : []), ...(old ? [`today's price of ${old} companies`] : [])];
  const n = (g: Bet['g']) => bets.filter((b) => b.g === g).length;
  const included=new Set(bets.map(b=>b.t));
  const checked:NonNullable<BetsAnswer['checked']>=list.map(({b})=>({
    t:b.t,n:b.n,core:b.core,state:included.has(b.t)?'listed':b.co==='fail'?'fail':'thin',
    gaps:b.qs.slice(0,7).filter(q=>b.co==='fail'?q.s==='no'&&q.id!=='theme':q.s!=='yes').map(q=>q.id)
  }));
  const a: BetsAnswer = { checked, ok: true, v: BETS_V, market: m, at: new Date().toISOString(), session, dataAt: snap?.builtAt ?? null, seen: rows.length, scored, thin: clean.length - open.length, charts, bets, counts: { buy: n('buy'), proof: n('proof'), watch: n('watch'), ignore: n('ignore'), pass: bets.filter((b) => b.co === 'pass').length }, failed, docs: { read: open.filter((z) => z.x.read).length, of: open.length }, out };
  // half a run must not replace a good answer
  if (charts < open.length * 0.6) throw new Error(`only ${charts} of ${todo.length} charts read`);
  await kvSet(betsKey(m), a, 14 * 86_400);
  // the texts the catalysts were chosen from (public filings and papers), kept to check the choice
  const shown = new Set(bets.map((b) => b.t)), rawOf = Object.fromEntries(open.filter((z) => shown.has(z.x.r.t)).map((z) => { const t = z.x.r.t, own = texts.get(t)!; return [t, { mc: z.x.r.mc ?? null, ps: z.x.r.ps ?? null, ready: own.ready, raw: [...own.raw, ...(own.more ?? [])] }]; }));
  await kvSet(rawKey(m), rawOf, 14 * 86_400).catch(() => null);
  return a;
}

const mem = new Map<BetMarket, { at: number; v: BetsAnswer }>();
export async function readBets(m: BetMarket): Promise<BetsAnswer | null> {
  const h = mem.get(m); if (h && Date.now() - h.at < 60_000) return h.v;
  // after a change of the rules the list of the version before stays until the new one is built (zzz1503)
  const v = (await kvGet<BetsAnswer>(betsKey(m)).catch(() => null)) ?? await kvGet<BetsAnswer>(`bets:v${BETS_V - 1}:${m}`).catch(() => null);
  if(!v || v.market!==m || !Array.isArray(v.bets))return h?.v??null;
  const now=Date.now(),asOf=Math.min(now,Date.parse(v.at));
  const result=m==='IN'?{...v,bets:v.bets.map(b=>recover(b,asOf))}:v;
  mem.set(m,{at:now,v:result});
  return result;
}
let tried: Partial<Record<BetMarket, number>> = {};
/** First visit after a deploy, or a missed job: build in the background, at most once in 30 minutes. */
export function wakeBets(m: BetMarket): void {
  if (running.has(m) || Date.now() - (tried[m] ?? 0) < 30 * 60_000) return;
  tried = { ...tried, [m]: Date.now() };
  void buildBets(m).catch((e) => console.warn(`[bets] ${m}:`, (e as Error)?.message || e));
}
export const betsRunning = (m: BetMarket) => running.has(m);
