import { exchangePdf } from './call-evidence';
import { parsePdfIsolated } from './pdf-parse-isolated';
import { exchangeProxyFor } from './pdf-text-extractor';

const MAX_BYTES = 10_000_000;
const MAX_CHARS = 500_000;

// The standard PDF cache contains flattened, shortened text. It cannot
// establish the ends of speakers' turns or the last questions on a call.
async function download(url: string, agent: string): Promise<Buffer | undefined> {
  const res = await fetch(url, {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12_000),
    headers: { Accept: 'application/pdf', 'User-Agent': agent },
  });
  const reader = res.body?.getReader();
  if (!reader) return;
  try {
    if (res.status !== 200 || res.redirected || Number(res.headers.get('content-length')) > MAX_BYTES) return;
    const blocks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) return;
      blocks.push(value);
    }
    const bytes = Buffer.concat(blocks, size);
    if (bytes.subarray(0, 5).toString('ascii') === '%PDF-') return bytes;
  } finally { await reader.cancel().catch(() => {}); }
  return undefined;
}

export function callPdfText(text: string, pages: number): string | undefined {
  if (!pages || text.length > MAX_CHARS || text.trim().length < 1000 ||
      !/\b(?:moderator|operator|analyst|questions?|transcripts?|prepared remarks|earnings call)\b/i.test(text)) return;
  // pdf-parse prefixes every rendered page with two newlines. When the count
  // is ambiguous keep the lines intact and never invent a page number.
  const parts = text.split('\n\n');
  return parts[0] === '' && parts.length === pages + 1 ? parts.slice(1).join('\f') : text;
}

export async function readCallPdf(url: string): Promise<string | undefined> {
  if (!exchangePdf(url)) return;
  const sec = new URL(url).hostname === 'www.sec.gov';
  const agent = sec ? process.env.SEC_USER_AGENT : 'Mozilla/5.0 (compatible; MarketCockpit/1.0)';
  if (!agent) return;
  try {
    let bytes = await download(url, agent).catch(() => undefined);
    const proxy = !bytes && exchangeProxyFor(url);
    if (proxy && proxy.startsWith('https://')) bytes = await download(proxy, agent);
    if (!bytes) return;
    const result = await parsePdfIsolated(bytes, { timeoutMs: 16_000 });
    if ('text' in result) return callPdfText(result.text, result.pages);
  } catch { /* unreadable sources remain eligible for a later retry */ }
  return undefined;
}
