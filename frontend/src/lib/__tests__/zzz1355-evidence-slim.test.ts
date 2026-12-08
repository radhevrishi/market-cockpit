// zzz1355 — the page-load ledger is cut without changing what the cards and the prior-quarter plan read.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { slimLedgerForCard } from '../thesis/evidence-slim';
import { priorBackfillPlan, ledgerDocuments } from '../thesis/prior-period';
import { latestSummary } from '../thesis/evidence-ledger';

const doc = (id: string, outcome: string, date: string, kind = 'transcript') => ({ id, url: `https://x/${id}.pdf`, label: `Doc ${id}`, kind, source: 'exchange filing feed', tier: 1, period: null, date_iso: date, outcome,
  fingerprint: 'f'.repeat(40), first_seen_at: '2026-11-01T00:00:00Z', content_hash: 'h', retrieval_status: 'ok', read_status: 'unread', reporting_period: 'Q2 FY27' });
const ledger: any = {
  version: 2, ticker: 'ACME', market: 'IN', latest_period: 'Q2 FY27', latest_document_date: null, latest_source_count: 1, last_evidence_read_at: null,
  last_attempt: null, newest_seen_document_date: null, newest_seen_period: null, status_history: [{ at: 'x' }], runs: [], created_at: 'a', updated_at: 'b',
  run_log: [{ big: 'x'.repeat(500) }],
  periods: {
    'Q2 FY27': { reporting_period: 'Q2 FY27', events: [{ id: 'e1' }], summary: { read_kind: 'ai', events: [{ id: 'e1' }], headline: 'h' },
      documents: [doc('a', 'read', '2026-11-05'), doc('b', 'not_selected', '2026-08-04'), doc('c', 'not_selected', '2026-05-20')] },
    'Q1 FY27': { reporting_period: 'Q1 FY27', events: [], summary: { read_kind: 'deterministic', events: [{ id: 'old' }] },
      documents: [doc('b', 'not_selected', '2026-08-04'), doc('d', 'read', '2026-08-04')] },
  },
};

describe('zzz1355 evidence slim', () => {
  const s: any = slimLedgerForCard(JSON.parse(JSON.stringify(ledger)));
  test('prior-quarter plan and listed documents are unchanged', () => {
    assert.deepEqual(priorBackfillPlan(s)?.candidates.map((d) => d.url), priorBackfillPlan(ledger)?.candidates.map((d) => d.url));
    assert.deepEqual(ledgerDocuments(s).map((d) => [d.id, d.url, d.kind, d.source, d.date_iso, d.outcome]),
      ledgerDocuments(ledger).map((d) => [d.id, d.url, d.kind, d.source, d.date_iso, d.outcome]));
  });
  test('read documents are kept whole; listed ones once and slim', () => {
    assert.equal(s.periods['Q2 FY27'].documents[0].fingerprint, 'f'.repeat(40));
    assert.equal(s.periods['Q2 FY27'].documents[1].fingerprint, undefined);
    assert.deepEqual(s.periods['Q1 FY27'].documents.map((d: any) => d.id), ['d']);
  });
  test('summary flags kept, duplicate events dropped, run_log dropped, stored copy untouched', () => {
    assert.equal(latestSummary(s)?.summary.headline, 'h');
    assert.equal(s.periods['Q2 FY27'].summary.events, undefined);
    assert.deepEqual(s.periods['Q2 FY27'].events, [{ id: 'e1' }]);
    assert.equal(s.periods['Q1 FY27'].summary.read_kind, 'deterministic');
    assert.equal(s.run_log, undefined);
    assert.equal(s.status_history.length, 1);
    assert.equal(ledger.periods['Q2 FY27'].summary.events.length, 1);
  });
  test('latest period without its own events keeps summary.events', () => {
    const l2 = JSON.parse(JSON.stringify(ledger)); l2.periods['Q2 FY27'].events = [];
    assert.equal(slimLedgerForCard(l2)!.periods['Q2 FY27'].summary.events.length, 1);
  });
});
