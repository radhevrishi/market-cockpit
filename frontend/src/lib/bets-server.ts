// zzz1490 — server part of "Multibagger Bets": collects what the other tabs already hold for every small and mid cap, asks the company questions
// first and reads the chart only where they leave a chance (plus the strongest charts, for "leave alone"). Stored data and free daily prices, no AI.
// Written by the jobs bets-in / bets-us after each session → KV bets:v2:<market>.
import { kvGet, kvSet } from './kv';
import { yieldToServer } from './screener/yield';
import { cleanFilingLine } from './filing-text';
import { answer, BETS_V, MIN_CORE, namesEvent, order, type Bet, type BetIn, type BetMarket, type BetsAnswer, type Plant } from './bets';
import { readChart, type ChartRead, type DayBar } from './bets-chart';

export const betsKey = (m: BetMarket) => `bets:v${BETS_V}:${m}`;
const INDEX: Record<BetMarket, string> = { IN: 'NIFTYBEES', US: 'SPY' };
const bare = (t: unknown) => String(t ?? '').toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/, '').replace(/\.(NS|BO)$/, '').trim();
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s);

/** Completed daily bars, India with missing sessions filled and splits adjusted: the same bars the sell rule reads. */
export async function betBars(m: BetMarket, t: string): Promise<DayBar[] | null> {
  const [{ getDailySeries }, { sessionState }, { fillIndiaFromBhav }, { adjustIndiaGaps }] = await Promise.all([import('./chart-data'), import('./exit-rule-server'), import('./india-bhav-fill'), import('./exit-rule')]);
  let s = await getDailySeries(m, t, '5y').catch(() => null);
  if (m === 'IN' && (!s || s.bars.length < 220)) { const b = await getDailySeries(m, t, '5y', 'BSE').catch(() => null); if (b && b.bars.length > (s?.bars.length ?? 0)) s = b; }
  if (!s || s.bars.length < 2) return null;
  let bars = m === 'IN' ? (await fillIndiaFromBhav(s.bars, t)).bars : s.bars;
  const { today, unfinished } = sessionState(m);
  if (unfinished && isoDay(bars[bars.length - 1].t) === today) bars = bars.slice(0, -1);
  if (m === 'IN') bars = adjustIndiaGaps(bars).bars;
  return bars.filter((b) => b.o > 0 && b.h > 0 && b.l > 0 && b.c > 0).slice(-640).map((b) => ({ d: isoDay(b.t), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 }));
}

