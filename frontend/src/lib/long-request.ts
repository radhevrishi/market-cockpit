// zzz1436 — a request to our own server that may take longer than 5 minutes to answer. Node's built-in fetch gives up after
// 300 s without an answer ("fetch failed"), whatever its signal says: the US stock-screener build of 22 Dec 2026 (302 s) was
// recorded as failed although it finished, and 90 s later the job worker could be stopped in the middle of a longer one.
// Used by the job scheduler only (lib/job-worker, lib/app-scheduler), for plain http addresses.
export interface LongAnswer { status: number; text: string }
/** built-in fetch is fine below this; above it the 300 s limit gets near */
export const LONG_REQUEST_MS = 240_000;

export async function longRequest(url: string, o: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs: number }): Promise<LongAnswer> {
  const http = await import('node:http');
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { ...(o.headers || {}) };
    if (o.body !== undefined) headers['content-length'] = String(Buffer.byteLength(o.body));
    let timer: ReturnType<typeof setTimeout> | null = null;
    const end = (f: () => void) => { if (timer) clearTimeout(timer); timer = null; f(); };
    const req = http.request(url, { method: o.method || 'GET', headers, agent: false }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => end(() => resolve({ status: res.statusCode || 0, text: Buffer.concat(parts).toString('utf8') })));
      res.on('error', (e) => end(() => reject(e)));
    });
    req.on('error', (e) => end(() => reject(e)));
    timer = setTimeout(() => {
      const e = new Error('timeout'); e.name = 'TimeoutError';
      req.destroy(e);
    }, o.timeoutMs);
    req.end(o.body);
  });
}
