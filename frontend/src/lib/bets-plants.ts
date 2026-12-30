// zzz1506 — the plant projects of a listed company for the Bets page: the same plant told twice is one project, and how full the plants are, in the
// company's own words. Pure. Asked by the owner on 30 Dec 2026 ("any other bugs also fix": NGL showed one plant as two, with six empty fields each).
import type { Plant } from './bets';
import type { Raw } from './bets-catalyst';

const RANK = ['Announced', 'Board approved', 'Land bought', 'Under construction', 'Commissioned', 'Ramping'];
const rank = (s: string) => { const i = RANK.findIndex((x) => s.toLowerCase().startsWith(x.toLowerCase())); return i < 0 ? 0 : i; };
const bare = (p: Plant) => !p.product && !p.amount && !p.size && !p.due && p.use == null;
/** A record that names no product, amount, size or date cannot be a second project of its own: it is the same plant told again when the stage did not go
 *  backwards within half a year. The date of a finished plant is the first one: the later paper only repeats it. */
export function mergePlants(list: readonly Plant[]): Plant[] {
  const out: Plant[] = [], day = (p: Plant) => Date.parse(p.date);
  for (const p of [...list].sort((a, b) => day(a) - day(b))) {
    const i = out.findIndex((o) => (bare(o) || bare(p)) && Math.abs(day(p) - day(o)) <= 183 * 864e5 && rank(p.stage) >= rank(o.stage));
    if (i < 0) { out.push(p); continue; }
    const o = out[i], keep = bare(p) && rank(p.stage) === rank(o.stage) ? o : { ...p, delays: Math.max(o.delays, p.delays) };
    out[i] = bare(p) && !bare(o) ? { ...o, stage: p.stage, date: rank(p.stage) > rank(o.stage) ? p.date : o.date, delays: Math.max(o.delays, p.delays) } : keep;
  }
  return out.sort((a, b) => day(b) - day(a));
}

const USE = /\b(?:capacity )?utili[sz](?:ation|ed|ing)\b/i, PCT = /\d{1,3}(?:\.\d+)?(?: ?%)?(?: ?(?:-|–|to) ?\d{1,3}(?:\.\d+)?)? ?(?:%|per ?cent)/i;
const NOT = /\b(?:tax|credit|limits?|working capital|proceeds|fund|bank|IPO|QIP|loan|line|MAT|industry|bed|occupancy|cash|loss(?:es)?|resource|industries|India['’]s|issue|asset utili[sz]ation|vehicle|fleet|assum(?:e|es|ing)|aim|(?:increase|improvement|growth) of \d+)\b|\bQ[1-4] FY ?\d\d [A-Z][a-z]{2}-/i;
/** the newest sentence of its own papers that states how full its plants are or shall be */
export function utilOf(raw: readonly Raw[]): { t: string; d: string | null; src: string; url: string | null } | null {
  const c = raw.filter((r) => r?.own && r.d && typeof r.text === 'string').flatMap((r) => r.text.replace(/\s+/g, ' ').split(/(?<=[a-z)%\d]{2}[.?!])\s+(?=[A-Z])/).map((t) => ({ t: t.trim(), d: r.d, src: r.src, url: r.url })))
    .filter((x) => { const u = x.t.search(USE); if (u < 0 || x.t.length < 30 || x.t.length > 260 || x.t.endsWith('?') || NOT.test(x.t) || (x.t.match(/\d[\d,.]*/g) ?? []).length > 6) return false; return PCT.test(x.t.slice(Math.max(0, u - 70), u + 90)); });
  return c.sort((a, b) => b.d!.localeCompare(a.d!) || a.t.length - b.t.length)[0] ?? null;
}
