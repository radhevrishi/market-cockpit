// zzz1442 — US CARDS THAT WERE NEVER BROUGHT UP TO DATE (pure part).
//
// (1) A card graded from the press release says "prelim · 10-Q pending". Stored sessions are never graded again, so the card stayed
//     preliminary for weeks after the 10-Q (Everpure stayed STRONG although the full report grades MIXED). The job in
//     us-final-grades-server grades those names again and the newer card replaces the old one wherever it is served.
// (2) A company with listed notes or preferred shares can arrive under that symbol (MBINN $18 instead of MBIN $43): price, chart
//     and market value were those of the note. Such a card is graded again under the common share.
export type UsRow = { ticker?: string; company?: string; tier?: string; filing_date?: string; period_end?: string; prelim?: boolean; caveat_tags?: string[]; [k: string]: any };
export type Finals = Record<string, UsRow>;

export const PRELIM_TAG = 'prelim · 10-Q pending';
export const RELEASE_ONLY_TAG = "press-release figures · SEC's data file has no newer quarter yet";
const DAY = 86_400_000;
const days = (a?: string, b?: string) => Math.abs(Date.parse(String(a)) - Date.parse(String(b))) / DAY;
const word = (s?: string) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/)[0] || '';
export const finalKey = (r: UsRow) => `${r.ticker}|${r.filing_date}`;

/** The common share for a note / preferred symbol: the longest listed symbol it starts with, one or two letters shorter, same company. */
export function commonTicker(ticker: string | null | undefined, company: string | null | undefined, listed: Map<string, string>): string | null {
  const t = String(ticker || '').toUpperCase();
  if (t.length !== 5 || !listed.size || listed.has(t)) return null;   // US notes and preferreds carry a fifth letter
  for (const n of [4, 3]) {
    const name = listed.get(t.slice(0, n));
    if (name && word(name).length >= 3 && word(name) === word(company || '')) return t.slice(0, n);
  }
  return null;
}

/** Preliminary cards old enough for the 10-Q to be out (and young enough to matter). */
export function wantsFinal(r: UsRow, today: string): boolean {
  if (!r?.ticker || !r.filing_date || !r.prelim) return false;
  const age = (Date.parse(today) - Date.parse(r.filing_date)) / DAY;
  return age >= 3 && age <= 120;
}

/** The new card for an old one, or null when it is still preliminary or belongs to another result. */
export function finalCard(old: UsRow, fresh: UsRow | null | undefined): UsRow | null {
  if (!fresh?.tier || fresh.prelim || !fresh.period_end || !old.period_end) return null;
  if (days(fresh.period_end, old.period_end) > 20) return null;
  return { ...fresh, filing_date: old.filing_date, ...(old.seen_date ? { seen_date: old.seen_date } : {}), final_of: { ticker: old.ticker, tier: old.tier, prelim: !!old.prelim } };
}

/** Replaces cards by their newer version; `days` / `bench` rows alike. Returns the same array when nothing applies. */
export function applyFinals(rows: UsRow[], finals: Finals, today: string): UsRow[] {
  let hit = false;
  const have = new Set(rows.map((r) => String(r?.ticker)));
  const out: UsRow[] = [];
  for (const r of rows) {
    const f = r && finals[finalKey(r)];
    if (f && (r.prelim || f.ticker !== r.ticker)) {
      hit = true;
      if (f.ticker !== r.ticker && have.has(String(f.ticker))) continue;   // the common share has its own card already
      out.push({ ...f, ...(r.seen_date ? { seen_date: r.seen_date } : {}) });
    } else if (r?.prelim && r.filing_date && days(today, r.filing_date) > 50 && r.caveat_tags?.includes(PRELIM_TAG)) {
      hit = true;
      out.push({ ...r, caveat_tags: r.caveat_tags.map((c) => (c === PRELIM_TAG ? RELEASE_ONLY_TAG : c)) });
    } else out.push(r);
  }
  return hit ? out : rows;
}

/** A graded day with its newer cards, put into the right tier. */
export function applyFinalsToDay(payload: any, finals: Finals, today: string): any {
  if (!payload?.by_tier) return payload;
  const all = (Object.values(payload.by_tier) as UsRow[][]).flat();
  const next = applyFinals(all, finals, today);
  if (next === all) return payload;
  const by: Record<string, UsRow[]> = { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] };
  for (const r of next) (by[String(r.tier)] || by.MIXED).push(r);
  return { ...payload, by_tier: by };
}
