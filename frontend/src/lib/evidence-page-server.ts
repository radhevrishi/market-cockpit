// zzz1446 — the company page's server part: every score that is already stored somewhere, read once for ONE company. No AI call, no
// fetch from another site, nothing about the owner's holdings. Each source has its own time limit, and one that fails is named.
import { getSnapshot } from './screener/snapshot-cache';
import { rsRanks } from './screener/rs-rank';
import { buyScore } from './command-center/buy-score';
import { readForensic } from './forensic-risk';
import { kvGet } from './kv';
import type { EvBoardRow, EvCompany, EvFacts, Mkt } from './evidence-page';

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const vs = (px: number | null, line: unknown): number | null => { const l = num(line); return px != null && l && l > 0 ? (px / l - 1) * 100 : null; };

export function companyOf(r: any): EvCompany {
  const px = num(r.px);
  return { n: String(r.n || r.t), ind: r.ind ?? r.sec ?? null, mc: num(r.mc), px, chg: num(r.chg), asOf: r.scanAt ? String(r.scanAt).slice(0, 10) : null,
    q: r.q ?? null, earnD: num(r.earnD) != null ? new Date(r.earnD * 86_400_000).toISOString().slice(0, 10) : null,
    revQ: num(r.revQYoY), epsQ: num(r.epsQYoY), revT: num(r.revTTMYoY), epsT: num(r.epsTTMYoY), opm: num(r.opmTTM), roce: num(r.roceFY), de: num(r.de) ?? num(r.deFY), pe: num(r.pe), ps: num(r.ps),
    p3m: num(r.perf3M), p1y: num(r.perf1Y), st: num(r.twSt), wk: num(r.twWk), health: num(r.twH),
    v50: vs(px, r.sma50), v200: vs(px, r.sma200), vHi: vs(px, r.hi52), adr: num(r.adrP), adv: num(r.adv$), acc: typeof r.accG === 'string' ? r.accG : null, accS: num(r.accS) };
}

const MB_MAX_AGE = 4 * 86_400_000;

