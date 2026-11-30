// zzz1310c — Capex Tracker news: extraction, project grouping, the PGEL-pattern score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractCapex, isCapexText, stageOf, capacityOf, capexAmount, fundingOf } from '../capex/extract';
import { groupProjects, scoreProject, rankProjects, sameProject, type CapexEvent } from '../capex/core';

const ev = (id: string, ticker: string, date: string, text: string, source: CapexEvent['source'] = 'NSE', market: 'IN' | 'US' = 'IN'): CapexEvent => ({
  id, market, ticker, company: ticker, date, source, url: null, headline: text.slice(0, 120), text, facts: extractCapex(text, market),
});

const PGEL_2021 = 'PG Electroplast Limited: The Board of Directors has approved capex of Rs 250 crore for setting up a new plant for manufacturing of washing machines and air conditioners at Supa, Maharashtra, a new product segment for the company. The capex will be funded through internal accruals. Existing plants are running at about 90% utilisation and the company has orders from key customers.';
const LARGE_MAINT = 'Reliance-like Industries: Board approved maintenance capex of Rs 300 crore for modernisation and replacement of equipment at the Jamnagar refinery.';

test('reads a PGEL-2021 announcement', () => {
  assert.ok(isCapexText(PGEL_2021));
  const f = extractCapex(PGEL_2021, 'IN');
  assert.equal(f.amount, 250);
  assert.equal(f.kind, 'NEW_PRODUCT');
  assert.equal(f.stage, 'BOARD_APPROVED');
  assert.deepEqual(f.funding, ['INTERNAL']);
  assert.equal(f.utilisation, 90);
  assert.match(String(f.product), /washing machines/i);
  assert.ok(f.demand.length >= 2);
});

test('an order to build someone else\'s plant is not capex; routine filings are not capex', () => {
  assert.equal(isCapexText('Bagging of order worth Rs 120 crore for setting up a new plant for a client'), false);
  assert.equal(isCapexText('Closure of trading window'), false);
  assert.ok(isCapexText('Commencement of commercial production at the new plant at Hosur'));
});

test('stage: future words keep it a plan', () => {
  assert.equal(stageOf('Commercial production has commenced at the new unit').stage, 'COMMISSIONED');
  assert.notEqual(stageOf('Commercial production is expected to commence by Q2 FY28').stage, 'COMMISSIONED');
  assert.equal(stageOf('Bhoomi pujan performed for the greenfield plant').stage, 'UNDER_CONSTRUCTION');
  assert.equal(stageOf('Company has been allotted land by MIDC for the new plant').stage, 'LAND');
});

test('amounts, capacity and funding', () => {
  assert.equal(capexAmount('Capex of ₹1,200 crore for the new facility', 'IN').amount, 1200);
  assert.equal(capexAmount('Investment of Rs 500 lakh in a new line', 'IN').amount, 5);
  assert.equal(capexAmount('Revenue of Rs 900 crore; capex plan not decided', 'IN').amount, null);
  assert.equal(capexAmount('The company will invest $250 million in a new plant in Texas', 'US').amount, 250);
  const c = capacityOf('expansion of capacity from 1.2 MTPA to 2.4 MTPA');
  assert.equal(c.ratio, 2);
  assert.equal(capacityOf('plans to double its manufacturing capacity').ratio, 2);
  assert.deepEqual(fundingOf('funded through a mix of term loan and internal accruals').sort(), ['DEBT', 'INTERNAL']);
  assert.deepEqual(fundingOf('proceeds of the QIP will fund the expansion'), ['EQUITY']);
});

test('PGEL-like announcement ranks high; large-cap maintenance ranks low', () => {
  const [pg] = groupProjects([ev('a', 'PGEL', '2021-03-10', PGEL_2021)]);
  const s1 = scoreProject(pg, { mcap: 1000, netBlock: 300, netWorth: 400, de: 0.4, salesCagr3y: 20, netBlock3y: 220, p3m: 10, p1y: 30, sector: 'Consumer Durables', industry: 'Household Appliances', orderEvents: 1 });
  assert.ok(s1.score >= 75, `PGEL score ${s1.score}`);
  const [lc] = groupProjects([ev('b', 'BIGCO', '2021-03-10', LARGE_MAINT)]);
  const s2 = scoreProject(lc, { mcap: 1_500_000, netBlock: 400_000, netWorth: 700_000, de: 0.4, p3m: 5, p1y: 10, sector: 'Energy', industry: 'Refineries' });
  assert.ok(s2.score <= 30, `large-cap maintenance score ${s2.score}`);
  assert.equal(s2.ranked, false);
  const ranked = rankProjects([s2, s1]);
  assert.equal(ranked[0].ticker, 'PGEL');
});

test('missing facts are said, never passed silently', () => {
  const [p] = groupProjects([ev('c', 'XYZ', '2026-11-01', 'Board approved capacity expansion at the existing plant')]);
  const s = scoreProject(p, {});
  assert.ok(s.factors.some((x) => !x.known && /not known/.test(x.why)));
  assert.equal(s.band, 'UNKNOWN');
});

test('one project from two sources is one project; another plant stays apart', () => {
  const filing = ev('f1', 'PGEL', '2021-05-04', 'Board approved capex of Rs 250 crore for setting up a new plant for manufacturing of washing machines at Supa');
  const news = ev('n1', 'PGEL', '2021-05-06', 'PG Electroplast to invest ₹250 crore in new washing machine plant at Supa', 'NEWS');
  const other = ev('f2', 'PGEL', '2021-06-20', 'Board approved capex of Rs 90 crore for a new plant for manufacturing of LED TVs at Bhiwadi');
  assert.ok(sameProject(filing, news));
  const ps = groupProjects([filing, news, other]);
  assert.equal(ps.length, 2);
  const wm = ps.find((p) => p.events.length === 2)!;
  assert.deepEqual(wm.sources.sort(), ['NEWS', 'NSE']);
  assert.equal(wm.amount, 250);
});

test('commissioning later moves the project to its most advanced stage; delays are counted', () => {
  const a = ev('d1', 'ABC', '2025-01-10', 'Board approved capex of Rs 400 crore for a new plant at Dahej');
  const b = ev('d2', 'ABC', '2025-09-10', 'Commissioning of the Dahej plant delayed; revised timeline Q1 FY27');
  const c = ev('d3', 'ABC', '2026-04-10', 'Commercial production has commenced at the new plant at Dahej');
  const [p] = groupProjects([a, b, c]);
  assert.equal(p.stage, 'COMMISSIONED');
  assert.equal(p.delays, 1);
  assert.equal(p.events[0].id, 'd3');
  const s = scoreProject(p, { mcap: 2000 });
  assert.ok(s.penalties.some((x) => x.id === 'delay'));
});