type Parts = Pick<BetIn, 'book' | 'theme' | 'event' | 'raise' | 'guide' | 'ladder' | 'plant'>;
/** Everything the other tabs know, by ticker. A source that fails is named and leaves its answers open. */
async function collect(m: BetMarket, rows: any[]): Promise<{ of: (r: any) => Parts; failed: string[] }> {
  const failed: string[] = [], now = Date.now(), young = (d: string | null | undefined, days: number) => !!d && now - Date.parse(d) < days * 86_400_000;
  const part = async <T,>(name: string, f: () => Promise<T | null>): Promise<T | null> => { try { const v = await f(); if (v == null) failed.push(name); await yieldToServer(); return v; } catch (e) { console.warn(`[bets] ${m} ${name}:`, (e as Error)?.message || e); failed.push(name); return null; } };
  const T = await import('./transformational/core');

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
    const by = new Map<string, { e: NonNullable<BetIn['event']>; rank: number }>(), theme = new Map<string, string>();
    for (const x of await (await import('./transformational/reviewed')).loadReviewed(90, m)) {
      const t = bare(x.ticker); if (x.theme && x.theme !== T.OTHER_THEME) theme.set(t, x.theme);
      if (x.kind === 'RESULTS' || x.kind === 'GUIDANCE' || x.kind === 'TURNAROUND') continue;
      const d = (x.eventDate || x.sessionDate).slice(0, 10), pct = x.orderToRevenuePct ?? null, official = x.evidence === 'official', check = !!x.needsCheck, head = cleanFilingLine(T.bestHeadline(x));
      if (pct == null && !namesEvent(head)) continue;
      const rank = (check ? 0 : 1000) + (official ? 500 : 0) + (pct != null ? Math.min(pct, 200) : x.strength === 'TRANSFORMATIONAL' ? 40 : x.strength === 'INFLECTION' ? 15 : 0) + Math.max(0, 90 - (now - Date.parse(d)) / 86_400_000) / 10;
      if (rank > (by.get(t)?.rank ?? -1)) by.set(t, { rank, e: { d, head: cut(head, 170), big: x.strength === 'TRANSFORMATIONAL', pct, official, check, url: x.sourceUrl } });
    }
    return { by, theme };
  });
  const plant = await part('new plants', async () => {
    const [{ capexBoard }, { STAGE_WORD }] = await Promise.all([import('./capex/server'), import('./capex/core')]), by = new Map<string, Plant>();
    for (const p of (await capexBoard(m)).projects) {
      const t = bare(p.ticker); if (by.has(t)) continue;
      by.set(t, { stage: STAGE_WORD[p.stage] ?? String(p.stage), amount: p.amount == null ? null : p.amountUnit === 'USD_M' ? `$${Math.round(p.amount)}M` : `₹${Math.round(p.amount).toLocaleString('en-IN')} Cr`, size: p.sizePct != null && p.sizeBase ? `${Math.round(p.sizePct)}% of ${p.sizeBase}` : null,
        product: p.product, use: p.utilisation, due: p.commissioning, delays: p.delays, funding: [...p.funding].map(String), date: p.lastDate, url: p.events[0]?.url ?? null });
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

  return { failed, of: (r) => {
    const t = bare(r.t), g = rot?.by.get(t) ?? rot?.ind(r.ind ?? null) ?? null, own = tg?.theme.get(t) ?? T.themeOf([], r.ind ?? r.sec ?? null, r.n).theme, name = own && own !== T.OTHER_THEME ? own : null;
    return { book: book?.get(t) ?? null, raise: raise?.get(t) ?? null, event: tg?.by.get(t)?.e ?? null, plant: plant?.get(t) ?? null, guide: guide?.get(t) ?? null, ladder: ladder?.get(t) ?? null,
      theme: name || g ? { name: name ?? g!.name, structural: !!name && T.STRUCTURAL_THEMES.has(name), flow: g?.flow ?? null, x3: g?.x3 ?? null } : null };
  } };
}

const running = new Map<BetMarket, Promise<BetsAnswer>>();
/** One calculation at a time per market. */
export function buildBets(m: BetMarket, deadline = Date.now() + 12 * 60_000): Promise<BetsAnswer> {
  const r = running.get(m); if (r) return r;
  const p = run(m, deadline).finally(() => running.delete(m)); running.set(m, p); return p;
}
async function run(m: BetMarket, deadline: number): Promise<BetsAnswer> {
  const [{ getSnapshot }, { outOfUniverse, isLender, CYCLICAL_RE }] = await Promise.all([import('./screener/snapshot-cache'), import('./ai-screeners/core')]);
  const snap = await getSnapshot(m), rows: any[] = snap?.rows ?? [];
  if (!rows.length) throw new Error('the stock screener has no data yet');
  const C = await collect(m, rows), out: Record<string, number> = {}, list: Array<{ x: BetIn; b: Bet }> = [];
  let k = 0;
  for (const r of rows) {
    if (++k % 200 === 0) await yieldToServer();
    const why = outOfUniverse(m, r) ?? (isLender(r.ind ?? r.sec ?? null) ? 'bank or lender' : null);
    if (why) { out[why] = (out[why] ?? 0) + 1; continue; }
    const x: BetIn = { m, r: { ...r, t: bare(r.t) }, ...C.of(r), cyclical: CYCLICAL_RE.test(String(r.ind ?? '')), chart: null };
    list.push({ x, b: answer(x) });
  }
  const scored = list.length, clean = list.filter((z) => z.b.co !== 'fail'), open = clean.filter((z) => z.b.core >= MIN_CORE), up = (r: any) => r.px > r.ema50 && r.ema50 > r.ema200;
  // charts that look good on companies that fail: only the most traded, to say "leave alone"
  const tempting = list.filter((z) => z.b.co === 'fail' && up(z.x.r)).sort((a, b) => (b.b.adv ?? 0) - (a.b.adv ?? 0)).slice(0, 150), todo = [...open, ...tempting];
  const ix = await betBars(m, INDEX[m]); if (!ix) throw new Error('no index prices');
  const index = new Map(ix.map((b) => [b.d, b.c])), session = ix[ix.length - 1].d, bets: Bet[] = []; let i = 0, charts = 0, late = 0, old = 0;
  const work = async () => {
    while (i < todo.length) {
      const z = todo[i++]; let ch: ChartRead | null = null;
      if (Date.now() < deadline) { const b = await betBars(m, z.x.r.t).catch(() => null); if (b) { ch = readChart(b, index, m); await yieldToServer(); } } else late++;
      // prices that stopped earlier than the index say nothing about today
      if (ch && ch.d < session) { ch = null; old++; }
      if (ch) charts++;
      const b = ch ? answer({ ...z.x, chart: ch }) : z.b;
      if (b.co !== 'fail' || (b.ch?.trend === 'yes' && b.ch.baseState === 'yes' && b.ch.buy === 'yes')) bets.push(b);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  bets.sort(order);
  const failed = [...C.failed, ...(late ? [`charts of ${late} companies`] : []), ...(old ? [`today's price of ${old} companies`] : [])];
  const n = (g: Bet['g']) => bets.filter((b) => b.g === g).length;
  const a: BetsAnswer = { ok: true, v: BETS_V, market: m, at: new Date().toISOString(), session, dataAt: snap?.builtAt ?? null, seen: rows.length, scored, thin: clean.length - open.length, charts, bets, counts: { buy: n('buy'), proof: n('proof'), watch: n('watch'), ignore: n('ignore'), pass: bets.filter((b) => b.co === 'pass').length }, failed, out };
  // half a run must not replace a good answer
  if (charts < open.length * 0.6) throw new Error(`only ${charts} of ${todo.length} charts read`);
  await kvSet(betsKey(m), a, 14 * 86_400);
  return a;
}

const mem = new Map<BetMarket, { at: number; v: BetsAnswer }>();
export async function readBets(m: BetMarket): Promise<BetsAnswer | null> {
  const h = mem.get(m); if (h && Date.now() - h.at < 60_000) return h.v;
  const v = await kvGet<BetsAnswer>(betsKey(m)).catch(() => null);
  if (v?.bets) mem.set(m, { at: Date.now(), v });
  return v?.bets ? v : h?.v ?? null;
}
let tried: Partial<Record<BetMarket, number>> = {};
/** First visit after a deploy, or a missed job: build in the background, at most once in 30 minutes. */
export function wakeBets(m: BetMarket): void {
  if (running.has(m) || Date.now() - (tried[m] ?? 0) < 30 * 60_000) return;
  tried = { ...tried, [m]: Date.now() };
  void buildBets(m).catch((e) => console.warn(`[bets] ${m}:`, (e as Error)?.message || e));
}
export const betsRunning = (m: BetMarket) => running.has(m);
