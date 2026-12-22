// zzz1415 — "Why is this name missing?": the printed rules must say exactly what each list does, never a second opinion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, findCompany, whyStrongClose } from '../why-missing';
import { passesStrongClose, strongCloseList } from '../screener/strong-close';
import { CC_SCREENS, runCc, type CcCtx } from '../command-center/screens';
import { ccSteps, hasCcRules } from '../command-center/why-cc';
import { tgKeeps, tgKey, whyTg, type TgAux, type TgFilters } from '../transformational/why';
import { isSmallMid, isStrong, usFails } from '../transformational/board-filters';
import { chanceOf, type TgItem } from '../transformational/core';
import { explainAi } from '../ai-screeners/server';
import { runAll, SCREENS, type AsInput } from '../ai-screeners/core';
import { whyCbIndia } from '../why-cb-india';
import { FILTER_DEFAULT, cbCriteriaCheck, indiaPresetFilters } from '../conviction-filter-india';
import type { ScreenRow } from '../screener/types';

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
const D = 20808;
/** values sit on and around the thresholds, one in ten is missing */
const row = (i: number): ScreenRow => {
  const v = (xs: number[]) => (rnd() < 0.08 ? pick([null, undefined]) : pick(xs));
  return { t: `T${i}`, n: `Company ${i}`, px: v([3, 5, 19, 20, 98, 100, 105, 120]), mc: v([200, 300, 500, 5000, 10000, 10001, 30000, 40000]), sma50: v([90, 100, 104]), sma200: v([80, 90, 99]), ema200: v([80, 90, 101]),
    hi52: v([100, 105, 110, 125, 150]), chg: v([2, 3, 5, 9]), perf1M: v([10, 20, 40]), perf6M: v([30, 40, 80]), ipoD: v([D - 10, D - 365, D - 366, D + 3]), twSt: v([1, 2, 2, 2, 3, 4]), twWk: v([1, 8, 9]), twH: v([0, 1, 2]),
    rvol: v([0.3, 0.5, 0.8, 2]), ttOk: v([0, 1]), tt: v([5, 6]), rsR: v([79, 80, 95]), ppD: v([0, 2, 3]), wt3: v([2, 3, 4]), wt3P: v([95, 100, 104]), gcD: v([0, 19, 20]), ctrS: v([64, 65, 90]), ctrT: v([1, 2]), ctrTp: v([-11, -10, 0, 3, 4]),
    'adv$': v([1, 5, 10, 20, 50, 300]), avgVol10: v([1e5, 1e6]), avgVol30: v([1e5, 1e6]), sesD: v([D, D, D, D, D - 1]), sesC: v([4, 5, 20, 95, 101]), sesChg: v([3.99, 4, 8]), sesV: v([10, 400]), dcr: v([80, 80.1, 100]), ma30P: v([-1, 0, 5]), ma30S: v([-1.01, -1, 2]) } as unknown as ScreenRow;
};
const met = (s: Array<{ ok: boolean | null }>) => s.every((x) => x.ok !== false);

test('zzz1415 strong closes: all rules met = on the list, for 20,000 random companies in both markets', () => {
  for (const m of ['IN', 'US'] as const) {
    const rows = Array.from({ length: 10_000 }, (_, i) => row(i));
    const on = new Set(strongCloseList(rows, m).rows.map((r) => r.t));
    assert.ok(on.size > 5, `the sample has names that pass (${on.size})`);
    const some = [...rows.filter((r) => on.has(r.t)).slice(0, 60), ...rows.filter((r) => passesStrongClose(r, m) && !on.has(r.t)).slice(0, 20), ...rows.slice(0, 250)];
    for (const r of some) { const a = whyStrongClose(rows, r.t, m); assert.equal(a.verdict, on.has(r.t) ? 'listed' : 'hidden', `${m} ${r.t}: ${a.headline}`); }
  }
});
test('zzz1415 Command Center: every numbered screen has its rules, and they agree with the screen on random companies', () => {
  const rows = Array.from({ length: 12_000 }, (_, i) => row(i));
  for (const market of ['IN', 'US'] as const) for (const [smallMid, liquidOnly] of [[true, true], [false, false]] as const) {
    const c: CcCtx = { market, now: new Date(D * 86_400_000), sessionDone: 0.5, smallMid, liquidOnly };
    for (const s of CC_SCREENS) {
      assert.ok(hasCcRules(s.id), `${s.id} has rules`);
      const on = new Set(runCc(rows, s, c).map((r) => r.t));
      if (!smallMid) assert.ok(on.size > 0, `${s.id}: the sample has a passing name`);
      for (const r of rows) assert.equal(met(ccSteps(r, s, c)), on.has(r.t), `${market} ${s.id} ${r.t}`);
    }
  }
});

