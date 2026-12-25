// WHY I OWN IT (pure). One reason per holding, the rules that would end it, and the check of both against results, guidance and debt.
//
// Two kinds of reason. 'own' = the owner's words. 'auto' = drafted from the company's figures on the day the holding was first seen, so
// every holding is watched even when he writes nothing; the pages always say which of the two it is.
//   • A rule breaks only on facts newer than the reason: what was already so on day one is shown, but it never raises an alarm (`fresh`).
//   • "Seen, I keep it" silences a broken rule for this quarter / filing only. The next result raises it again (`ack`).
//   • A figure we do not hold is "not readable", never "fine".
// The starting limits below are plain round numbers. They were NOT tested on later prices, and the page says so.
import { evDay, gradeWord, indiaQuarterEnd } from './evidence-page';
import type { ThesisEntry, ThesisTrigger, TriggerKind } from './thesis-store';

export type Mk = 'IN' | 'US';
/** The figures a reason is checked against. Also stored with the reason as its starting point. */
export interface ThesisFacts {
  /** day the figures were read */ at: string; /** newest quarter in the figures */ q: string | null;
  /** sales and profit per share against the same quarter a year earlier, % */ rev: number | null; eps: number | null;
  /** operating margin, last 4 quarters and last full year, % */ opm: number | null; opmFY: number | null;
  /** debt as % of all assets */ debt: number | null; lender: boolean; roce: number | null;
  /** forensic score 0–100 and its year-end */ fsc: number | null; fscAt: string | null; px: number | null;
  res: { d: string; q: string | null; g: string | null } | null;
  /** newest raise or cut of guidance */ guide: { d: string; k: 'RAISE' | 'CUT'; text: string; url: string | null } | null;
  /** newest checked business change */ event: { d: string; head: string; url: string | null } | null;
}
export interface HoldingFacts { m: Mk; t: string; n: string; /** value of the holding in euro */ eur: number | null; f: ThesisFacts | null }

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const sg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(0)}%`;
const p0 = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(0)}%`;
const daysTo = (d: string, now: string) => Math.round((Date.parse(now.slice(0, 10)) - Date.parse(d.slice(0, 10))) / 86_400_000);
export const DANGER_LINE = 40, GUIDE_DAYS = 180, EVENT_DAYS = 120;

export const thesisKey = (m: Mk, t: string) => (m === 'US' ? `US:${t.toUpperCase()}` : t.toUpperCase());

// ── rules ────────────────────────────────────────────────────────────────────
export const RULE_NAME: Record<TriggerKind, string> = { sales: 'Sales growth', growth: 'Profit growth', margin: 'Operating margin', debt: 'Debt', danger: 'Bankruptcy risk', guidance: 'Guidance', result: 'Result grade', cash: 'Cash from profit', price: 'Price', custom: 'My own check' };
/** kinds the owner can add on the page; `unit` null = no number to set */
export const RULE_CHOICES: ReadonlyArray<{ kind: TriggerKind; add: string; unit: string | null; start: number | null }> = [
  { kind: 'sales', add: 'Sales growth falls below', unit: '%', start: 10 }, { kind: 'growth', add: 'Profit growth falls below', unit: '%', start: 0 },
  { kind: 'margin', add: 'Operating margin falls below', unit: '%', start: 10 }, { kind: 'debt', add: 'Debt rises above', unit: '% of assets', start: 30 },
  { kind: 'guidance', add: 'The company cuts its guidance', unit: null, start: null }, { kind: 'result', add: 'A result is graded Avoid', unit: null, start: null },
  { kind: 'danger', add: `Forensic score falls to ${DANGER_LINE} or less`, unit: null, start: null }, { kind: 'price', add: 'Price falls below', unit: '', start: null }, { kind: 'custom', add: 'Something I check myself', unit: null, start: null },
];
/** the rule in words */
export function ruleText(r: Pick<ThesisTrigger, 'kind' | 'threshold' | 'note' | 'label'>, m: Mk = 'IN'): string {
  const v = r.threshold;
  switch (r.kind) {
    case 'sales': return `Sales growth falls below ${p0(v ?? 0)}`;
    case 'growth': return (v ?? 0) === 0 ? 'Profit is lower than a year earlier' : `Profit growth falls below ${p0(v!)}`;
    case 'margin': return v == null ? 'Operating margin falls' : `Operating margin falls below ${p0(v)}`;
    case 'debt': return `Debt rises above ${p0(v ?? 30)} of all assets`;
    case 'danger': return `Forensic score falls to ${v ?? DANGER_LINE} or less`;
    case 'guidance': return 'The company cuts its guidance';
    case 'result': return 'A result is graded Avoid';
    case 'price': return v == null ? 'Price limit not set' : `Price falls below ${m === 'IN' ? '₹' : '$'}${v.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US')}`;
    case 'cash': return `Cash from operations falls below ${v ?? 0.6} of profit`;
    default: return r.note?.trim() || r.label || 'My own check';
  }
}

