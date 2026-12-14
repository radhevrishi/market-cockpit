// Fixed size, per-process counts only. No symbols or request identifiers.
type Outcome = 'completed' | 'empty' | 'partial' | 'noData' | 'failed';
type Counts = Record<Outcome, number>;
type Minute = { minute: number; counts: Counts };
const empty = (): Counts => ({ completed: 0, empty: 0, partial: 0, noData: 0, failed: 0 });
const shared = globalThis as typeof globalThis & { mcScanHistory?: Minute[] };
const slots = shared.mcScanHistory ??= [];
const minutes = 15;

export function recordScan(requested: number, usable: number, failed = false, now = Date.now()) {
  const outcome: Outcome = failed ? 'failed' : requested === 0 ? 'empty' :
    usable === 0 ? 'noData' : usable < requested ? 'partial' : 'completed';
  const minute = Math.floor(now / 60000);
  const index = minute % minutes;
  if (slots[index]?.minute !== minute) slots[index] = { minute, counts: empty() };
  slots[index].counts[outcome]++;
  if (outcome === 'failed' || outcome === 'noData') {
    console.warn(JSON.stringify({ event: 'earnings_scan_unavailable', outcome, requested, usable }));
  }
  return outcome;
}

export function scanHealth(now = Date.now()) {
  const minute = Math.floor(now / 60000);
  const total = empty();
  for (const slot of slots) {
    if (!slot || slot.minute > minute || minute - slot.minute >= minutes) continue;
    for (const key of Object.keys(total) as Outcome[]) total[key] += slot.counts[key];
  }
  const { completed, empty: none, partial, noData, failed } = total;
  if (!Object.values(total).some(Boolean)) return null;
  const status: 'ok' | 'warn' | 'fail' = failed + noData > 0 && !completed && !partial
    ? 'fail' : failed + noData + partial ? 'warn' : 'ok';
  return {
    name: 'Earnings scan availability', status,
    details: `${failed} failed · ${noData} without data · ${partial} partial · ${completed} complete · ${none} empty requests`,
    description: 'Last 15 minutes on this server. Counts reset on restart. A completed scan with no matching companies is still a successful request.',
  };
}
