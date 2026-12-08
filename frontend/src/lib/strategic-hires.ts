// zzz1354 — Strategic Hires from the company's own NSE appointment filings (filing_archive, kind MGMT "Appointment").
// The live news + 200-filing feed the page used held almost no appointments and no prior-employer text, so the page showed one
// row. Here: every senior appointment on file (CEO / CFO / COO / MD / chief … / president / business head), its attachment read
// once (kept 180 days) to find where the person comes from, and the tier-1 employer check from lib/thewrap-detectors.
// Pure parts are exported for tests; the server part is in strategic-hires-server.ts.

import { detectStrategicHire } from './thewrap-detectors';

export const SENIOR_ROLE_RE = /\b(?:chief\s+[a-z&]+(?:\s+[a-z&]+)?\s+officer|chief\s+executive|managing\s+director|joint\s+managing\s+director|whole[- ]?time\s+director|executive\s+director|president|business\s+head|head\s+of\s+[a-z]+|c\.?e\.?o|c\.?f\.?o|c\.?o\.?o|c\.?t\.?o|c\.?h\.?r\.?o|c\.?b\.?o|c\.?i\.?o)\b/i;

const ROLE_NAMES: Array<[RegExp, string]> = [
  [/\bjoint\s+managing\s+director\b/i, 'Joint MD'],
  [/\bmanaging\s+director\b|\bm\.?d\.?\s*(?:&|and)\s*c\.?e\.?o\b/i, 'Managing Director'],
  [/\bchief\s+executive(?:\s+officer)?\b|\bc\.?e\.?o\b/i, 'CEO'],
  [/\bchief\s+financial\s+officer\b|\bc\.?f\.?o\b/i, 'CFO'],
  [/\bchief\s+operating\s+officer\b|\bc\.?o\.?o\b/i, 'COO'],
  [/\bchief\s+technology\s+officer\b|\bc\.?t\.?o\b/i, 'CTO'],
  [/\bchief\s+(?:human\s+resources?|people)\s+officer\b|\bc\.?h\.?r\.?o\b/i, 'CHRO'],
  [/\bchief\s+business\s+officer\b|\bc\.?b\.?o\b/i, 'CBO'],
  [/\bchief\s+information\s+officer\b|\bc\.?i\.?o\b/i, 'CIO'],
  [/\bchief\s+([a-z&]+(?:\s+[a-z&]+)?)\s+officer\b/i, 'Chief officer'],
  [/\bwhole[- ]?time\s+director\b/i, 'Whole-time Director'],
  [/\bexecutive\s+director\b/i, 'Executive Director'],
  [/\bpresident\b/i, 'President'],
  [/\bbusiness\s+head\b|\bhead\s+of\s+[a-z]+/i, 'Business head'],
];
/** The most senior role named in the text (null = no senior role). Independent / non-executive directors are not hires. */
export function seniorRoleOf(text: string): string | null {
  const t = String(text || '');
  for (const [rx, name] of ROLE_NAMES) {
    const m = t.match(rx);
    if (!m) continue;
    // "independent director" / "non-executive director" alone is a board seat, not an executive hire
    if (name === 'Executive Director' && /non[- ]executive\s+director/i.test(m.input!.slice(Math.max(0, m.index! - 5), m.index! + 25))) continue;
    if (name === 'Chief officer') return `Chief ${m[1].replace(/\b\w/g, (c) => c.toUpperCase())} Officer`;
    return name;
  }
  return null;
}

/** An appointment (not a resignation / cessation / re-designation only). */
export function isAppointment(text: string): boolean {
  const t = String(text || '');
  if (!/\bappoint(?:ed|ment)\b|\bjoin(?:s|ed|ing)\b|\belevat(?:ed|ion)\b|\bdesignat(?:ed|ion)\b/i.test(t)) return false;
  if (/\bre-?appoint/i.test(t) && !/\bappoint(?:ed|ment)\s+of\b(?![^.]{0,40}re-?appoint)/i.test(t)) return false;
  return true;
}

const ORG_END = /(?:Limited|Ltd\.?|Inc\.?|Corporation|Corp\.?|Bank|Group|LLP|LLC|plc|PLC|Industries|Technologies|Services|Consulting|Capital|Partners|& Co\.?|AG|GmbH|SA|NV|Pvt\.?)/;
const FROM_RE = new RegExp(String.raw`(?:previously|earlier|prior to (?:this|joining)[^.,]{0,40},?|before joining[^.,]{0,40},?|his last (?:assignment|role|position) was|her last (?:assignment|role|position) was|(?:he|she) (?:was|has been|served|worked)(?: as [^.]{0,60}?)?)\s*(?:associated |working |employed )?(?:with|at|in)\s+(?:M\/s\.?\s+)?((?:[A-Z][\w&.\-']*\s+){0,6}` + ORG_END.source + ')', 'g');
/** Where the person comes from, as the filing words it (first company-like name after "previously with" etc.). */
export function priorEmployerOf(text: string, ownCompany?: string | null): string | null {
  const t = String(text || '').replace(/\s+/g, ' ');
  const own = String(ownCompany || '').toLowerCase().replace(/\b(?:limited|ltd\.?)\b/g, '').trim();
  for (const m of t.matchAll(FROM_RE)) {
    const name = m[1].trim().replace(/[.,]$/, '');
    if (name.length < 3) continue;
    if (own && name.toLowerCase().includes(own.split(' ')[0] || '~')) continue;   // a promotion inside the company
    return name.slice(0, 80);
  }
  return null;
}

/** The person's name from "Appointment of Mr. X as …" / "Mr. X has been appointed". */
export function personOf(text: string): string | null {
  const t = String(text || '').replace(/\s+/g, ' ');
  const m = t.match(/\b(?:Mr|Ms|Mrs|Dr|Shri|Smt)\.?\s+([A-Z][A-Za-z.]+(?:\s+[A-Z][A-Za-z.]+){0,3})/);
  return m ? `${m[0].split(/\s+/)[0].replace(/\.$/, '')}. ${m[1]}`.replace(/\.\./g, '.').slice(0, 60) : null;
}

export interface HireRow {
  symbol: string; at: string; title: string; text: string | null; url: string | null;
  role: string; person: string | null; from: string | null; tier1: string | null; pdfRead: boolean;
}
/** One archive row (+ its attachment text when read) → a hire, or null when it is not a senior appointment. */
export function hireOf(r: { symbol: string; at: string; title: string; text: string | null; url: string | null }, pdf: string | null, company?: string | null): HireRow | null {
  const head = `${r.title || ''}. ${r.text || ''}`;
  const all = `${head} ${pdf || ''}`;
  if (!isAppointment(all)) return null;
  // the role is read from the filing line first (the attachment can name many roles in passing)
  const role = seniorRoleOf(r.text || '') || seniorRoleOf((pdf || '').slice(0, 3000));
  if (!role) return null;
  const sig = detectStrategicHire(all);
  return {
    symbol: r.symbol, at: r.at, title: r.title, text: r.text, url: r.url, role,
    person: personOf(r.text || '') || personOf((pdf || '').slice(0, 3000)),
    from: priorEmployerOf(pdf || r.text || '', company),
    tier1: sig ? String(sig.meta?.employer ?? '') || null : null,
    pdfRead: !!pdf,
  };
}