const tg = (i: number, o: Partial<TgItem> = {}): TgItem => ({ id: `e${i}`, market: pick(['IN', 'US'] as const), ticker: `T${i % 40}`, company: `Firm ${i % 40}`, sessionDate: `2026-12-${String(1 + (i % 20)).padStart(2, '0')}`, eventDate: null,
  theme: pick(['Defence', 'Power', 'AI']), strength: pick(['TRANSFORMATIONAL', 'INFLECTION', 'NOTABLE'] as const), kind: 'ORDERS', headline: `Order number ${i}`, marketCap: pick([null, 500, 9_000, 20_000, 30_000]),
  mb: { score: pick([20, 45, 70, 85]), label: pick(['HIGH', 'MEDIUM', 'LOW', 'UNLIKELY'] as const), reasons: [], penalties: [] }, ai: null, signals: [], facts: {}, returns: {}, chain: pick([undefined, { met: 5, missing: 0 }, { met: 4, missing: 0 }, { met: 3, missing: 1 }, { met: 3, missing: 2 }]),
  usGate: pick([null, { fails: [], missing: [] }, { fails: ['price under $5'], missing: [] }]), ...o } as unknown as TgItem);
const aux: TgAux = { isNew: (k) => /[02468]$/.test(k), isTurnaround: (id) => id.endsWith('3'), pgel: (k) => (k.endsWith('5') ? null : Number(k.replace(/\D/g, '')) * 3), cupid: () => 70 };
const OFF: TgFilters = { mkt: 'ALL', theme: null, strength: null, mbMin: null, smallMid: false, strongOnly: false, usQuality: false, onlyNew: false, chainMin: null, turnOnly: false, pgelMin: null, cupidMin: null, q: '' };

test('zzz1415 Transformational Gainers: the reasons are the filter that was on the page before', () => {
  const rank = { HIGH: 3, MEDIUM: 2, LOW: 1, UNLIKELY: 0 } as const;
  const old = (x: TgItem, f: TgFilters) => (f.mkt === 'ALL' || x.market === f.mkt) && (!f.theme || x.theme === f.theme) && (!f.strength || x.strength === f.strength)
    && (!f.mbMin || rank[chanceOf(x).label] >= rank[f.mbMin]) && (!f.smallMid || isSmallMid(x) || x.marketCap == null) && (!f.strongOnly || isStrong(x)) && (!f.usQuality || !usFails(x)) && (!f.onlyNew || aux.isNew(tgKey(x)))
    && (f.chainMin == null || ((x.chain?.met ?? 0) >= f.chainMin && (f.chainMin < 5 || (x.chain?.missing ?? 1) === 0) && (x.chain?.missing ?? 0) <= (f.chainMin >= 4 ? 0 : 1)))
    && (!f.turnOnly || aux.isTurnaround(x.id)) && (f.pgelMin == null || (aux.pgel(tgKey(x)) ?? 0) >= f.pgelMin) && (f.cupidMin == null || (aux.cupid(tgKey(x)) ?? 0) >= f.cupidMin)
    && (!f.q || `${x.ticker} ${x.company} ${x.headline} ${x.theme}`.toLowerCase().includes(f.q.toLowerCase()));
  let kept = 0;
  for (let i = 0; i < 20_000; i++) {
    const x = tg(i), y = <T,>(v: T, off: T): T => (rnd() < 0.2 ? v : off);
    const f: TgFilters = { mkt: y(pick(['IN', 'US'] as const), 'ALL' as any), theme: y<string | null>('Power', null), strength: y<any>('INFLECTION', null), mbMin: y<any>(pick(['HIGH', 'MEDIUM', 'LOW']), null), smallMid: rnd() < 0.5, strongOnly: rnd() < 0.5, usQuality: rnd() < 0.5,
      onlyNew: y(true, false), chainMin: y<number | null>(pick([3, 4, 5]), null), turnOnly: y(true, false), pgelMin: y<number | null>(60, null), cupidMin: y<number | null>(65, null), q: y('order number 1', '') };
    assert.equal(tgKeeps(x, f, aux), old(x, f)); if (old(x, f)) kept++;
  }
  assert.ok(kept > 500);
});
test('zzz1415 Transformational Gainers: closest event, held-back, refused and unknown companies', () => {
  const big = tg(1, { market: 'IN', ticker: 'BIGCO', company: 'Big Company Ltd', marketCap: 90_000, strength: 'TRANSFORMATIONAL', sessionDate: '2026-12-18' });
  const weak = tg(2, { market: 'IN', ticker: 'BIGCO', company: 'Big Company Ltd', marketCap: 90_000, strength: 'NOTABLE', mb: { score: 10, label: 'LOW' } as any, sessionDate: '2026-12-20' });
  const held = tg(3, { market: 'US', ticker: 'HELD', company: 'Held Inc', needsCheck: 'no proof' as any });
  const no = { ...tg(4, { market: 'US', ticker: 'NOPE', company: 'Nope Inc' }), verify: { verdict: 'REJECTED', reason: 'the release names another company' } };
  const base = { items: [weak, big], needsCheck: [held], rejected: [no], days: 60, filters: { ...OFF, smallMid: true, strongOnly: true }, aux, company: () => [], shown: () => false };
  const a = whyTg('bigco', base);
  assert.equal(a.verdict, 'hidden'); assert.match(a.headline, /1 of 2 rules: small & mid only/); assert.match(a.steps[0].detail!, /^2026-12-18/);
  assert.match(whyTg('HELD', base).steps[1].detail!, /held back/);
  assert.match(whyTg('NOPE', base).steps[1].detail!, /names another company/);
  assert.equal(whyTg('ZZZZ', base).verdict, 'absent');
  assert.equal(whyTg('BIGCO', { ...base, filters: OFF, shown: () => true }).verdict, 'listed');
  assert.match(whyTg('BIGCO', { ...base, filters: OFF, company: () => [{ label: 'Not rejected by you', ok: false }] }).headline, /not rejected by you/);
});

