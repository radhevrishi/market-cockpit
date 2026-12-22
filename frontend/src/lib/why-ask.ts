// zzz1415 — reads a "why is this name missing?" answer from a route that works it out on the server.
import type { WhyAnswer } from './why-missing';

export async function askWhy(url: string): Promise<WhyAnswer> {
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(60_000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok || !j.answer) throw new Error(j?.error || `HTTP ${r.status}`);
  return j.answer as WhyAnswer;
}
