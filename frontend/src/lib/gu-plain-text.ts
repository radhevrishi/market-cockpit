// zzz1448 — Guidance Upgrades shows figures without words about where they came from.
// The owner asked: no source, no "worked out by us" / "stated by the company", no "model estimate · fixed shares".
// Only the DISPLAY changes. The scores still count a growth we worked out for less than one the company gave.
const ORIGIN = [
  /\s*\((?:derived|implied|worked out|model estimate|guidance-based)\b[^()]*(?:\([^()]*\)[^()]*)*\)/gi,
  /\s*[·—–-]\s*growth not (?:worked out|established|stated)[^·]*/gi,
  /\s*[·—–-]\s*(?:worked out|calculated|derived|implied)\b[^·]*/gi,
  /\s*[·—–-]\s*(?:stated by (?:the )?company|company[- ]stated|company stated|media-reported claim|secondary source|contradicted by)\b[^·]*/gi,
  /\s*\(?(?:company[- ]stated|stated by (?:the )?company|not a stated target)\)?/gi,
  /,?\s*worked out (?:by us )?from [^·.;)]*/gi,
];
/** A guidance line without the words about its origin. Figures, periods and "vs FY26 actual" stay. */
export function plainGuide(text: string | null | undefined): string {
  let t = String(text ?? '');
  for (const re of ORIGIN) t = t.replace(re, '');
  return t.replace(/\s{2,}/g, ' ').replace(/^[\s·—–]+|[\s·—–]+$/g, '').trim();
}
/** Review reasons that speak only about where a figure was found; the figure itself has no known fault. */
const SOURCE_ONLY = /source|company'?s? (?:own )?document|company filing|media|verif|checked against|manual check/i;
export function figureReasons(reasons: ReadonlyArray<string>): string[] { return reasons.filter((r) => !SOURCE_ONLY.test(r)); }
/** Short warning kept on purpose: this guidance has not been confirmed yet, so it must not look like a settled figure. */
export const NOT_CONFIRMED = 'not confirmed yet';
/** "guidance raised on 2026-12-16 in Company earnings release (SEC 8-K exhibit); driver not stated in the release" → "guidance raised on 2026-12-16; no reason given" */
export function plainWhy(text: string | null | undefined): string {
  return String(text ?? '')
    .replace(/(\d{4}-\d{2}-\d{2}) in [^;]*;\s*driver not stated in the release/gi, '$1; no reason given')
    .replace(/driver not stated in the release/gi, 'no reason given')
    .replace(/^The source ties no/i, 'There is no').replace(/ to the guided /i, ' tied to the guided ')
    .replace(/\s{2,}/g, ' ').trim();
}
