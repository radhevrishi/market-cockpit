export type Fact = { t: string; n: string; [key: string]: unknown };
export function numberOf(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}
export function emaStatus(price: unknown, level: unknown) {
  if (!numberOf(price) || !numberOf(level) || price <= 0 || level <= 0)
    return null;
  return {
    side: price > level ? 'Above' : price < level ? 'Below' : 'At',
    gap: ((price - level) * 100) / level,
  };
}
export function normalizeAnswer(s: string) {
  return s
    .replace(/&#x20;|&nbsp;/gi, ' ')
    .replace(/\\([*.[\]()&])/g, '$1')
    .replace(/\[\[([A-Z0-9.&_-]+)\]\]\(https?:\/\/[^\s)]+\)/g, '[$1]')
    .replace(
      /\[([^\]\n]+)\]\(\[(https?:\/\/[^\]\s]+)\]\(https?:\/\/[^\s)]+\)\)/g,
      '[$1]($2)',
    )
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .trim();
}
export type Block = { ticker?: string; lines: string[] };
export function blocks(answer: string, facts: Fact[]) {
  const allowed = new Set(facts.map((f) => f.t)),
    seen = new Set<string>();
  const result: Block[] = [];
  for (const raw of normalizeAnswer(answer).split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const start = line.match(
      /^(?:(?:\d+[.)]|[-•*])\s*)?\[([A-Z0-9.&_-]+)\](?:\s*[:—–-])?\s*/,
    );
    if (start && allowed.has(start[1]) && !seen.has(start[1])) {
      result.push({ ticker: start[1], lines: [line.slice(start[0].length)] });
      seen.add(start[1]);
      continue;
    }
    if (
      !result.length ||
      /^(?:coverage|limits|summary|conclusion|other names|overall)\b/i.test(
        line,
      )
    )
      result.push({ lines: [] });
    result[result.length - 1].lines.push(line);
  }
  return result;
}
export function sourceName(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' || u.protocol === 'http:')
      return (
        u.hostname.replace(/^www\./, '') +
        (u.hash.match(/^#page=(\d+)$/) ? ' · p. ' + u.hash.slice(6) : '')
      );
  } catch {}
  return '';
}
