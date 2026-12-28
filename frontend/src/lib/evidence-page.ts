// zzz1446 — one page per company: every score and the evidence behind it. Pure and tested; the server part is evidence-page-server.
// Three rules. (1) No new combined score: each score keeps its own meaning and says whether it helped in our own tests. (2) The short
// answer has one line per KIND of evidence, because several scores read the same result or the same price: ten scores are not ten
// reasons. (3) A figure we do not have, or a source that did not answer, is said and never guessed.
import { rewardedWhy } from './rewarded';
import type { ForensicRead } from './forensic-risk';

export type Mkt = 'IN' | 'US';
export type Tone = 'good' | 'warn' | 'bad' | 'none';
export type Proof = 'yes' | 'no' | 'early' | 'fact';
export const PROOF_WORD: Record<Proof, string> = { yes: 'Helped in our test', no: 'Did not help in our test', early: 'Not tested long enough', fact: 'A measurement, not a forecast' };

export interface EvCompany {
  n: string; ind: string | null; mc: number | null; px: number | null; chg: number | null; asOf: string | null;
  /** newest quarter in the stock data */ q: string | null; earnD: string | null;
  revQ: number | null; epsQ: number | null; revT: number | null; epsT: number | null; opm: number | null; roce: number | null; de: number | null; pe: number | null; ps: number | null;
  p3m: number | null; p1y: number | null; st: number | null; wk: number | null; health: number | null;
  v50: number | null; v200: number | null; vHi: number | null; adr: number | null; adv: number | null; acc: string | null; accS: number | null;
}
export interface EvBoardRow { d: string; kind: string; word: string; change: string; score: number | null; react: number | null; text: string | null; url: string | null; src: string }
export interface EvFacts {
  ok: true; market: Mkt; ticker: string; at: string; dataAt: string | null;
  co: EvCompany | null; rs: number | null; forensic: ForensicRead;
  buy: { score: number; grade: string; verdict: string; plus: string[]; minus: string[]; cap: string | null; entry: string } | null;
  ai: { out: string | null; rows: { id: string; name: string; score: number; pass: boolean; verdict: string; headline: string }[] } | null;
  /** at = null: the grades are being worked out; grade = null: the company is not on the list */
  mb: { at: string | null; grade: string | null; score: number | null } | null;
  rot: { s: number | null; cap: string | null; theme: string | null; circuit: boolean } | null;
  lists: { name: string; warn: boolean; since: string }[];
  board: EvBoardRow[];
  grade: { tier: string; q: string | null; fd: string; fig: boolean } | null;
  tg: { d: string; head: string; kind: string; score: number; label: string; check: string | null; url: string | null; plus: string[]; minus: string[] } | null;
  pat: { pgel: { score: number; verdict: string; na: string | null } | null; cupid: { score: number; verdict: string } | null } | null;
  proof: { results: { n: number; from: string | null; to: string | null; by: Record<string, number | null> } | null; tg: { n: number; verdict: string; sorts: boolean | null } | null };
  /** sources that did not answer */ failed: string[];
}
export interface EvEvent { id: string; date: string; kind: string; title: string; detail?: string | null; url?: string | null; source: string; tone?: string | null; grade?: string | null; importance: number }
export interface EvGuideLine { metric: string; period: string; text: string; move: string | null; date: string; check: string | null; before?: string | null }
export interface EvExit { status: string; ref: string; vsLinePct: number | null; line: number | null }
/** Read by the browser from the other tabs' own answers: undefined = still being read, null = could not be read. */
export interface EvLive { events?: EvEvent[] | null; guide?: { lines: EvGuideLine[]; gap: number | null; now: number | null } | null; exit?: EvExit | null; lab?: { score: number; grade: string; note: string } | null }

