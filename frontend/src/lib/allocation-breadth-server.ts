import { getPool } from './db';
import { kvGet } from './kv';
import { ensureSchema } from './db-migrate';
import { insertEvents } from './alerts/store';
import { noteOutboxWork } from './alerts/delivery';
import { lastCompletedSession, marketDate } from './exchange-calendar';
import { readAllocationBreadth } from './allocation-breadth-feed';
import {
  ALLOCATION_INDICATORS, ALLOCATION_RULES, applyAllocationReading, indiaBreadthOf,
  type AllocationIndicator, type AllocationOverview, type AllocationReading, type AllocationState, type AllocationTransition,
} from './allocation-signals';

const MIN = 60_000;
let completedDay: string | null = null;
let retryAt = 0;

async function allocationPool() {
  const pool = getPool();
  if (!pool || !(await ensureSchema())) throw new Error('Allocation store unavailable');
  return pool;
}

async function readStates() {
  const pool = await allocationPool();
  const { rows } = await pool.query<{ indicator: AllocationIndicator; state: AllocationState | null }>(
    'SELECT indicator, state FROM allocation_signal_state',
  );
  return Object.fromEntries(rows.filter(r => r.state).map(r => [r.indicator, r.state])) as AllocationOverview['states'];
}

/** The TradingView index publishes on the US market calendar. */
export function readingSession(at: number): string {
  return marketDate('US', new Date(at));
}

export async function allocationOverview(now = Date.now()): Promise<AllocationOverview> {
  const [states, history] = await Promise.all([readStates(), kvGet<Parameters<typeof indiaBreadthOf>[0]>('mlr:breadth:v1:IN').catch(() => null)]);
  return { expectedSession: lastCompletedSession('US', new Date(now - 45 * MIN)), states, india: indiaBreadthOf(history) };
}

function transitionMessage(t: AllocationTransition) {
  const reading = `${t.indicator} touched ${t.threshold} (${t.reading.toFixed(2)}) on ${readingSession(t.at)}.`;
  const market = t.indicator === 'NDFI' ? 'US' : 'India';
  const risk = t.indicator === 'NDFI' ? ` Breadth alert ${t.risk ? 'active' : 'clear'}.` : '';
  return `${market} paper allocation · ${t.equity}% equity / ${100 - t.equity}% cash.${risk} ${reading}`
    + (t.bothTouched ? ' The session also reached a re-entry level. The cash rule has priority.' : '');
}

/** Store the allocation and queue its alert in the same transaction. A replay
 * changes the latest state but only queues an action that differs from the last
 * established allocation. Initial history supplies the starting state quietly. */
export async function recordAllocationReadings(
  indicator: AllocationIndicator, incoming: readonly AllocationReading[], now: number, completed: string,
): Promise<{ state: AllocationState | null; queued: boolean }> {
  const pool = await allocationPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO allocation_signal_state (indicator) VALUES ($1) ON CONFLICT DO NOTHING', [indicator]);
    const stored = await client.query<{ state: AllocationState | null }>(
      'SELECT state FROM allocation_signal_state WHERE indicator = $1 FOR UPDATE', [indicator],
    );
    const before = stored.rows[0].state;
    // The existing US row only tracked risk. Rebuild the paper target from
    // history before replacing that row, without emitting historical alerts.
    const backfill = indicator === 'NDFI' && before != null && before.equity == null;
    let state = backfill ? null : before;
    let lastKnownEquity = before?.equity ?? null;
    let transition: AllocationTransition | null = null;
    for (const reading of [...incoming].sort((a, b) => a.at - b.at)) {
      if (!Number.isFinite(reading.at) || reading.at <= 0 || reading.at > now || readingSession(reading.at) > completed) continue;
      const step = applyAllocationReading(indicator, state, reading, now);
      if (step) {
        state = step.state;
        if (backfill && reading.at <= before.at) lastKnownEquity = state.equity;
        if (step.transition) transition = step.transition;
      }
    }

    if (backfill && (!state || state.at < before.at)) {
      await client.query('COMMIT');
      return { state: before, queued: false };
    }

    let queued = false;
    if (state !== before) {
      await client.query('UPDATE allocation_signal_state SET state = $2 WHERE indicator = $1', [indicator, JSON.stringify(state)]);
    }
    const changed = lastKnownEquity != null && state?.equity !== lastKnownEquity;
    if (transition && before && transition.at > before.at && changed) {
      const [event] = await insertEvents([{
        alertId: `breadth-${indicator.toLowerCase()}`, alertName: indicator === 'NDFI' ? 'US paper allocation' : 'India paper allocation', mid: `BREADTH:${indicator}`,
        market: ALLOCATION_RULES[indicator].market, ticker: indicator, name: ALLOCATION_RULES[indicator].title,
        condition: 'Paper allocation change', price: null, changePct: null, list: null,
        message: transitionMessage(transition), dedupeKey: String(transition.at), toast: true, browser: false,
      }], client);
      if (event) {
        await client.query(
          `INSERT INTO price_alert_outbox (event_id, channel)
           SELECT $1, channel FROM unnest($2::text[]) AS channel ON CONFLICT (event_id, channel) DO NOTHING`,
          [event.id, ['telegram', 'email', 'push']],
        );
        queued = true;
      }
    }
    await client.query('COMMIT');
    if (queued) noteOutboxWork();
    return { state, queued };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function checkAllocationBreadth(now = Date.now()) {
  const expected = lastCompletedSession('US', new Date(now - 10 * MIN));
  if (expected === completedDay) return { ok: true, status: 200 };
  if (now < retryAt) return { ok: false, status: 503, error: 'Waiting for updated TradingView breadth' };
  try {
    const before = await readStates();
    const needsPaperHistory = before.NDFI?.equity == null;
    const needed = ALLOCATION_INDICATORS.filter(i => !before[i] || readingSession(before[i].at) < expected
      || (i === 'NDFI' && needsPaperHistory));
    if (!needed.length) {
      completedDay = expected;
      return { ok: true, status: 200 };
    }
    const pool = await allocationPool();
    const claim = await pool.query(
      `INSERT INTO price_alert_meta (k, v) VALUES ('allocation_breadth_slot', $1)
       ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v
       WHERE price_alert_meta.v < EXCLUDED.v RETURNING k`,
      [new Date(Math.floor(now / (5 * MIN)) * 5 * MIN).toISOString()],
    );
    if (!claim.rowCount) return { ok: true, status: 200 };
    const limit = needsPaperHistory || needed.some(i => !before[i] || now - before[i].at > 28 * 24 * 60 * MIN) ? 750 : 40;
    const data = await readAllocationBreadth(limit);
    const coverage = await Promise.all(needed.map(async i => {
      const readings = data[i];
      if (!readings?.length) return false;
      const { state, queued } = await recordAllocationReadings(i, readings, now, expected);
      if (queued) console.log(`[allocation-breadth] ${i} allocation change queued`);
      return state != null && (i !== 'NDFI' || state.equity != null) && readingSession(state.at) >= expected;
    }));
    if (coverage.every(Boolean)) completedDay = expected;
    const settled = lastCompletedSession('US', new Date(now - 45 * MIN));
    if (expected === settled && completedDay !== expected) {
      retryAt = now + 15 * MIN;
      return { ok: false, status: 503, error: `TradingView breadth missing for ${expected}` };
    }
    return { ok: true, status: 200 };
  } catch (e) {
    retryAt = now + 15 * MIN;
    return { ok: false, status: 503, error: e instanceof Error ? e.message.slice(0, 180) : 'Breadth check failed' };
  }
}
