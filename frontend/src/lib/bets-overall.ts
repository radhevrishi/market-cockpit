// zzz1503 — ONE AI REVIEW OF THE WHOLE LIST (owner, 30 Dec 2026: "have ai for overall and not for single companies"). Pure part: what the model gets,
// what it must file, and the check of its answer. Rules:
//  · Only shares above their 200-day EMA (owner, 30 Dec 2026). Every one of them goes in with figures, answers and its own filing sentences.
//  · Always eight (owner, 30 Dec 2026), strongest first. One that is not convincing says so with its doubt; what the AI leaves open is filled by our own answers.
//  · A good company that is not chosen is always named with the reason.
//  · The model orders and explains. It gives no probability, no score, no price and no order to buy; what the chart waits for comes from the site's rules.
//  · Nothing is shown unchecked: the company must be on the list, the quote must stand in its own papers, and a sentence with a figure that is not
//    in the data the model got is taken out.
import { above200, CORE, falls, isClose, missing, QUESTIONS, waitFor, type Bet, type BetMarket } from './bets';
import { catStand, catWhen, newestOf, noHead, oldNews, sizeWord, type Raw } from './bets-catalyst';

export const OVERALL_V = 'bets-overall-6', MAX_BEST = 8, MAX_OUT = 24, DEEP = 80, PER = 10, MIN_CORE = 3, TOOL = 'file_review';
/** older reviews that read the same way on the page: shown until a new one is made */
/** the review belongs to the list on the page: the same list, or a rebuild of the same trading day */
export const sameList = (o: Pick<Overall, 'boardAt' | 'session'> | null, d: { at: string; session: string | null }) => !!o && (o.boardAt === d.at || (!!o.session && o.session === d.session));
export const readable = (v: string | undefined) => v === OVERALL_V || v === 'bets-overall-5' || v === 'bets-overall-4' || v === 'bets-overall-3';
export const overallKey = (m: BetMarket) => `bets-overall:v1:${m}`;
export interface Doc { id: number; text: string; d: string | null; src: string; url: string | null }
export interface Pack { t: string; facts: string; docs: Doc[]; /** serious notices of the last months, in the company's words */ notice?: string[]; /** answers too weak to be a choice */ weak?: boolean }
export interface Best { t: string; n: string; /** one line for the overview */ short?: string; /** set = one of the weaker ones, with the reason */ doubt?: string; /** filled up by our own answers, not chosen by the AI */ filled?: boolean; /** what changes in the business, how large, since or by when */ change: string; why: string; risk: string; prove: string; /** what would end the case */ breaks: string; quote: { text: string; d: string | null; src: string; url: string | null } | null; /** death, resignation, lost customer: always shown, whatever the AI wrote */ notice?: string[] }
export interface Overall { v: string; market: BetMarket; /** the list it read */ boardAt: string; session: string | null; at: string; listed: number; /** companies on the page below the 200-day EMA, left out */ below: number; deep: number; overall: string; best: Best[]; out: Array<{ t: string; n: string; why: string }>; dropped: number; usd: number | null; model: string | null; /** names of the review before */ was: { session: string | null; best: string[] } | null }