test('zzz1415 AI Screeners: the decision is the screen\'s own result; its single checks are notes', () => {
  const mk = (r: Record<string, unknown>): AsInput => ({ m: 'IN', t: 'ABC', n: 'ABC Ltd', ind: 'Defence', r: { px: 500, avgVol30: 1e6, mc: 5000, twSt: 2, ...r }, rs: 90, evidence: [], held: false, rejected: false });
  const x = mk({});
  for (const s of SCREENS) if (s.id !== 'SD') {
    const res = runAll(x)!.res[s.id], a = explainAi(x, s.id as any, res.pass);
    assert.equal(a.steps.filter((k) => k.ok != null).length, 2); assert.equal(a.steps[1].ok, res.pass); assert.equal(a.verdict, res.pass ? 'listed' : 'hidden');
  }
  assert.match(explainAi(mk({ mc: 90_000 }), 'TI', false).steps[0].detail!, /large company.*₹90,000 Cr/);
  assert.equal(explainAi(x, 'CV', false).steps.length, 8);
});

test('zzz1415 Conviction Beats India: on the bench, before the start date, graded MIXED, not on file', async () => {
  const f = { ...FILTER_DEFAULT, ...indiaPresetFilters() } as any;
  const e = (o: any) => ({ ticker: 'AAA', company: 'Aaa Industries', tier: 'STRONG', filing_date: '2026-11-10', market_cap_cr: 900, sales_yoy_pct: 5, ...o }) as any;
  const search = async () => [{ ticker: 'MIX', company: 'Mix Ltd', tier: 'MIXED', filing_date: '2026-11-12' }, { ticker: 'MIX', company: 'Mix Ltd', tier: 'STRONG', filing_date: '2026-08-12' }];
  const d = { entries: [e({})], older: [e({ ticker: 'OLD', company: 'Old Ltd', filing_date: '2026-08-01' })], benchSince: '2026-10-01', filters: f, shown: (x: any) => cbCriteriaCheck(x, f).state !== 'fail', extra: () => [], search };
  const a = await whyCbIndia('NSE:AAA', d);
  assert.equal(a.verdict, cbCriteriaCheck(d.entries[0], f).state === 'fail' ? 'hidden' : 'listed'); assert.equal(a.steps[0].ok, true);
  const o = await whyCbIndia('OLD', d); assert.equal(o.verdict, 'hidden'); assert.equal(o.steps[0].ok, false); assert.match(o.steps[0].label, /1 Oct 2026/);
  const m = await whyCbIndia('mix', d); assert.match(m.steps[0].detail!, /MIXED.*12 Nov 2026/); assert.equal(m.steps[0].ok, false);
  assert.equal((await whyCbIndia('NONE', { ...d, search: async () => [] })).verdict, 'absent');
});

