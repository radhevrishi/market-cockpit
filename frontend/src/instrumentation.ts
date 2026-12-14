// zzz778 — server-side self-fetches carry the service key.
//
// Several routes call the app's own APIs over HTTP (data-watch → portfolio
// evidence, the Telegram bot → watchlist / portfolio, guidance ingest →
// portfolio). Those calls carry no login cookie, so once personal-data APIs
// needed one they would 401. This adds `x-mc-key` to server-side fetches
// that go to THIS app's own host and a protected path — never to any other
// host, so the key cannot leak to a third party.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  // zzz907: the app runs its own scheduled jobs (was a backstop for GitHub's cron, zzz885) — see lib/app-scheduler.ts
  // zzz1050 — AI run records: the meter calls this writer (it cannot import lib/ai-runs itself — that module reaches Postgres)
  try { const [m, runs] = await Promise.all([import('./lib/anthropic-meter'), import('./lib/ai-runs')]); m.setRunRecorder((r) => { try { void runs.trackRun(runs.buildRunRecord(r as any)); } catch { /* best-effort */ } }); } catch (e) { console.warn('[ai-runs] recorder not set', e); }
  // zzz1189 — guidance growth bases fall back to the stock screener's India figures (the reader is also in browser bundles, so it is handed the source)
  try { const [g, sc] = await Promise.all([import('./lib/guidance-extract-reader'), import('./lib/screener/snapshot-cache')]); g.setScreenerRowsSource(async () => ((await sc.getSnapshot('IN')) as any)?.rows || []); } catch (e) { console.warn('[guidance] screener source not set', e); }
  try { (await import('./lib/fetch-meter')).installFetchMeter(); } catch (e) { console.warn('[fetch-meter] not installed', e); }   // zzz1273 — who reads big bodies
  // zzz1380 — the job worker (lib/job-worker) runs scheduled jobs only: no scheduler, sampler, profiler or page warm-up of its own
  const jobWorker = process.env.MC_ROLE === 'job-worker';
  if (jobWorker) { try { (await import('./lib/job-worker')).watchParent(); } catch { /* best-effort */ } }
  if (!jobWorker) {
  try { (await import('./lib/heap-profile')).startHeapProfile(); } catch (e) { console.warn('[heap-profile] not started', e); }   // zzz1269
  try { (await import('./lib/mem-sampler')).startMemSampler(); } catch (e) { console.warn('[mem-sampler] not started', e); }   // zzz1196
  try { (await import('./lib/app-scheduler')).startAppScheduler(); } catch (e) { console.warn('[app-scheduler] not started', e); }
  }
  // zzz905: register the KV reader so every server path's holiday check uses the collected NSE calendar (refreshes 12-hourly)
  try { void (await import('./lib/nse-holidays-server')).warmNseHolidays(); } catch (e) { console.warn('[nse-holidays] warm skipped', e); }
  // zzz1053: database connection, screener snapshots and the guidance index read before the first page load needs them
  // zzz1382 — a Zerodha login saved before the restart keeps working (web process only)
  if (!jobWorker) { try { void (await import('./lib/zerodha-auto-sync')).resumeAutoSync(); } catch (e) { console.warn('[zerodha] resume skipped', e); } }
  if (!jobWorker) { try { (await import('./lib/boot-warm')).warmOnBoot(); } catch (e) { console.warn('[boot-warm] not started', e); } }
  const { isProtectedApi, serviceKeys } = await import('./lib/site-auth');
  const key = serviceKeys()[0];
  if (!key) return;
  const own = new Set(
    [process.env.RAILWAY_PUBLIC_DOMAIN, process.env.RAILWAY_PRIVATE_DOMAIN, process.env.CRON_BASE_URL, process.env.NEXT_PUBLIC_BASE_URL, process.env.NEXT_PUBLIC_SITE_URL, process.env.API_BASE,
      'market-cockpit-production.up.railway.app', 'localhost', '127.0.0.1', '0.0.0.0']
      .filter(Boolean)
      .map((h) => { try { return new URL(String(h).includes('://') ? String(h) : `https://${h}`).hostname; } catch { return String(h); } }),
  );
  const orig = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
      if (url && /^https?:\/\//i.test(url)) {
        const u = new URL(url);
        const isOwn = own.has(u.hostname) || u.hostname.endsWith('.railway.internal');
        // zzz883 security: a call to THIS app that carries ?secret= gets it moved into the x-cron-secret header, so the secret
        // never appears in a URL (access logs). Only for this app's own host; other hosts are never touched.
        if (isOwn && u.searchParams.has('secret')) {
          const sec = u.searchParams.get('secret') || '';
          u.searchParams.delete('secret');
          const headers = new Headers(init?.headers || (typeof input === 'object' && !(input instanceof URL) ? input.headers : undefined));
          if (sec && !headers.has('x-cron-secret')) headers.set('x-cron-secret', sec);
          if (isProtectedApi(u.pathname) && !headers.has('x-mc-key')) headers.set('x-mc-key', key);
          const req2 = typeof input === 'object' && !(input instanceof URL) ? { method: input.method, body: (input as any).body } : {};
          return orig(u.toString(), { ...req2, ...(init || {}), headers });
        }
        if (isOwn && isProtectedApi(u.pathname)) {
          const headers = new Headers(init?.headers || (typeof input === 'object' && !(input instanceof URL) ? input.headers : undefined));
          if (!headers.has('x-mc-key')) headers.set('x-mc-key', key);
          return orig(input, { ...(init || {}), headers });
        }
      }
    } catch { /* fall through to the untouched call */ }
    return orig(input, init);
  }) as typeof fetch;
}