type Read = { st: 'ok' | 'trip' | 'unknown' | 'manual'; text: string; /** the fact it was read from: a new one reopens a rule that was marked as seen */ key: string };
const no = (text: string): Read => ({ st: 'unknown', text, key: '' });
export function readRule(r: Pick<ThesisTrigger, 'kind' | 'threshold' | 'note' | 'label'>, f: ThesisFacts | null, since: string | null, m: Mk = 'IN'): Read {
  if (r.kind === 'custom') return { st: 'manual', text: 'Only you can check this.', key: '' };
  if (!f) return no('We hold no figures for this company.');
  const v = r.threshold, q = f.q || '', at = q ? ` in ${q}` : '';
  const low = (x: number | null, lim: number, say: string, none: string): Read => (fin(x) ? { st: x < lim ? 'trip' : 'ok', text: say, key: q } : no(none));
  switch (r.kind) {
    case 'sales': return low(f.rev, v ?? 0, `Sales ${fin(f.rev) ? sg(f.rev) : ''} on the year before${at}`, 'No sales growth figure.');
    case 'growth': return low(f.eps, v ?? 0, `Profit per share ${fin(f.eps) ? sg(f.eps) : ''} on the year before${at}`, 'No profit growth figure (often because there was a loss).');
    case 'margin': return low(f.opm, v ?? f.opmFY ?? 0, `Operating margin ${fin(f.opm) ? p0(f.opm) : ''} over the last 4 quarters`, 'No margin figure.');
    case 'debt': return f.lender ? no('A lender: debt is its business, so this rule does not fit.') : fin(f.debt) ? { st: f.debt > (v ?? 30) ? 'trip' : 'ok', text: `Debt is ${p0(f.debt)} of all assets${at}`, key: q } : no('No debt figure.');
    case 'danger': return fin(f.fsc) ? { st: f.fsc <= (v ?? DANGER_LINE) ? 'trip' : 'ok', text: `Forensic score ${f.fsc} of 100${f.fscAt ? `, accounts to ${f.fscAt}` : ''}`, key: f.fscAt || 'score' } : no('No forensic score for this company.');
    case 'guidance': {
      const g = f.guide;
      // a cut the owner already knew when he wrote the reason is not news
      if (!g) return { st: 'ok', text: 'No cut found in the statements we read.', key: '' };
      if (g.k === 'CUT' && (since == null || g.d > since)) return { st: 'trip', text: `Guidance cut on ${evDay(g.d)}: ${g.text}`, key: g.d };
      return { st: 'ok', text: `Guidance ${g.k === 'RAISE' ? 'raised' : 'cut'} on ${evDay(g.d)}${g.k === 'CUT' ? ', before this reason was saved' : ''}: ${g.text}`, key: g.d };
    }
    case 'result': return f.res?.g ? { st: f.res.g.split('·')[0].trim() === 'AVOID' ? 'trip' : 'ok', text: `${f.res.q ? `${f.res.q} result` : 'Last result'} graded ${gradeWord(f.res.g)}, filed ${evDay(f.res.d)}`, key: f.res.d } : no('No graded result in the last 100 days.');
    case 'price': return v == null ? no('No limit set.') : fin(f.px) ? { st: f.px < v ? 'trip' : 'ok', text: `Price ${m === 'IN' ? '₹' : '$'}${f.px.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: 2 })}`, key: `px:${v}` } : no('No price.');
    default: return no('This old rule is no longer checked. Please replace it.');
  }
}

// ── the draft ────────────────────────────────────────────────────────────────
export interface Draft { thesis: string; triggers: ThesisTrigger[]; /** false = the figures give no reason */ clear: boolean }
const rule = (kind: TriggerKind, m: Mk, threshold?: number, main?: boolean, note?: string): ThesisTrigger => ({ id: main ? `${kind}-main` : kind, kind, ...(threshold == null ? {} : { threshold }), ...(main ? { main: true } : {}), ...(note ? { note } : {}), label: ruleText({ kind, threshold, note, label: '' }, m) });
/** Fast growers may slow down a good deal before the reason is gone; for slow ones any fall counts. */
export const salesFloor = (rev: number) => (rev >= 25 ? 15 : rev >= 12 ? Math.round(rev / 2) : 0);