export type KindState = 'for' | 'against' | 'mixed' | 'unknown' | 'reading';
export const KIND_STATE: Record<KindState, { word: string; icon: string; tone: Tone }> = {
  for: { word: 'Speaks for it', icon: '▲', tone: 'good' }, against: { word: 'Speaks against it', icon: '▼', tone: 'bad' }, mixed: { word: 'Mixed', icon: '◆', tone: 'warn' },
  unknown: { word: 'Not known', icon: '–', tone: 'none' }, reading: { word: 'Being read', icon: '…', tone: 'none' },
};
export interface KindRow { id: 'results' | 'guidance' | 'event' | 'price' | 'health' | 'value'; name: string; state: KindState; text: string; to: string }

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const sg = (v: number, d = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`;
export const evDay = (s: string | null | undefined) => (s && /^\d{4}-\d\d-\d\d/.test(s) ? new Date(`${s.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : s || '');
const daysAgo = (d: string, now: string) => Math.round((Date.parse(now.slice(0, 10)) - Date.parse(d.slice(0, 10))) / 86_400_000);

/** "Q2 FY27" (India, year ends in March) → "2026-09"; "Jun 2026" → "2026-06"; anything else null. */
export function indiaQuarterEnd(q: string | null | undefined): string | null {
  const s = String(q || ''), a = /Q([1-4])\s*FY\s*(?:20)?(\d\d)/i.exec(s);
  if (a) { const y = 2000 + Number(a[2]); return a[1] === '4' ? `${y}-03` : `${y - 1}-${['06', '09', '12'][Number(a[1]) - 1]}`; }
  const b = /^([A-Z][a-z]{2})[\s-]+(?:20)?(\d\d)$/.exec(s), i = b ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(b[1]) : -1;
  return b && i >= 0 ? `20${b[2]}-${String(i + 1).padStart(2, '0')}` : null;
}
/** The graded quarter is newer than the figures we hold: said on the page, so nobody reads an old growth rate as the new one. */
export function newerResult(f: EvFacts, live: EvLive = {}): string | null {
  const g = f.market === 'IN' ? gradeOf(f, live) : null, a = indiaQuarterEnd(g?.q), b = indiaQuarterEnd(f.co?.q);
  return g && a && b && a > b ? `The figures below end with ${f.co!.q}. ${g.q} was filed on ${evDay(g.fd)} and is not in our stock data yet.` : null;
}

const TIERS = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'];
export const gradeWord = (g: string) => { const t = g.split('·')[0].trim(); return TIERS.includes(t) ? g.replace(t, t[0] + t.slice(1).toLowerCase()) : g; };
/** Newest result grade: from the graded sessions (India) or from a graded result in the event feed (USA). */
export function gradeOf(f: EvFacts, live: EvLive): { tier: string; q: string | null; fd: string } | null {
  const ev = (live.events || []).filter((e) => e.kind === 'RESULTS' && e.grade && TIERS.includes(e.grade.split('·')[0].trim())).sort((a, b) => b.date.localeCompare(a.date))[0];
  const g = f.grade && f.grade.fig ? f.grade : null;
  if (ev && (!g || ev.date > g.fd)) { const [t, q] = ev.grade!.split('·').map((x) => x.trim()); if (!g || q !== g.q) return { tier: t, q: q || null, fd: ev.date }; }
  return g;
}

/** A "raised" or "lowered" of the company library that the Raise board marks "To check" on the same filing is not stated as a fact. */
export function settledLine<T extends { move: string | null; date: string | null; before?: string | null }>(f: Pick<EvFacts, 'board'>, l: T): T {
  if (!l.move || !l.date || !f.board.some((b) => b.kind === 'UNSURE' && Math.abs(Date.parse(b.d) - Date.parse(l.date!)) <= 3 * 86_400_000)) return l;
  return { ...l, move: null, before: null };
}

export function kindsOf(f: EvFacts, live: EvLive, now = f.at): KindRow[] {
  const c = f.co, out: KindRow[] = [];
  const add = (id: KindRow['id'], name: string, state: KindState, text: string, to: string) => out.push({ id, name, state, text, to });

  const g = gradeOf(f, live), nums = c ? [fin(c.revQ) ? `sales ${sg(c.revQ)}` : '', fin(c.epsQ) ? `profit per share ${sg(c.epsQ)}` : ''].filter(Boolean).join(', ') : '';
  const newer = newerResult(f, live), numText = nums ? `${c!.q || 'Last quarter'}: ${nums} on the year before.` : '';
  const gText = g ? `Our grade for ${g.q || 'the last result'} is ${gradeWord(g.tier)}.` : '';
  if (!g && !numText) add('results', 'Results', live.events === undefined ? 'reading' : 'unknown', live.events === undefined ? 'Reading the results.' : 'We hold no quarterly result for this company.', 'results');
  else {
    // the grade reads the newest result as a whole; the plain figures decide only when there is no grade
    const s: KindState = g ? (g.tier === 'BLOCKBUSTER' || g.tier === 'STRONG' ? 'for' : g.tier === 'AVOID' ? 'against' : 'mixed')
      : fin(c!.revQ) && c!.revQ >= 15 && fin(c!.epsQ) && c!.epsQ >= 15 ? 'for' : fin(c!.revQ) && c!.revQ < 0 && (!fin(c!.epsQ) || c!.epsQ < 0) ? 'against' : 'mixed';
    add('results', 'Results', s, [gText, numText, newer ? 'The newer quarter is not in these figures yet.' : ''].filter(Boolean).join(' '), 'results');
  }

  // guidance: the newest thing the company said about its own future, whichever tab found it
  const b = f.board.find((r) => daysAgo(r.d, now) <= 180), ok = (live.guide?.lines || []).filter((l) => !l.check).map((l) => settledLine(f, l)).sort((x, y) => y.date.localeCompare(x.date));
  const moved = ok.find((l) => l.move === 'RAISED' || l.move === 'LOWERED'), first = moved ?? ok[0], gap = live.guide?.gap;
  const evG = (live.events || []).filter((e) => e.kind === 'GUIDANCE' && daysAgo(e.date, now) <= 180 && (e.tone === 'pos' || e.tone === 'neg')).sort((x, y) => y.date.localeCompare(x.date))[0];
  const said = first ? `It guides ${METRIC_WORD[first.metric] || first.metric.toLowerCase()} ${first.text} for ${first.period}${fin(gap) && first.metric === 'REVENUE' && live.guide?.now != null ? `; its sales grew ${sg(live.guide.now)} over the last 12 months` : ''}.` : '';
  if (b && (b.kind === 'RAISE' || b.kind === 'CUT' || b.kind === 'MIXED')) add('guidance', 'Guidance', b.kind === 'RAISE' ? 'for' : b.kind === 'CUT' ? 'against' : 'mixed', `${b.word} on ${evDay(b.d)}: ${b.change}. ${said}`.trim(), 'guidance');
  // the Raise board could not confirm the change from the company's own words: it neither helps nor hurts
  else if (b?.kind === 'UNSURE' && (!moved || moved.date <= b.d)) add('guidance', 'Guidance', 'mixed', `A possible change on ${evDay(b.d)} (${b.change}) is not certain, so read the source. ${said}`.trim(), 'guidance');
  else if (moved) add('guidance', 'Guidance', moved.move === 'RAISED' ? 'for' : 'against', `${moved.move === 'RAISED' ? 'Raised' : 'Lowered'} on ${evDay(moved.date)}. ${said}`, 'guidance');
  else if (evG) add('guidance', 'Guidance', evG.tone === 'pos' ? 'for' : 'against', `${evG.title.replace(/ — .*$/, '')} on ${evDay(evG.date)}. ${said}`.trim(), 'guidance');
  else if (first) add('guidance', 'Guidance', fin(gap) && gap >= 10 ? 'for' : fin(gap) && gap <= -10 ? 'against' : 'mixed', said, 'guidance');
  else if (live.guide === undefined || live.events === undefined) add('guidance', 'Guidance', 'reading', 'Reading what the company said.', 'guidance');
  else add('guidance', 'Guidance', 'unknown', live.guide === null ? 'The guidance could not be read just now.' : b ? `${b.word} on ${evDay(b.d)}: ${b.change}. No growth figure for the whole company.` : 'We hold no growth guidance from this company. Many companies give none.', 'guidance');

  const biz = (live.events || []).filter((e) => daysAgo(e.date, now) <= 180 && e.importance >= 2 && e.kind !== 'RESULTS' && e.kind !== 'GUIDANCE' && e.kind !== 'REPORT').sort((x, y) => y.date.localeCompare(x.date));
  const pos = biz.filter((e) => e.tone === 'pos'), neg = biz.filter((e) => e.tone === 'neg'), tg = f.tg && !f.tg.check ? f.tg : null, top = pos[0], bad = neg[0];
  if (live.events === undefined && !tg) add('event', 'Business events', 'reading', 'Reading the filings.', 'events');
  else if (live.events === null && !tg) add('event', 'Business events', 'unknown', 'The filings could not be read just now.', 'events');
  else {
    const txt = [tg ? `${tg.head} (${evDay(tg.d)}).` : top ? `${top.title}, ${evDay(top.date)}.` : '', bad ? `Against it: ${bad.title}, ${evDay(bad.date)}.` : ''].filter(Boolean).join(' ');
    const good = !!tg || !!top;
    add('event', 'Business events', good && bad ? 'mixed' : good ? 'for' : bad ? 'against' : biz.length ? 'mixed' : 'unknown', txt || (biz.length ? `${biz[0].title}, ${evDay(biz[0].date)}. The filing does not show if it is good or bad.` : 'No order, plant, deal or approval of weight in the last 180 days.'), 'events');
  }

  if (!c || !fin(c.st)) add('price', 'Price and volume', 'unknown', 'Too little price history for a weekly stage.', 'chart');
  else {
    const over = fin(c.v200) ? c.v200 >= 0 : null, s: KindState = c.st === 2 && c.health !== 0 && over !== false && fin(f.rs) && f.rs >= 70 ? 'for' : c.st === 4 || (over === false && fin(f.rs) && f.rs < 40) ? 'against' : 'mixed';
    add('price', 'Price and volume', s, `Stage ${c.st}${c.st === 2 && c.health === 0 ? ', weakening' : ''}${fin(c.v200) ? `, ${Math.abs(c.v200).toFixed(0)}% ${c.v200 >= 0 ? 'above' : 'below'} its 200-day average` : ''}${fin(f.rs) ? `. Stronger than ${f.rs}% of stocks` : ''}.`, 'chart');
  }

  const fr = f.forensic;
  if (fr.score == null) add('health', 'Financial health', 'unknown', fr.note, 'risk');
  else add('health', 'Financial health', fr.band === 'DANGER' ? 'against' : fr.band === 'STRONG' ? 'for' : 'mixed', `Forensic score ${fr.score} of 100${fr.warnings[0] ? `. Largest warning: ${fr.warnings[0].text.replace(/^./, (x) => x.toLowerCase())}` : ', no warning'}.`, 'risk');

  if (!c || (!fin(c.pe) && !fin(c.ps) && !fin(c.p1y))) add('value', 'What the price already holds', 'unknown', 'No price or valuation figures.', 'risk');
  else {
    const rw = rewardedWhy({ p3m: c.p3m, p1y: c.p1y, rs: f.rs }), hot = [...(rw.rewarded ? rw.why : []), ...(fin(c.p1y) && c.p1y > 150 ? [`up ${Math.round(c.p1y)}% in a year`] : []), ...(fin(c.pe) && c.pe > 80 ? [`${Math.round(c.pe)} times last year's profit`] : [])];
    add('value', 'What the price already holds', hot.length ? 'against' : 'mixed', hot.length ? `Much good news may be in the price: ${hot.join(', ')}.` : `${fin(c.pe) && c.pe > 0 ? `${c.pe.toFixed(c.pe < 10 ? 1 : 0)} times profit` : fin(c.ps) ? `No profit; ${c.ps.toFixed(1)} times sales` : 'No profit figure'}${fin(c.p1y) ? `, ${sg(c.p1y)} in a year` : ''}. No sign of an extreme, which does not mean cheap.`, 'risk');
  }
  return out;
}
export const METRIC_WORD: Record<string, string> = { REVENUE: 'sales', PAT: 'profit', EPS: 'profit per share', EBITDA: 'operating profit', FCF: 'free cash flow' };

/** "3 kinds of evidence ${n('for') === 1 ? 'speaks' : 'speak'} for it, 1 against, 1 mixed, 1 not known." */
export function countLine(k: readonly KindRow[]): string {
  const n = (s: KindState) => k.filter((x) => x.state === s).length;
  if (n('reading')) return 'Still reading some sources.';
  return `${n('for')} of ${k.length} kinds of evidence ${n('for') === 1 ? 'speaks' : 'speak'} for it, ${n('against')} against, ${n('mixed')} mixed${n('unknown') ? `, ${n('unknown')} not known` : ''}.`;
}

export interface EvScore { id: string; group: 'Business' | 'Chart' | 'Safety' | 'Screens'; name: string; value: string; /** 0–100 for the bar, null = no bar */ bar: number | null; tone: Tone; what: string; proof: Proof; proofText: string; href: string; detail?: string }
const band = (v: number, good: number, ok: number): Tone => (v >= good ? 'good' : v >= ok ? 'warn' : 'bad');
const RECORD = 'Its record started on 22 December 2026. The first honest answer comes in about a year.';

export function scoresOf(f: EvFacts, live: EvLive): EvScore[] {
  const out: EvScore[] = [], t = encodeURIComponent(f.ticker), m = f.market, c = f.co, g = gradeOf(f, live);
  if (g) {
    const p = f.proof.results, best = p?.by[g.tier];
    out.push({ id: 'result', group: 'Business', name: 'Result grade', value: `${gradeWord(g.tier)}${g.q ? ` · ${g.q}` : ''}`, bar: null, tone: g.tier === 'AVOID' ? 'bad' : g.tier === 'MIXED' ? 'warn' : 'good', what: 'How strong the last quarterly result was.',
      proof: p ? (fin(best) && best > 0 ? 'yes' : 'no') : 'early', proofText: p && fin(best) ? `The middle ${gradeWord(g.tier)} result moved ${best > 0 ? '+' : '−'}${Math.abs(best).toFixed(1)} points against the index in the next 20 sessions (${p.n.toLocaleString('en-US')} results).` : 'No finished test for this market yet.',
      href: m === 'IN' ? `/earnings-opportunities?d=${g.fd}` : `/us-earnings-opportunities?d=${g.fd}` });
  }
  const b = f.board[0];
  if (b && b.score != null) out.push({ id: 'raise', group: 'Business', name: 'Guidance raise score', value: `${Math.round(b.score)} of 100`, bar: b.score, tone: band(b.score, 65, 45), what: `How convincing the guidance change of ${evDay(b.d)} is.`, proof: 'no', proofText: 'In our test it had no link with the price afterwards.', href: `/guidance-upgrades?ws=board&q=${t}` });
  if (f.tg) out.push({ id: 'tg', group: 'Business', name: 'Business change score', value: `${f.tg.score} of 100`, bar: f.tg.score, tone: f.tg.check ? 'warn' : band(f.tg.score, 65, 45), what: 'How much one event can change future earnings.', proof: f.proof.tg?.sorts ? 'yes' : f.proof.tg?.sorts === false ? 'no' : 'early', proofText: f.proof.tg?.verdict || 'No finished test for this market yet.', href: '/business-change?view=companies', detail: f.tg.check ? `Held back: ${f.tg.check}` : [...f.tg.plus.slice(0, 2), ...f.tg.minus.slice(0, 2).map((x) => `but ${x}`)].join(' · ') });
  if (f.pat?.pgel && !f.pat.pgel.na) out.push({ id: 'pgel', group: 'Business', name: 'Next PGEL score', value: `${Math.round(f.pat.pgel.score)} of 100`, bar: f.pat.pgel.score, tone: band(f.pat.pgel.score, 60, 40), what: 'How much it looks like PG Electroplast before its rise.', proof: 'early', proofText: 'Built from one company. It describes a likeness and was never tested on others.', href: '/business-change?view=companies', detail: f.pat.pgel.verdict });
  if (f.pat?.cupid) out.push({ id: 'cupid', group: 'Business', name: 'Next Cupid score', value: `${Math.round(f.pat.cupid.score)} of 100`, bar: f.pat.cupid.score, tone: band(f.pat.cupid.score, 65, 45), what: 'How much it looks like Cupid before its rise.', proof: 'early', proofText: 'Built from one company. It describes a likeness and was never tested on others.', href: '/business-change?view=companies', detail: f.pat.cupid.verdict });
  if (f.mb) out.push({ id: 'mb', group: 'Business', name: 'Multibagger grade', value: f.mb.grade ? `${f.mb.grade}${f.mb.score != null ? ` · ${Math.round(f.mb.score)} of 100` : ''}` : f.mb.at ? 'Not on the list' : 'Being worked out', bar: f.mb.score, tone: !f.mb.grade ? 'none' : /^A/.test(f.mb.grade) ? 'good' : /^[BC]/.test(f.mb.grade) ? 'warn' : 'bad', what: 'Quality of the company: growth, returns, debt, cash and price.', proof: 'early', proofText: RECORD, href: `/multibagger?tab=${m === 'IN' ? 'excel' : 'usa'}`, ...(f.mb.grade ? {} : { detail: f.mb.at ? 'None of the screens that fill the Multibagger list holds this company.' : 'The first calculation takes a few minutes. Open this page again later.' }) });
  if (live.lab) out.push({ id: 'lab', group: 'Business', name: 'Company Lab score', value: `${Math.round(live.lab.score)} of 100`, bar: live.lab.score, tone: band(live.lab.score, 65, 45), what: 'Growth, price strength, margins, safety and entry in one figure.', proof: 'early', proofText: 'Its weights describe last year\'s winners. It was not tested on later prices.', href: `/company-lab?add=${m}:${t}`, detail: live.lab.note });

  if (f.buy) out.push({ id: 'buy', group: 'Chart', name: 'Buy score', value: `${f.buy.grade} · ${Math.round(f.buy.score)} of 100`, bar: f.buy.score, tone: f.buy.grade === 'A' ? 'good' : f.buy.grade === 'D' ? 'bad' : 'warn', what: 'Is the chart at a good moment to buy?', proof: m === 'IN' ? 'yes' : 'no', proofText: m === 'IN' ? 'Grade A gained 4.2 points more than the average stock in 60 sessions, grade D 1.4 less (companies not used to build it).' : 'In the USA grade A did no better than the average stock. Use it as a checklist only.', href: `/command-center?symbol=${t}&market=${m}`, detail: [f.buy.verdict, f.buy.cap, ...f.buy.minus.slice(0, 2)].filter(Boolean).join(' · ') });
  if (fin(f.rs)) out.push({ id: 'rs', group: 'Chart', name: 'Strength rank', value: `${f.rs} of 99`, bar: f.rs, tone: band(f.rs, 70, 40), what: 'Price gain against all other stocks of the same market.', proof: 'fact', proofText: 'The strongest fifth did not clearly beat the weakest fifth in our test.', href: '/rs-scanner' });
  if (f.rot?.s != null) out.push({ id: 'rot', group: 'Chart', name: 'Leadership score', value: `${Math.round(f.rot.s)} of 100`, bar: f.rot.s, tone: band(f.rot.s, 70, 50), what: `Strength, stage, volume, base and growth${f.rot.theme ? ` inside its theme (${f.rot.theme})` : ''}.`, proof: 'early', proofText: 'It keeps its own record since December 2026. No result yet.', href: `/market-leadership?market=${m === 'IN' ? 'india' : 'us'}`, ...(f.rot.cap ? { detail: f.rot.cap } : {}) });
  if (c?.acc) out.push({ id: 'acc', group: 'Chart', name: 'Volume grade', value: c.acc, bar: c.accS, tone: /^[AB]/.test(c.acc) ? 'good' : c.acc === 'C' ? 'warn' : 'bad', what: 'Do the heavy days close up or down?', proof: 'no', proofText: 'Good and bad grades did not differ clearly in our test.', href: `/charts?ticker=${t}&market=${m}` });

  const fr = f.forensic;
  out.push({ id: 'forensic', group: 'Safety', name: 'Forensic score', value: fr.score == null ? `Not scored: ${fr.why}` : `${fr.score} of 100`, bar: fr.score, tone: fr.band === 'DANGER' ? 'bad' : fr.band === 'WEAK' ? 'warn' : fr.band ? 'good' : 'none', what: 'Does it look like companies that later failed?', proof: 'yes', proofText: m === 'US' ? 'A score of 40 or less marked 78% of bankruptcies a year ahead, and 14% of the companies that survived.' : 'A small test: 40 or less marked 22 of 57 first defaults, 60 or less 38 of 57. One in three was missed.', href: `/command-center?symbol=${t}&market=${m}` });
  const sd = f.ai?.rows.find((r) => r.id === 'SD');
  if (sd) out.push(screenRow(sd, f, 'Safety', 'Hold or sell check', 'Has growth or return on capital broken?'));
  for (const r of f.ai?.rows || []) if (r.id !== 'SD') out.push(screenRow(r, f, 'Screens', r.name, SCREEN_WHAT[r.id] || ''));
  return out;
}
const SCREEN_WHAT: Record<string, string> = { TI: 'Is the business changing, with proof?', EPS: 'Can profit per share make it five times larger?', HB: 'Does it have the traits of past 100-baggers?', EM: 'Did a strong result meet a strong chart?', RC: 'Is money moving into its theme?', BB: 'Is it leaving a long quiet base on volume?' };
const VERDICT: Record<string, string> = { BUILD: 'passes', ADD: 'passes', WATCH: 'watch', EARLY: 'too early', AVOID: 'no', NA: 'not scored' };
function screenRow(r: NonNullable<EvFacts['ai']>['rows'][number], f: EvFacts, group: EvScore['group'], name: string, what: string): EvScore {
  const na = r.verdict === 'NA';
  return { id: `ai-${r.id}`, group, name, what, value: na ? 'Not scored' : r.id === 'SD' ? `${Math.round(r.score)} of 100` : `${r.pass ? 'Passes' : `Does not pass${/^(NO|AVOID|SKIP)$/.test(r.verdict) ? '' : ` (${VERDICT[r.verdict] || r.verdict.toLowerCase()})`}`} · ${Math.round(r.score)}`, bar: na ? null : r.score, tone: na ? 'none' : r.id === 'SD' ? band(r.score, 70, 45) : r.pass ? 'good' : 'none',
    proof: 'early', proofText: r.id === 'SD' ? 'Rules from a book on 100-baggers. Not tested on later prices.' : RECORD, href: `/screeners?view=ai&ai=${r.id}&market=${f.market}`, detail: r.headline };
}

/** Next results are not announced this early: last results + about 91 days, always called an estimate. */
export function nextResults(lastFiled: string | null | undefined, now: string): { date: string; days: number } | null {
  if (!lastFiled || !/^\d{4}-\d\d-\d\d/.test(lastFiled)) return null;
  const t = Date.parse(lastFiled.slice(0, 10)) + 91 * 86_400_000, days = Math.round((t - Date.parse(now.slice(0, 10))) / 86_400_000);
  return days < -10 || days > 95 ? null : { date: new Date(t).toISOString().slice(0, 10), days };
}