const EVENT = /\b(order|contract|commission|capacity|commercial production|approval|approved|acquir|plant|facility|new product|launch|customer|margin|guidance|expect|utili[sz]ation)\w*/i;
const RISK = /\b(auditor|resign|delay|postpone|slow|decline|decrease|lower|headwind|pressure|tariff|litigation|warrant|preferential|dilut|pledge|default|loss|concentrat|shortage|impair|fell|drop|passed away|deceased|terminat|recall|warning letter)\w*|\b(?:move|switch|leav)\w*[^.]{0,60}\banother provider/i;
/** meetings, ballots and other office notices say nothing about the business */
const NOTICE = /trading window|newspaper|intimation|closure pursuant|postal ballot|investor meet|analyst\/investor|group meet|earnings call (?:on|scheduled)|conference (?:in|on|at)\b[^.]*\b20\d\d|\bAGM\b|\bEGM\b|sought clarification|\bvia Kaptify|restricted cash|forward-looking/i;
const SERIOUS = /\bpassed away|\bdeceased\b|\bsad demise\b|\bauditors?\b[^.]{0,60}\bresign|\bresign\w*[^.]{0,60}\bauditors?\b|\b(?:CEO|CFO|chief (?:executive|financial) officer|managing director|chairman)\b[^.]{0,60}\b(?:resign|step(?:s|ped)? down)|\bresign\w*[^.]{0,40}\b(?:CEO|CFO|chief (?:executive|financial) officer|managing director|chairman)\b|\b(?:move|switch|leav)\w*[^.]{0,60}\banother provider|\bwarning letter\b|\bgoing concern\b/i, SERIOUS_DAYS = 120;
/** Serious notices of its own papers in the last months (a paper without a date is a newest press release). One line per event. */
export function noticesOf(raw: readonly Raw[], today: string): string[] {
  const from = new Date(Date.parse(today) - SERIOUS_DAYS * 864e5).toISOString().slice(0, 10), kinds = new Set<string>(), out: string[] = [];
  for (const x of raw) {
    if (!x?.own || typeof x.text !== 'string' || (x.d && (x.d < from || x.d > today || !Number.isFinite(Date.parse(x.d))))) continue;
    const part = x.text.replace(/\s+/g, ' ').split(/(?<=[a-z\d]{2}[.;!?])\s+(?=[A-Z“"])/).find((p) => SERIOUS.test(p) && !/\bstep(?:s|ped)? down from (?:his|her|the|their) board\b/i.test(p)); if (!part) continue;
    const kind = (part.match(SERIOUS)![0].match(/passed away|deceased|demise|auditor|resign|step|another provider|warning letter|going concern/i)?.[0] ?? '').toLowerCase().replace(/deceased|demise/, 'passed away').replace('step', 'resign');
    if (kinds.has(kind)) continue; kinds.add(kind); out.push(`${clip(part.replace(/^[“"]/, ''), 240)}${x.d ? ` (filed ${x.d})` : ''}`);
  }
  return out.slice(0, 2);
}
const pc = (v: number | null | undefined) => (v == null ? 'not known' : `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}%`);
const n1 = (v: number | null | undefined) => (v == null ? 'not known' : String(Math.round(v * 100) / 100));
const WORD = { yes: 'yes', part: 'partly', no: 'NO', '?': 'not known' } as const;
const clip = (s: string, n: number) => { const x = s.replace(/\s+/g, ' ').trim(); if (x.length <= n) return x; const c = x.slice(0, n); return c.slice(0, Math.max(c.lastIndexOf(' '), n - 30)); };

/** the figures and answers of one company, the same for all */
export function factsOf(b: Bet, m: BetMarket, deep: boolean): string {
  const f = b.fig, c = b.ch, L: string[] = [
    `${b.t}: ${b.n}. ${b.ind ?? 'industry not known'}. Market value ${b.mc == null ? 'not known' : m === 'IN' ? `₹${Math.round(b.mc)} Cr` : `$${Math.round(b.mc)}M`}.`,
    `Answers: ${b.qs.map((q) => `${QUESTIONS.find((z) => z.id === q.id)!.short} ${WORD[q.s]}`).join(', ')}. Must-haves met: ${b.core} of ${CORE.length}.`,
    `Latest quarter against a year ago: sales ${pc(f.sales)}, profit per share ${f.low ? 'from a very small base' : pc(f.eps)}. P/E ${f.pe == null ? 'not known' : Math.round(f.pe)}. Return on capital ${pc(f.roce).replace('+', '')}. Cash from operations to profit ${n1(f.cash)}. Debt to equity ${n1(f.debt)}. Accounts score ${n1(f.fsc)} of 100.${f.once ? ' WARNING: net profit is above operating profit, a one-time gain or tax credit helps it, so the P/E looks too low.' : ''}`,
    b.mult ? `Five-year arithmetic at ${f.g5}% growth a year (${f.g5Src === 'guided' ? 'low end of guidance' : 'recent pace, not a promise'}): ${b.mult.same}x at today's P/E${falls(b.mult, f.pe) ? `, ${b.mult.stress}x if the P/E falls to 25` : ''}.` : 'Five-year arithmetic: not possible.',
    `Chart: ${waitFor(b)}${c?.toPivot != null && c.base ? ` ${c.base.name}, ${Math.abs(c.toPivot)}% ${c.toPivot < 0 ? 'below' : 'above'} the buy point.` : ''}`,
  ];
  if (b.cats.length) L.push(`Events on file: ${b.cats.slice(0, deep ? 3 : 1).map((x) => `${clip(x.t, deep ? 260 : 130)} (${[catWhen(x), sizeWord(x), x.done ? null : catStand(x).toLowerCase()].filter(Boolean).join(', ')})`).join(' | ')}`);
  const nw = newestOf(b.cats); if (nw && deep) L.push(`NEWEST SIZED EVENT: ${clip(nw.t, 260)} (${[catWhen(nw), nw.amt, sizeWord(nw)].filter(Boolean).join(', ')}).`);
  if (b.next) L.push(`Guided by the company: ${clip(b.next.t, 160)}.`);
  if (b.plant) L.push(`Project on file: ${[b.plant.product, b.plant.stage, b.plant.size, b.plant.amount, b.plant.due ? `due ${b.plant.due}` : null, b.plant.delays ? `${b.plant.delays} delays` : null].filter(Boolean).join(', ')}.`);
  if (deep && b.stageWhy) L.push(`Proof of change: ${clip(b.stageWhy, 200)}`);
  if (deep) for (const q of b.qs.slice(0, 7)) { const l = q.lines.filter((x) => !/^Nothing found/.test(x.t) && (x.s !== 'yes' || q.id === 'growth' || q.id === 'cash')).slice(0, 3).map((x) => clip(x.t, 190)); if (l.length) L.push(`${QUESTIONS.find((z) => z.id === q.id)!.short}: ${l.join(' | ')}`); }
  return L.join('\n');
}
/** the few sentences of its own papers that say most: events first, then warnings, newest first */
export function docsOf(b: Bet, raw: readonly Raw[], n: number, from: number, today = new Date().toISOString().slice(0, 10)): Doc[] {
  const seen = new Set<string>(), all = [...b.cats.map((c) => ({ text: c.t, d: c.d, src: c.src, url: c.url, own: c.own })), ...raw]
    .filter((x) => x?.own && typeof x.text === 'string' && x.text.trim().length >= 40 && !NOTICE.test(x.text) && !oldNews(x, Date.parse(today)))
    .map((x) => ({ ...x, text: clip(noHead(x.text), 300) })).filter((x) => { const k = x.text.toLowerCase().replace(/\s+/g,' ').trim(); if (seen.has(k)) return false; seen.add(k); return true; });
  const late = (a: { d: string | null }, z: { d: string | null }) => String(z.d ?? '').localeCompare(String(a.d ?? '')), warn = all.filter((x) => RISK.test(x.text)).sort(late).slice(0, Math.floor(n / 3)), w = new Set(warn);
  const good = all.filter((x) => !w.has(x)).sort((a, z) => Number(EVENT.test(z.text)) - Number(EVENT.test(a.text)) || late(a, z)).slice(0, n - warn.length);
  return [...good, ...warn].map((x, i) => ({ id: from + i, text: x.text, d: x.d ?? null, src: x.src, url: x.url && /^https?:\/\//i.test(x.url) ? x.url : null }));
}
/** Every company above its 200-day EMA without a failed answer, with its own sentences. In alphabetical order, so that a place on the page is no hint. */
export function packs(bets: readonly Bet[], raws: Record<string, { raw: Raw[] }> | null, m: BetMarket, today = new Date().toISOString().slice(0, 10)): Pack[] {
  const ok = bets.filter((b) => b.co !== 'fail' && above200(b)), cat = (b: Bet) => ({ yes: 2, part: 1, no: 0, '?': 0 })[b.qs.find((q) => q.id === 'edge')?.s ?? '?'];
  const deep = new Set([...ok].sort((a, b) => b.core - a.core || cat(b) - cat(a) || b.yes - a.yes || a.t.localeCompare(b.t)).slice(0, DEEP).map((b) => b.t));
  let id = 1;
  return [...ok].sort((a, b) => a.t.localeCompare(b.t)).map((b) => { const d = deep.has(b.t), raw=raws?.[b.t]?.raw, available=Array.isArray(raw)?raw.filter(x=>x&&(!x.d||(Number.isFinite(Date.parse(x.d))&&x.d<=today))):[], docs = docsOf(b,available,d?PER:2,id,today), notice = noticesOf(available,today), weak = b.core < MIN_CORE; id += docs.length; return { t: b.t, facts: `${factsOf(b, m, d)}${notice.length ? `\nSERIOUS NOTICE: ${notice.join(' | ')}` : ''}${weak ? '\nWEAKER ONLY: too few must-haves met.' : ''}`, docs, notice, weak }; });
}
/** good companies and near entries: each is chosen or named with a reason */
export const mustSay = (bets: readonly Bet[], p: readonly Pack[], m: BetMarket): string[] => { const on = new Set(p.map((x) => x.t)); return bets.filter((b) => on.has(b.t) && (b.core === CORE.length || isClose(b, m))).map((b) => b.t).slice(0, MAX_OUT); };
export const packText = (p: readonly Pack[]) => p.map((x) => `### ${x.facts}${x.docs.length ? `\nOwn papers:\n${x.docs.map((d) => `[${d.id}] ${d.d ?? 'undated'} ${d.src}: ${d.text}`).join('\n')}` : ''}`).join('\n\n');

export const SYSTEM = `You compare a list of small and mid-sized listed companies for an investor who looks for businesses that can multiply over about five years. You get the same figures and rule answers for every company, and numbered sentences from its own papers. All shares are above their 200-day average already.
Work in this order. First weigh the serious candidates against each other in "weighed". Then file "best": always exactly ${MAX_BEST} companies (all of them when the list is shorter), best first. Set "level" to "strong" only when the case really convinces; the others are "weaker" and "doubt" says in one sentence what is not good enough yet. Do not call a company strong to fill the list: several weaker ones are a normal answer. For a strong one "doubt" is empty.
What counts, in this order: a real change in the business that its own papers show (new capacity that is running, a new product or customer, better margins); growth that comes from the business and not from a one-time gain or a tiny base; profit that becomes cash and a good return on capital; little debt and clean accounts; a price that leaves room even if the P/E falls. A company marked WEAKER ONLY is never "strong". A SERIOUS NOTICE of a chosen company must be named first in "risk", with its date. A company with one must-have only partly met can be on the list only when the reason is strong, and then the open point must be named in "risk". A good chart never makes a weak company good.
"change" is the heart of a choice: the concrete event in the business, its size, and since when or by when, such as a plant that runs since August and adds 40% capacity. A company whose papers only repeat growth figures, or only announce plans without money, date or customer, is never "strong". An event without a date or a size is weak: say so. When a chosen company has a NEWEST SIZED EVENT, name it in "change" with its size and date, also when another event is larger. An event of an older quarter than the newest results is old: prefer a newer one or say that it is old. Call a customer or partner "named" only when its name stands in the data.
"short" says the same change in at most ten words, for an overview, such as "Pune plating plant runs since August, capacity doubled".
"why" compares: what this company has that the next best did not, not a list of its sales, return and cash figures; those stand beside it on the page. At most one figure there.
"prove" is one thing that can be checked, with the figure, the date or the quarter from the data: a plant due by a date, a guided sales figure, an order to be delivered. If the data has no date or figure, say which one the company still has to give. Never write only "show sustained sales".
"breaks" is the one business fact that would end the case, specific to this company. Use plain, simple English and short full sentences. No jargon, no abbreviations such as pp, bps or YoY.
Use only figures from the data, exactly as given; never work out new ones. Say when something is a plan. Give no probability, no score, no price target, no advice to buy or sell, and do not describe the chart.
"quote" is copied word for word from the numbered paper named in "source" of the same company and supports "why". When no paper supports it, use source 0 and an empty quote.
"out" must name every company of the list MUST BE NAMED that is not in "best", each with the one deciding reason that is specific to it, and may name others.`;
const str = { type: 'string' }, obj = (p: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(p), properties: p });
export const SCHEMA = obj({
  weighed: { type: 'array', items: obj({ ticker: str, for: str, against: str }), description: 'The 12 to 16 serious candidates, a few words for and against each' },
  best: { type: 'array', items: obj({ ticker: str, level: { type: 'string', enum: ['strong', 'weaker'] }, doubt: { ...str, description: 'Only for weaker: what is not good enough yet, at most 130 characters' }, short: { ...str, description: 'The change in at most ten words' }, change: { ...str, description: 'The event, its size and its date, at most 200 characters' }, why: { ...str, description: 'Against the others, one sentence, at most 160 characters' }, risk: { ...str, description: 'The main risk, one sentence, at most 160 characters' }, prove: { ...str, description: 'One checkable thing with figure or date, at most 130 characters' }, breaks: { ...str, description: 'At most 130 characters' }, source: { type: 'integer' }, quote: { ...str, description: '20 to 240 characters, copied exactly' } }) },
  out: { type: 'array', items: obj({ ticker: str, why: { ...str, description: 'At most 180 characters' } }) },
  overall: { ...str, description: 'Two or three sentences on the list as a whole: what the best share and where the list is weak' },
});
export const bodyOf = (p: readonly Pack[], fence: (s: string) => string, must: readonly string[] = []) => ({ model: 'claude-haiku-4-5-20251001', max_tokens: 9000, system: SYSTEM, messages: [{ role: 'user' as const, content: `${p.length} companies.${must.length ? ` MUST BE NAMED: ${must.join(', ')}.` : ''}\n${fence(packText(p))}` }], tools: [{ name: TOOL, description: 'File the comparison of the whole list', input_schema: SCHEMA }], tool_choice: { type: 'tool', name: TOOL } });

const NUM = /\d[\d,]*(?:\.\d+)?/g, val = (s: string) => Number(s.replace(/,/g, ''));
/** Keeps only sentences whose figures stand in the source (rounding allowed; whole numbers up to 10 are ordinary words). */
export function checked(text: unknown, source: string, max: number): { t: string; cut: number } {
  if (typeof text !== 'string') return { t: '', cut: 0 };
  const has = (source.match(NUM) ?? []).map(val), parts = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z₹$“"])/), keep = parts.filter((p) => (p.match(NUM) ?? []).every((x) => { const v = val(x), k = 10 ** (x.split('.')[1]?.length ?? 0); return (Number.isInteger(v) && v <= 10 && k === 1) || has.some((h) => h === v || Math.round(h * k) === Math.round(v * k)); }));
  const out: string[] = []; for (const p of keep) { if (out.join(' ').length + p.length > max && out.length) break; out.push(p); }
  return { t: clip(out.join(' '), max + 60), cut: parts.length - keep.length };
}
const flat = (s: string) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const openPoints = (b: Bet) => { const o = missing(b).filter((q) => !['Uptrend', 'Base', 'Entry'].includes(q)); return o.length ? `Not proven yet: ${o.join(', ')}.` : 'The AI did not find the case convincing yet.'; };
const rankOf = (b: Bet) => b.core * 100 + (b.cats.length ? 50 : 0) + b.yes;
/** The model's answer against the list and the papers it was given. */
export function verifyOverall(input: any, p: readonly Pack[], bets: readonly Bet[], must: readonly string[] = []): Pick<Overall, 'best' | 'out' | 'overall' | 'dropped'> {
  const pack = new Map(p.map((x) => [x.t, x])), bet = new Map(bets.map((b) => [b.t, b])), T = (v: unknown) => String(v ?? '').trim().toUpperCase(), used = new Set<string>(), best: Best[] = [], out: Overall['out'] = [];
  const textOf = (x: Pack) => `${x.facts}\n${x.docs.map((d) => `${d.d ?? ''} ${d.text}`).join('\n')}`; let dropped = 0;
  for (const r of Array.isArray(input?.best) ? input.best : []) {
    const t = T(r?.ticker), x = pack.get(t), b = bet.get(t); if (!x || !b || used.has(t) || best.length >= MAX_BEST) { dropped++; continue; }
    const src = textOf(x), said = checked(r.change, src, 340), change = said.t || !b.cats[0] ? said : { t: clip(b.cats[0].t, 260), cut: said.cut }, why = checked(r.why, src, 300), risk = checked(r.risk, src, 260), prove = checked(r.prove, src, 240), breaks = checked(r.breaks, src, 220); dropped += change.cut + breaks.cut + why.cut + risk.cut + prove.cut;
    // a choice without a reason or without a risk is not a choice
    if (!change.t || !why.t || !risk.t) { dropped++; continue; }
    const d = x.docs.find((z) => z.id === r.source), q = typeof r.quote === 'string' ? r.quote.trim() : '', ok = !!d && q.length >= 20 && q.length <= 300 && flat(d.text).includes(flat(q));
    if (q && !ok) dropped++;
    const short = checked(r.short, src, 90), weaker = x.weak || r.level === 'weaker', doubt = checked(r.doubt, src, 170);
    used.add(t); best.push({ t, n: b.n, ...(short.t ? { short: short.t.replace(/\.$/, '') } : {}), ...(weaker ? { doubt: doubt.t || openPoints(b) } : {}), change: change.t, why: why.t, risk: risk.t, prove: prove.t, breaks: breaks.t, quote: ok ? { text: q, d: d!.d, src: d!.src, url: d!.url } : null, ...(x.notice?.length ? { notice: x.notice } : {}) });
  }
  for (const r of Array.isArray(input?.out) ? input.out : []) {
    const t = T(r?.ticker), x = pack.get(t), b = bet.get(t); if (!x || !b || used.has(t) || out.length >= MAX_OUT) continue;
    const why = checked(r.why, textOf(x), 220); dropped += why.cut; if (why.t) { used.add(t); out.push({ t, n: b.n, why: why.t }); }
  }
  // always eight: what the answer left open is filled by our own answers, marked as weaker, with the reason the AI gave against it
  if (best.length) for (const x of p.filter((z) => !best.some((c) => c.t === z.t)).sort((a, z) => rankOf(bet.get(z.t)!) - rankOf(bet.get(a.t)!) || a.t.localeCompare(z.t)).slice(0, MAX_BEST - best.length)) {
    const b = bet.get(x.t)!, i = out.findIndex((o) => o.t === x.t), said = i >= 0 ? out.splice(i, 1)[0].why : ''; used.add(x.t);
    best.push({ t: x.t, n: b.n, filled: true, doubt: said || openPoints(b), change: b.cats[0] ? clip(b.cats[0].t, 220) : 'No event with a date and a size is on file.', why: `Added by our own answers to make ${MAX_BEST}: ${b.core} of ${CORE.length} must-haves are met.`, risk: openPoints(b), prove: b.next ? `Guided by the company: ${clip(b.next.t, 130)}.` : '', breaks: '', quote: null, ...(x.notice?.length ? { notice: x.notice } : {}) });
  }
  best.sort((a, z) => Number(!!a.doubt) - Number(!!z.doubt));
  // a good company the answer forgot is still named, with what our own answers say is open
  for (const t of must) { const b = bet.get(t); if (!b || used.has(t)) continue; used.add(t); const open = missing(b).filter((q) => !['Uptrend', 'Base', 'Entry'].includes(q)); out.push({ t, n: b.n, why: open.length ? `Not weighed by the AI. Not proven yet: ${open.join(', ')}.` : 'Not weighed by the AI.' }); }
  // figures about the list as a whole were not given, so a sentence with one is not kept, except a figure of a named company
  const o = checked(input?.overall, p.map(textOf).join('\n'), 480); dropped += o.cut;
  return { best, out, overall: o.t, dropped };
}