export function draftOf(f: ThesisFacts, m: Mk): Draft {
  const say: string[] = []; let main: TriggerKind | null = null;
  const lead = (k: TriggerKind) => { main = main ?? k; };
  const inQ = f.q ? ` in ${f.q}` : ' in the last quarter';
  if (fin(f.rev) && f.rev >= 15) {
    lead('sales');
    say.push(fin(f.eps) && f.eps >= 15 ? `Sales grew ${p0(f.rev)} and profit per share ${p0(f.eps)}${inQ}.` : `Sales grew ${p0(f.rev)}${inQ}${fin(f.eps) ? `, but profit per share moved ${sg(f.eps)}` : ', with no usable profit growth figure'}.`);
  } else if (fin(f.eps) && f.eps >= 20 && !(fin(f.rev) && f.rev < 0)) { lead('growth'); say.push(`Profit per share grew ${p0(f.eps)}${inQ}${fin(f.rev) ? `, faster than sales (${sg(f.rev)})` : ''}.`); }
  if (f.guide?.k === 'RAISE' && daysTo(f.guide.d, f.at) <= GUIDE_DAYS) { lead('guidance'); say.push(`The company raised its guidance on ${evDay(f.guide.d)} (${f.guide.text}).`); }
  if (fin(f.opm) && fin(f.opmFY) && f.opm >= 5 && f.opm - f.opmFY >= 2) { lead('margin'); say.push(`Its operating margin rose to ${p0(f.opm)} from ${p0(f.opmFY)} last year.`); }
  if (fin(f.roce) && f.roce >= 18 && fin(f.opm) && f.opm >= 10 && !f.lender) { lead('margin'); say.push(`It earns ${p0(f.roce)} a year on the money in the business${fin(f.debt) && f.debt <= 10 ? ' with little debt' : ''}.`); }
  let own: ThesisTrigger | null = null;
  if (f.event && daysTo(f.event.d, f.at) <= EVENT_DAYS) { say.push(`Business change on ${evDay(f.event.d)}: ${f.event.head.replace(/\.$/, '')}.`); if (!main) own = rule('custom', m, undefined, true, `Is this still going ahead: ${f.event.head.replace(/\.$/, '')}?`); }
  const clear = main != null || own != null;
  if (!clear) {
    const have = [fin(f.rev) ? `sales ${sg(f.rev)}` : '', fin(f.eps) ? `profit per share ${sg(f.eps)}` : ''].filter(Boolean).join(', ');
    say.push(!have ? 'We hold no growth figures for this company, so no reason can be read from them.' : `The figures show no clear reason to own it${have ? ` (${have}${inQ})` : ''}, and we found no raised guidance or business change.`);
  }
  // a reason built on margins, guidance or an event must not hide falling sales or profit
  if (clear && main !== 'sales' && main !== 'growth') { const down = [fin(f.rev) && f.rev < 0 ? `sales ${sg(f.rev)}` : '', fin(f.eps) && f.eps < 0 ? `profit per share ${sg(f.eps)}` : ''].filter(Boolean); if (down.length) say.push(`Against it${inQ}: ${down.join(', ')}.`); }
  const is = (k: TriggerKind) => main === k;
  const rs: ThesisTrigger[] = own ? [own] : [];
  if (fin(f.rev)) rs.push(rule('sales', m, salesFloor(f.rev), is('sales')));
  if (fin(f.eps)) rs.push(rule('growth', m, 0, is('growth')));
  if (fin(f.opm) && f.opm >= 5) rs.push(rule('margin', m, Math.floor(f.opm * 0.75), is('margin')));
  rs.push(rule('guidance', m, undefined, is('guidance')), rule('result', m));
  if (fin(f.debt) && !f.lender) rs.push(rule('debt', m, Math.max(25, Math.ceil(f.debt + 10))));
  if (fin(f.fsc)) rs.push(rule('danger', m));
  return { thesis: say.join(' '), triggers: rs.sort((a, b) => Number(!!b.main) - Number(!!a.main)), clear };
}
export function entryOf(h: Pick<HoldingFacts, 'm' | 't' | 'n'>, f: ThesisFacts, now = f.at): ThesisEntry {
  const d = draftOf(f, h.m);
  return { ticker: h.t, market: h.m, company: h.n, src: 'auto', thesis: d.thesis, triggers: d.triggers, base: f, createdAt: now, updatedAt: now, ...(d.clear ? {} : { unclear: true }) };
}