test('zzz1415 Transformational Gainers: one ticker in both markets, and a partial name is asked back', () => {
  const ind = tg(5, { market: 'IN', ticker: 'ACE', company: 'Action Construction' }), us = tg(6, { market: 'US', ticker: 'ACE', company: 'Ace Global' }), abb = tg(7, { market: 'IN', ticker: 'ABBOTINDIA', company: 'Abbott India' });
  const base = { items: [ind, us, abb], needsCheck: [], rejected: [], days: 60, filters: OFF, aux, company: () => [], shown: () => true };
  const both = whyTg('ACE', base);
  assert.equal(both.verdict, 'choose'); assert.deepEqual(both.options!.map((o) => o.q).sort(), ['IN:ACE', 'US:ACE']);
  assert.equal(whyTg('US:ACE', base).n, 'Ace Global');
  assert.equal(whyTg('ACE', { ...base, filters: { ...OFF, mkt: 'IN' } }).n, 'Action Construction');
  const part = whyTg('ABB', base);
  assert.equal(part.verdict, 'choose'); assert.equal(part.options![0].q, 'IN:ABBOTINDIA');
});
test('zzz1415 Conviction Beats India: a partial match never hides the exact older ticker', async () => {
  const f = { ...FILTER_DEFAULT, ...indiaPresetFilters() } as any;
  const e = (t: string, n: string, d: string) => ({ ticker: t, company: n, tier: 'STRONG', filing_date: d }) as any;
  const d = { entries: [e('ABBOTINDIA', 'Abbott India', '2026-11-10')], older: [e('ABB', 'Abb India', '2026-08-01')], benchSince: '2026-10-01', filters: f, shown: () => true, extra: () => [], search: async () => [] };
  const a = await whyCbIndia('ABB', d); assert.equal(a.t, 'ABB'); assert.equal(a.verdict, 'hidden');
  assert.equal((await whyCbIndia('ABBO', d)).verdict, 'choose');
});
test('zzz1415 AI Screeners with "passes only" off: the verdict and the best-60 limit decide, not the pass', () => {
  for (const twSt of [2, 4]) for (const s of SCREENS) if (s.id !== 'SD') {
    const x: AsInput = { m: 'IN', t: 'ABC', n: 'ABC Ltd', ind: 'Defence', r: { px: 500, avgVol30: 1e6, mc: 5000, twSt }, rs: 90, evidence: [], held: false, rejected: false };
    const v = runAll(x)!.res[s.id].verdict, scored = v !== 'NA' && v !== 'AVOID', a = explainAi(x, s.id as any, false, true);
    assert.equal(a.steps[1].ok, null); assert.equal(a.steps[2].ok, scored);
    assert.equal(a.steps.some((k) => k.label === 'Among the best 60'), scored); assert.equal(a.verdict, 'hidden');
    if (scored) assert.equal(explainAi(x, s.id as any, true, true).verdict, 'listed');
  }
});

test('zzz1415 company lookup: exact ticker wins, one name fits, several names ask back, nothing is guessed', () => {
  const rows = [{ t: 'TATAPOWER', n: 'Tata Power Company' }, { t: 'TATASTEEL', n: 'Tata Steel' }, { t: 'HP', n: 'Helmerich & Payne' }, { t: 'HPQ', n: 'HP Inc' }, { t: '360ONE', n: '360 One Wam' }];
  const of = (r: { t: string; n: string }) => r;
  assert.equal((findCompany(rows, 'nse:tatapower.ns', of) as any).row.t, 'TATAPOWER');
  assert.equal((findCompany(rows, 'HP', of) as any).row.t, 'HP');
  assert.equal((findCompany(rows, 'tata steel', of) as any).row.t, 'TATASTEEL');
  assert.equal(findCompany(rows, 'tata', of).kind, 'many');
  assert.equal((findCompany(rows, '360one', of) as any).row.t, '360ONE');
  assert.equal(findCompany(rows, 'QQQQ', of).kind, 'none');
  assert.match(decide('X', 'X', [{ label: 'EPS growth', ok: false }, { label: 'Sales growth', ok: false }], { listed: false }).headline, /: EPS growth; sales growth\./);
  assert.match(decide('X', 'X', [{ label: 'A', ok: true }], { listed: false }).headline, /meets every rule checked here, but is not on the list now/);
});
