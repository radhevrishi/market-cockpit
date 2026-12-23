// zzz1449 — hand check of the forensic scores on Guidance Upgrades: names that were missing from the US list, a newer half-year
// balance sheet, scores on few checks, companies outside the India list, "Hide danger" on the Focus list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { forensicLater, forensicRisk, forensicRowFields, forensicTip, readForensic, type FrYear } from '../forensic-risk';
import { parseNasdaqList } from '../screener/us-build';
import { inFiguresFromRaw, type InRaw } from '../screener/in-assemble';
import { extraRow, readAccounts } from '../screener/in-extra';

const NOW = Date.parse('2026-12-23');
const good = (over: Partial<FrYear> = {}): FrYear => ({ assets: 1000, liab: 300, equity: 700, debt: 100, ebit: 150, ebitda: 180, interest: 10, profit: 100, cfo: 120, fcf: 60, recvDays: 40, curA: 400, curL: 150, ...over } as FrYear);
const weak = (over: Partial<FrYear> = {}) => good({ liab: 1100, equity: -100, debt: 700, ebit: 20, interest: 60, profit: -60, ...over });

test('US list: "United …" and "Uniti" are ordinary companies; warrants, units, ADS, preferred and notes still stay out', () => {
  const names: Array<[string, string]> = [['UNH', 'UnitedHealth Group Incorporated Common Stock (DE)'], ['UPS', 'United Parcel Service Inc. Common Stock'], ['URI', 'United Rentals Inc. Common Stock'],
    ['UAL', 'United Airlines Holdings Inc. Common Stock'], ['UNIT', 'Uniti Group Inc. Common Stock'], ['UNTC', 'Unit Corporation Common Stock'], ['PFBC', 'Preferred Bank Common Stock'],
    ['ABCW', 'ABC Corp Warrants'], ['ABCU', 'ABC Acquisition Corp. Units'], ['ABCV', 'ABC Acquisition Corp. Unit'], ['ABCR', 'ABC Corp Right'], ['TSM', 'Taiwan Semiconductor American Depositary Shares'], ['XADS', 'X plc ADS'],
    ['PRE', 'ABC Corp 6.5% Series A Preferred Stock'], ['NTE', 'ABC Corp 5.25% Notes due 2030'], ['NTE2', 'ABC 6.375% Senior'], ['SUB', 'ABC Subordinated Debentures']];
  const rows = parseNasdaqList({ data: { rows: names.map(([symbol, name]) => ({ symbol, name, lastsale: '$10', marketCap: '1000000000' })) } });
  assert.deepEqual(rows.map((r) => r.t), ['UNH', 'UPS', 'URI', 'UAL', 'UNIT', 'UNTC', 'PFBC']);
});

test('a newer half-year balance sheet is shown next to the score, never instead of it', () => {
  const years = [weak(), good(), good()], now = forensicRisk('IN', years, 1e4)!;
  const later = { at: 'Sep 2026', assets: 1800, liab: 400, equity: 1400, debt: 200 };
  const h = forensicLater('IN', years, later, 1e4, now.score)!;
  assert.equal(h[0], 'Sep 2026'); assert.ok(h[1] >= now.score + 10); assert.equal(h[2], 0.22); assert.equal(h[3], 0.11);
  const row = JSON.parse(JSON.stringify(forensicRowFields('IN', { at: 'Mar 2026', years, later }, { marketCap: 1e4, lender: false, now: NOW })));
  assert.equal(row.fsc, now.score);
  const f = readForensic(row, 'IN')!;
  assert.equal(f.score, now.score); assert.equal(f.later!.score, h[1]); assert.match(forensicTip(f), /With the Sep 2026 balance sheet/);
  assert.equal(forensicLater('IN', [good(), good(), good()], { at: 'Sep 2026', assets: 1010, liab: 305, equity: 705, debt: 100 }, 1e4, 95), null, 'under 10 points: nothing to say');
  assert.equal(readForensic(forensicRowFields('IN', { at: 'Mar 2026', years }, { marketCap: 1e4, lender: false, now: NOW }), 'IN')!.later, undefined);
});

