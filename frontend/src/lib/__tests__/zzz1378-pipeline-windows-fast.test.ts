import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allWindows, emptyEvidence } from '../guidance-pipeline-service';
import { windowQuery, WINDOW_DAYS, type GuWindowKey } from '../guidance-pipeline-windows';

// zzz1378 — allWindows marks extracted documents once; the result must equal the old per-window marking, and stay fast on a large store.
test('allWindows: same windows as marking per window, fast on 20k docs', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const ev = emptyEvidence();
  for (let i = 0; i < 20000; i++) {
    const day = new Date(now.getTime() - (i % 150) * 86400000).toISOString().slice(0, 10);
    ev.docs.push({ docId: 'd' + i, market: i % 3 ? 'IN' : 'US', filedAt: day } as any);
    if (i % 2) ev.extracted.push({ docId: 'd' + i, market: i % 3 ? 'IN' : 'US', filedAt: day, status: 'ok', rows: [] } as any);
  }
  const t0 = Date.now(); const got = allWindows(ev, now); const ms = Date.now() - t0;
  assert.ok(ms < 2000, `took ${ms} ms`);
  const small = { ...ev, docs: ev.docs.slice(0, 600), extracted: ev.extracted.slice(0, 300) };
  const a = allWindows(small, now);
  for (const m of ['IN', 'US'] as const) for (const k of Object.keys(WINDOW_DAYS) as GuWindowKey[]) {
    const old = windowQuery(m, k, now, small.docs.map((r) => (small.extracted.some((e) => e.docId === r.docId) ? { ...r, extracted: true } : r)), small.extracted, null, 0);
    assert.deepEqual(a[m][k], old);
  }
  assert.ok(got.IN['30D'].documents > 0);
});
