// Keep burst capacity, but release idle Postgres backends sooner (Railway bills their resident memory).
// Both the web and the short-lived job worker use these settings. A rollback to 10 minutes needs only MC_PG_IDLE_SECONDS=600.
type Env = Record<string, string | undefined>;
export function pgIdleTimeoutMillis(env: Env = process.env): number {
  const raw = env.MC_PG_IDLE_SECONDS;
  const seconds = raw !== undefined && raw.trim() !== '' ? Number(raw) : NaN;
  if (Number.isFinite(seconds) && seconds >= 30 && seconds <= 600) return Math.round(seconds * 1000);
  return env.MC_ROLE === 'job-worker' ? 60_000 : 180_000;
}
export function pgApplicationName(kind: 'db' | 'kv', env: Env = process.env): string {
  return `mc-${env.MC_ROLE === 'job-worker' ? 'worker' : 'web'}-${kind}`;
}
