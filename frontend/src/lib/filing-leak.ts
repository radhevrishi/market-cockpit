// zzz1368 — ONE guard for "another company's filing filed under this company". In Dec 2026 NSE's per-company announcement list
// returned the whole exchange, and Larsen & Toubro's 1 Dec order filing ("Larsen & Toubro Limited has informed the Exchange about
// Bagging/Receiving of orders/contracts") was stored as the own event of 100+ companies (Transformational Gainers, the app's
// archives, Command Center → Events). Every reader and writer of a filing line asks this before using it. Pure.
const INFORMED_RE = /^\s*(.{2,120}?)\s+has\s+(?:informed|intimated|submitted|announced)\s+(?:to\s+)?the\s+exchanges?\b/i;
const STOP = /\b(?:limited|ltd|pvt|private|the|india|co|company|corp(?:oration)?|inc|industries|and|of)\b/g;
const decode = (s: string) => s.replace(/&amp;/gi, '&').replace(/&#0?39;|&apos;/gi, "'").replace(/&quot;/gi, '"');
export const coNorm = (s: string) => decode(String(s || '')).toLowerCase().replace(/&/g, ' and ').replace(STOP, ' ').replace(/[^a-z0-9]+/g, '');
const initials = (s: string) => decode(String(s || '')).toLowerCase().replace(/&/g, ' ').replace(STOP, ' ').split(/[^a-z0-9]+/).filter(Boolean).map((w) => w[0]).join('');

/** The company a filing line says filed it ("X has informed the Exchange …"), or null when the line does not say. */
export function filerNamed(text: string | null | undefined): string | null {
  const m = INFORMED_RE.exec(decode(String(text || '')));
  return m ? m[1].trim() : null;
}

/** True when the line names a DIFFERENT company as the filer. Unknown own name → compares with the ticker (prefix / initials). */
export function namesOtherCompany(text: string | null | undefined, company: string | null | undefined, ticker: string | null | undefined): boolean {
  const named = filerNamed(text);
  if (!named) return false;
  const who = coNorm(named), me = coNorm(company || ''), tk = String(ticker || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!who) return false;
  if (me && (who === me || who.includes(me) || me.includes(who))) return false;
  if (tk && (who === tk || who.startsWith(tk) || tk.startsWith(who.slice(0, Math.max(4, Math.min(who.length, tk.length)))) || initials(named) === tk)) return false;
  // no own name known and the ticker is an abbreviation we cannot match: only call it foreign when the names share nothing at all
  if (!me) return tk.length >= 3 && !who.includes(tk.slice(0, 3)) && initials(named).slice(0, 2) !== tk.slice(0, 2);
  return true;
}

/** Filters a list of events (any shape with title / detail / headline / quote text) down to this company's own. */
export function dropOtherCompany<T extends Record<string, any>>(events: readonly T[], company: string | null | undefined, ticker: string): { kept: T[]; dropped: T[] } {
  const kept: T[] = [], dropped: T[] = [];
  for (const e of events) {
    const texts = [e.title, e.detail, e.headline, e.quote, e.whatChanged];
    (texts.some((t) => typeof t === 'string' && namesOtherCompany(t, company, ticker)) ? dropped : kept).push(e);
  }
  return { kept, dropped };
}