export async function buildEvidence(m: Mkt, ticker: string, now = new Date()): Promise<EvFacts> {
  const t = ticker.toUpperCase(), failed: string[] = [];
  /** own time limit per source: a slow one is named, the others still show */
  const read = async <T>(name: string, ms: number, f: () => Promise<T>): Promise<T | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([f(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('too slow')), ms); })]); }
    catch { failed.push(name); return null; } finally { clearTimeout(timer); }
  };
  const snap = await read('stock data', 20_000, async () => { const s = await getSnapshot(m); if (!s?.rows?.length) throw new Error('empty'); return s; });
  const rows: any[] = snap?.rows || [], row = rows.find((r) => String(r.t).toUpperCase() === t) || null;
  const rs: number | null = row ? num(row.rsR) ?? rsRanks(rows).get(t) ?? null : null;
  const b = row ? buyScore(row, rs, now) : null;

  const [ai, mb, rot, lists, board, graded, tgx, proofIn, tgProof] = await Promise.all([
    read('AI screens', 12_000, async () => (await import('./ai-screeners/server')).screensFor(m, t)),
    read('Multibagger grades', 8_000, async () => {
      const { mbGradesKey, buildMbGrades } = await import('./list-record-server');
      const g = await kvGet<import('./list-record-server').MbGrades>(mbGradesKey(m));
      if (!g || now.getTime() - Date.parse(g.at) > MB_MAX_AGE) void buildMbGrades(m).catch(() => undefined);   // in the background; the page says it is being worked out
      const x = g?.by[t];
      return { at: g?.at ?? null, grade: x?.[0] ?? null, score: x?.[1] ?? null };
    }),
    read('Rotation & Leadership', 12_000, async () => {
      const p = (await (await import('./rotation-engine/server')).getRotation(m)).value; if (!p) throw new Error('not built');
      const s = p.stocks.find((x) => x.t.toUpperCase() === t);
      return s ? { s: num(s.s), cap: s.cap ?? null, theme: p.groups.find((g) => g.id === s.th)?.name ?? null, circuit: (s.fl || []).includes('circuit') } : null;
    }),
    read('list record', 6_000, async () => {
      const [{ LR_LISTS, lrKey }, ] = [await import('./list-record')];
      const s = await kvGet<import('./list-record').LrStore>(lrKey(m));
      return Object.entries(s?.lists || {}).flatMap(([id, l]) => { const def = id.startsWith('act:') ? undefined : LR_LISTS[id] /* the action list holds his own shares: never on a company page */, hit = l.filter((r) => r.t.toUpperCase() === t).pop(); return def && hit ? [{ name: def.name, warn: !!def.warn, since: hit.d }] : []; });
    }),
    read('Raise board', 8_000, async () => {
      const [{ readBoard }, { changeText, KIND_WORD }] = await Promise.all([import('./guidance-board/server'), import('./guidance-board/view')]);
      return ((await readBoard(m))?.rows || []).filter((r) => r.t.toUpperCase() === t).sort((a, c) => c.d.localeCompare(a.d)).slice(0, 5)
        .map((r): EvBoardRow => ({ d: r.d, kind: r.k, word: KIND_WORD[r.k], change: changeText(r), score: num(r.sc?.now), react: num(r.px?.react), text: r.text?.[0] ?? null, url: r.src.u, src: r.src.n }));
    }),
    m === 'IN' ? read('result grades', 12_000, async () => { const x = await (await import('./graded-session-index')).lookupGraded([t]); if (x.unread.length) failed.push(`result grades of ${x.unread.length} days`); return x.entries[0] ?? null; }) : Promise.resolve(null),
    read('Transformational Gainers', 12_000, async () => {
      const [{ loadReviewed }, { chanceOf }] = await Promise.all([import('./transformational/reviewed'), import('./transformational/core')]);
      const mine = (await loadReviewed(60, m)).filter((x) => x.ticker.toUpperCase() === t); if (!mine.length) return null;
      const best = [...mine].sort((a, c) => Number(!!a.needsCheck) - Number(!!c.needsCheck) || chanceOf(c).score - chanceOf(a).score)[0], c = chanceOf(best);
      // the two pattern scores belong to companies with an event on that board; elsewhere they would be read from too little
      const pat = await (await import('./transformational/next-pgel-server')).patternReadsForItems(mine).catch(() => { failed.push('Next PGEL and Next Cupid'); return null; });
      const g = pat?.pgel[`${m}:${best.ticker}`], q = pat?.cupid[`${m}:${best.ticker}`];
      return { tg: { d: best.eventDate || best.sessionDate, head: best.headline, kind: best.kind as string, score: c.score, label: c.label as string, check: best.needsCheck ?? null, url: best.sourceUrl, plus: best.mb.plus.slice(0, 4), minus: best.mb.minus.slice(0, 4) },
        pat: { pgel: g ? { score: g.score, verdict: String(g.verdict), na: g.na ?? null } : null, cupid: q ? { score: q.score, verdict: String(q.verdict) } : null } };
    }),
    read('test of result grades', 6_000, async () => (await import('./eo-track-record-server')).readTrackRecord(m)),
    read('test of business changes', 6_000, async () => { const { TRACK_KV } = await import('./transformational/track'); return (await kvGet<import('./transformational/track').BoardTrack>(TRACK_KV))?.markets.find((x) => x.market === m) ?? null; }),
  ]);
  const { SCREENS } = await import('./ai-screeners/core');
  const bands = tgProof?.bands || [], hi = bands.find((x) => x.band === 'HIGH'), lo = bands.find((x) => x.band === 'LOW');
  return {
    ok: true, market: m, ticker: t, at: now.toISOString(), dataAt: snap?.builtAt ?? null,
    co: row ? companyOf(row) : null, rs, forensic: readForensic(row, m),
    buy: b ? { score: b.score, grade: b.grade, verdict: b.verdict, plus: b.plus.slice(0, 4), minus: b.minus.slice(0, 4), cap: b.cap ?? null, entry: b.entryCheck.reason } : null,
    ai: ai ? { out: ai.outOf ?? null, rows: ai.row ? SCREENS.flatMap((s) => { const x = ai.row!.res[s.id]; return x ? [{ id: s.id as string, name: s.name, score: x.score, pass: x.pass, verdict: x.verdict as string, headline: x.headline }] : []; }) : [] } : null,
    mb, rot, lists: lists || [], board: board || [], grade: graded ? { tier: graded.tier, q: graded.q, fd: graded.fd, fig: graded.fig !== false } : null,
    tg: tgx?.tg ?? null, pat: tgx?.pat ?? null,
    proof: { results: proofIn ? { n: proofIn.events, from: proofIn.from, to: proofIn.to, by: Object.fromEntries(Object.entries(proofIn.byTier).map(([k, c]) => [k, num(c[20]?.medEx)])) } : null,
      tg: tgProof ? { n: tgProof.n, verdict: tgProof.verdict, sorts: hi?.excess != null && lo?.excess != null && hi.n >= 30 && lo.n >= 30 ? hi.excess > lo.excess : null } : null },
    failed,
  };
}