test('a score on few checks says so', () => {
  const thin = good({ interest: null, ebitda: null, recvDays: null, cfo: null, fcf: null });
  const row = forensicRowFields('IN', { at: 'Mar 2026', years: [thin, thin, thin] }, { marketCap: 1e4, lender: false, now: NOW });
  if (row.fsc != null) assert.equal(readForensic(row, 'IN')!.partial, (row.fscM?.length ?? 0) >= 3 ? true : undefined);
  assert.equal(readForensic(forensicRowFields('IN', { at: 'Mar 2026', years: [good(), good(), good()] }, { marketCap: 1e4, lender: false, now: NOW }), 'IN')!.partial, undefined);
});

test('India: the September balance sheet is read from the page, only when newer than the last full year', () => {
  const headers = ['Mar 2025', 'Mar 2026'], t = (rows: Record<string, number[]>, h = headers) => ({ headers: h, rows }) as any;
  const raw = (sep: string) => ({ v: 2, name: 'X', sector: null, industry: null, bse: false, price: null, mcapCr: null, roce: null, cogsQ: {}, cogsA: {}, cash: {}, ann: [],
    T: { q: null, a: t({ Sales: [100, 120], 'Net Profit': [5, -9], 'Operating Profit': [10, 1], Interest: [4, 6], Depreciation: [2, 2] }),
      bs: t({ 'Equity Capital': [10, 10, 14], Reserves: [20, -40, 300], Borrowings: [50, 90, 40], 'Other Liabilities': [20, 60, 60], 'Total Assets': [100, 120, 414] }, [...headers, sep]), cf: t({ 'Cash from Operating Activity': [3, -4] }), r: t({ 'Debtor Days': [30, 80] }) } }) as unknown as InRaw;
  const fr = inFiguresFromRaw(raw('Sep 2026')).fr!;
  assert.equal(fr.at, 'Mar 2026');
  assert.deepEqual(fr.later, { at: 'Sep 2026', assets: 414, liab: 100, equity: 314, debt: 40 });
  assert.equal(inFiguresFromRaw(raw('Mar 2024')).fr!.later, undefined);
});

test('companies outside the India list: noted, read from their own page, or left without a score', async () => {
  assert.deepEqual(extraRow('NEWCO', {}), { t: 'NEWCO' });
  assert.equal(extraRow('GONE', { err: 'page not found' }), null);
  const r = extraRow('SMECO', { acc: { n: 'SME Co', mc: 300, lender: false, fr: { at: 'Mar 2026', years: [good(), good(), good()], lender: false } } }, NOW)!;
  assert.ok(r.fsc! >= 80); assert.equal(r.n, 'SME Co');
  assert.equal(readForensic({ t: 'NEWCO' } as any, 'IN')!.score, null, 'waits for the next data update');
  const asked: string[] = [];
  assert.deepEqual(await readAccounts('SMECO', async (u) => { asked.push(u); return { html: null }; }, async () => null), { err: 'page not found' });
  const byCode: string[] = [];   // zzz1452: a BSE-only company's page is under its BSE code
  await readAccounts('ZELIO', async (u) => { byCode.push(u); return { html: null }; }, async () => '544563');
  assert.ok(byCode.some((u) => u.includes('/544563/')));
  assert.deepEqual(asked, ['https://www.screener.in/company/SMECO/consolidated/', 'https://www.screener.in/company/SMECO/'], 'own page only, never a search');
});

test('the Focus list has Hide danger and keeps companies without a score', () => {
  const s = readFileSync(path.join(__dirname, '../../components/guidance-upgrades/GuFocusList.tsx'), 'utf8');
  assert.match(s, /data-gu-hide-danger/);
  assert.match(s, /=== 'DANGER'/);
  assert.equal(s.split('.filter(safeOk)').length - 1, 2);
});