// ── the check ────────────────────────────────────────────────────────────────
export type ThesisState = 'broken' | 'warn' | 'unclear' | 'blind' | 'known' | 'ok';
export const STATE_WORD: Record<ThesisState, string> = { broken: 'Reason broken', warn: 'One rule broken', unclear: 'No clear reason', blind: 'Cannot be checked', known: 'Weak point', ok: 'Reason holds' };
export const STATE_ORDER: ThesisState[] = ['broken', 'warn', 'known', 'unclear', 'blind', 'ok'];
export interface RuleRead { id: string; kind: TriggerKind; main: boolean; rule: string; st: Read['st']; text: string; key: string; /** newer than the reason itself */ fresh: boolean; /** marked "seen, I keep it" for this fact */ seen: boolean }
export interface ThesisRead { state: ThesisState; own: boolean; rules: RuleRead[]; /** broken now and not yet seen */ live: RuleRead[]; unread: number; line: string }

export function assess(e: ThesisEntry, f: ThesisFacts | null, m: Mk): ThesisRead {
  const base = e.base ?? null, own = e.src !== 'auto';
  // a cut counts from the day the reason was saved; an own reason without a starting point counts from its own date
  const since = (base?.at ?? e.createdAt ?? '').slice(0, 10) || null;
  const rules = e.triggers.map((r): RuleRead => {
    const x = readRule(r, f, since, m);
    const before = base && x.st === 'trip' && r.kind !== 'guidance' ? readRule(r, base, null, m) : null;
    // the same quarter or filing that was on the table on day one is not news, nor is a weakness that was already there
    const fresh = x.st === 'trip' && !(before && before.st === 'trip');
    return { id: r.id, kind: r.kind, main: !!r.main, rule: ruleText(r, m), st: x.st, text: x.text, key: x.key, fresh, seen: x.st === 'trip' && !!e.ack && e.ack[r.id] === x.key };
  });
  const trips = rules.filter((r) => r.st === 'trip'), live = trips.filter((r) => r.fresh && !r.seen);
  const auto = rules.filter((r) => r.st !== 'manual'), unread = auto.filter((r) => r.st === 'unknown').length;
  const state: ThesisState = live.some((r) => r.main || r.kind === 'danger') || live.length >= 2 ? 'broken' : live.length ? 'warn'
    : e.unclear && !own ? 'unclear' : !f || (auto.length > 0 && unread === auto.length) ? 'blind' : trips.length ? 'known' : 'ok';
  const top = live[0] ?? trips[0];
  const line = live.length ? live.map((r) => r.text).join('. ') : state === 'blind' ? 'We hold no figures for this company, so nothing can be checked.'
    : state === 'known' ? `${top.text}. ${top.seen ? 'You have seen it.' : 'It was already so when the reason was saved.'}` : state === 'unclear' ? 'Write why you own it, or ask yourself if you still should.' : `${auto.length - unread} of ${auto.length} rules checked, none broken.`;
  return { state, own, rules, live, unread, line };
}
/** "Seen, I keep it": every broken rule is marked with the fact it was read from. */
export const ackAll = (r: ThesisRead): Record<string, string> => Object.fromEntries(r.rules.filter((x) => x.st === 'trip' && x.key).map((x) => [x.id, x.key]));

/** A newer India quarter exists as a graded result while the figures still end with the one before. */
export function behind(f: ThesisFacts | null): string | null {
  const a = indiaQuarterEnd(f?.res?.q), b = indiaQuarterEnd(f?.q);
  return a && b && a > b ? `The figures still end with ${f!.q}; ${f!.res!.q} was filed on ${evDay(f!.res!.d)}.` : null;
}

/** One line per holding for other pages (Home, notices, the daily action list). */
export interface ThesisAlert { m: Mk; t: string; n: string; eur: number | null; state: 'broken' | 'warn'; own: boolean; reason: string; lines: string[]; /** changes with every new fact: send once per id */ id: string }
export function alertsOf(rows: ReadonlyArray<{ h: HoldingFacts; e: ThesisEntry | null }>): ThesisAlert[] {
  return rows.flatMap(({ h, e }): ThesisAlert[] => {
    const r = e ? assess(e, h.f, h.m) : null;
    return r && (r.state === 'broken' || r.state === 'warn') ? [{ m: h.m, t: h.t, n: h.n, eur: h.eur, state: r.state, own: r.own, reason: e!.thesis, lines: r.live.map((x) => x.text), id: `${h.m}:${h.t}:${r.live.map((x) => `${x.id}@${x.key}`).sort().join(',')}` }] : [];
  }).sort((a, b) => Number(b.state === 'broken') - Number(a.state === 'broken') || (b.eur ?? 0) - (a.eur ?? 0));
}
