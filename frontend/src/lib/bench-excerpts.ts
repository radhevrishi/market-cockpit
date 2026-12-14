import { createHash } from 'node:crypto';
import { MemoLru, singleFlight } from './server-memo';
import { guideLine } from './us-guide-line';

type Row = Record<string, any>;
const cache = new MemoLru<string[]>({
  maxEntries: 1600, maxBytes: 8 * 1024 * 1024,
  sizeOf: list => Buffer.byteLength(JSON.stringify(list)),
});
const pending = new Map<string, Promise<Row[]>>();

// A revised filing must never display quotes from another edition or company.
function reference(row: Row, snippets: string[]) {
  return createHash('sha256').update(JSON.stringify([
    row.ticker, row.filing_date, row.filing_url ?? row.source_url, snippets,
  ])).digest('hex');
}

export function compactCard(row: Row): Row {
  const snippets = row.guidance_snippets;
  if (!Array.isArray(snippets) || !snippets.length || !snippets.every(x => typeof x === 'string')) return row;
  const ref = reference(row, snippets);
  cache.set(ref, snippets);
  const line = typeof row.guide_line?.text === 'string' ? row.guide_line : guideLine(row);
  // Preserve the calculated verdict before removing the inputs used to derive it.
  return { ...row, guidance_snippets: undefined, guidance_ref: ref,
    guide_line: { ...line, title: String(line.title || '').slice(0, 200) } };
}

export async function excerptResponse(ref: string, load: () => Promise<Row[]>) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const error = (status: number) => Response.json({ unavailable: true }, { status, headers });
  if (!/^[a-f0-9]{64}$/.test(ref)) return error(400);
  let snippets = cache.get(ref)?.value;
  if (!snippets) {
    // A restart or another server may handle the expansion. Share one read
    // across simultaneous misses. Never launch a new grading job here.
    try {
      const entries = await singleFlight(pending, 'bench', load);
      const hit = entries.find(r => Array.isArray(r.guidance_snippets) &&
        r.guidance_snippets.length && reference(r, r.guidance_snippets) === ref);
      if (!hit) return error(404);
      snippets = hit.guidance_snippets as string[];
      cache.set(ref, snippets);
    } catch { return error(503); }
  }
  return Response.json({ ref, snippets }, { headers });
}
