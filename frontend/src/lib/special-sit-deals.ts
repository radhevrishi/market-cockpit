// zzz1441 — the deal table of Special Situations (pure). The page showed 21 of 23 US takeover offers without a ticker, an offer price or
// the gap to today's price, although the filing sentence that states the price was already stored. Rules:
//   offer      the per-share amount the filing or the announcement states; a par value is never an offer; two amounts that disagree = none
//   before     the close before the news: the largest one-day jump of 8%+ up to the first filing marks the news day, else the day before the filing
//   gap        offer ÷ price now − 1 (what a holder gains if the deal completes at this price, before costs and tax)
//   if it fails  price before the news ÷ price now − 1 (an assumption: the share goes back to where it was)
//   priced-in odds  (price now − before) ÷ (offer − before): the chance of completion at which today's price is fair. Not a forecast.
// An offer for only part of the shares gets no odds: not every share that is offered will be bought.

export type DealState = 'OPEN' | 'CLOSED' | 'ENDED' | 'UNKNOWN';
export interface DealBar { d: string; c: number }

const PAR_RE = /par value|nominal value|stated value|dividend|earnings per|FFO|EPS|exercise price|conversion price/i;
/** Preferred-share terms and depositary fees: amounts per share that are not the offer. */
const NOT_OFFER_RE = /per annum|one-twelfth|liquidation preference|option payments?|\b(?:depositary|cancellation|processing) fees?\b|\bfees? (?:of|equal|up)\b|\bwithheld\b/i;
const AMT = '(?:US\\s?)?\\$\\s?(\\d{1,4}(?:,\\d{3})*(?:\\.\\d+)?)';
const UNIT = '(?:(?:net|in cash|cash)[ ,]+)?(?:per|for each|a|\\/)\\s+(?:outstanding\\s+)?(?:(?:class [ab]|common|ordinary|company|american depositary|equity|public|target)\\s+){0,3}(?:share|ads|unit)';

export interface OfferRead { price: number; sentence: string; votes: number }
/** The per-share offer in a filing text. In a long text the amount named most often near offer words; a tie between two amounts = null. */
export function offerFromText(text: string | null | undefined): OfferRead | null {
  const t = String(text || '').replace(/\s+/g, ' ');
  if (!t) return null;
  const re = new RegExp(`${AMT}\\s*(?:\\([^)]{0,40}\\)\\s*)?${UNIT}|(?:purchase price|offer price|price)\\s+(?:of|equal to)\\s+${AMT}(?![\\d.,]*\\d|\\s*(?:million|billion|thousand|[bm]n?\\b))`, 'gi');
  const votes = new Map<number, { n: number; s: string }>();
  for (const m of t.matchAll(re)) {
    const at = m.index || 0;
    const v = Number((m[1] || m[2]).replace(/,/g, ''));
    if (!(v > 0) || (m[2] && v > 2_000)) continue;   // "purchase price of $35,000,000" is the whole deal, not a share
    const before = t.slice(Math.max(0, at - 70), at), after = t.slice(at + m[0].length, at + m[0].length + 60);
    if (/(?:par|stated|nominal) value(?: of)?\s*$/i.test(before) || !m[2] && PAR_RE.test(before.slice(-32)) && !/(?:offer|purchase|tender) price(?: equal)?(?: of| to)?\s*$/i.test(before) || /^\s*,?\s*par value/i.test(after)) continue;
    const near = t.slice(Math.max(0, at - 220), at + m[0].length + 120);
    if (!/\boffer|tender|merger|acquir|right to receive|purchase|will receive|consideration|buy\b/i.test(near)) continue;
    if (NOT_OFFER_RE.test(t.slice(Math.max(0, at - 160), at + m[0].length + 80))) continue;   // preferred-share terms, depositary fees
    if (/closing (?:sale |share |stock )?price|premium (?:of|to)|trading (?:price|day)|high and low|fair value|range of|net asset value|\bNAV\b/i.test(before)) continue;
    const e = votes.get(v) || { n: 0, s: '' };
    e.n += /in cash|net in cash|right to receive|offer to purchase|purchase price/i.test(near) ? 2 : 1;
    if (!e.s) e.s = t.slice(Math.max(0, at - 120), at + m[0].length + 60).trim();
    votes.set(v, e);
  }
  // one offer stated for the ordinary share and for the American depositary share: the US-listed security is the ADS
  if (/\b(?:american depositary share|ADS)\b/i.test(t)) {
    for (const ads of t.matchAll(new RegExp(`${AMT}\\s*(?:\\([^)]{0,40}\\)\\s*)?(?:per|for each)\\s+(?:American Depositary Share|ADS)\\b`, 'gi'))) {
      const v = Number(ads[1].replace(/,/g, '')), at = ads.index || 0;
      if (!(v > 0) || NOT_OFFER_RE.test(t.slice(Math.max(0, at - 160), at + ads[0].length + 80))) continue;
      return { price: v, sentence: t.slice(Math.max(0, at - 120), at + ads[0].length + 40).trim(), votes: votes.get(v)?.n || 1 };
    }
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1].n - a[1].n);
  if (!ranked.length) return null;
  if (ranked.length > 1 && ranked[1][1].n === ranked[0][1].n) return null;
  return { price: ranked[0][0], sentence: ranked[0][1].s, votes: ranked[0][1].n };
}

/** A per-share offer lies in the range the share has traded in: 0.3 to 4 times the price now or before the news. Anything else was misread. */
export function plausibleOffer(offer: number | null, now: number | null, before: number | null): boolean {
  if (offer == null) return false;
  const refs = [now, before].filter((x): x is number => x != null && x > 0);
  return !refs.length || refs.some((x) => offer / x >= 0.3 && offer / x <= 4);
}
/** An end date more than 200 days after the filing is the deadline of the contract, not of the offer. */
export const plausibleExpiry = (expiry: string | null, filed: string): string | null => (expiry && Date.parse(expiry) - Date.parse(filed) <= 200 * 86_400_000 ? expiry : null);

/** An offer for a part of the shares ("up to 1,975,000 shares"). */
export function isPartialOffer(text: string | null | undefined): boolean {
  const t = String(text || '').replace(/\s+/g, ' ').slice(0, 12_000);
  if (/\ball (?:of the )?(?:issued and )?(?:outstanding )?(?:shares|american depositary)/i.test(t.slice(0, 3_000))) return false;
  return /\b(?:purchase|acquire|buy)[^.]{0,40}\bup to\s+(?:an aggregate of\s+)?[\d,]{5,}\b[^.]{0,40}\bshares|\bfor cash up to\s+[\d,]{5,}/i.test(t);
}

/** What the newest amendment says about the deal. */
export function stateFromText(text: string | null | undefined): DealState | null {
  const t = String(text || '').replace(/\s+/g, ' ').slice(0, 60_000);
  if (/\b(?:terminated the (?:offer|merger agreement)|offer (?:has been|was) (?:terminated|withdrawn)|(?:withdrew|withdrawn) the offer|mutual(?:ly)? (?:agreed to )?terminat(?:e|ed|ion))/i.test(t)) return 'ENDED';
  if (/\b(?:accepted for payment (?:all|and)|has accepted for payment|completed the (?:cash )?(?:tender offer|merger|acquisition)|consummated the merger|merger (?:was|became) (?:completed|consummated|effective)|ceased to be (?:publicly )?(?:listed|traded))/i.test(t)) return 'CLOSED';
  // zzz1444 — "…(the “Tender Offer”), which expired at one minute after midnight": over. "Waiting period expired" is a step, not the end
  if (/\b(?:tender )?offer[”"’)\s,]{0,6}(?:which\s+)?(?:has\s+)?expired\s+(?:at|on|as)\b/i.test(t)) return 'CLOSED';
  return null;
}
/** An offer for part of the shares, no end date found, first filed over 60 days ago: such offers run about a month, so it is probably over. */
export const staleOffer = (a: { partial: boolean; expiry: string | null; filed: string; today: string }): boolean =>
  a.partial && !a.expiry && Date.parse(a.today) - Date.parse(a.filed) > 60 * 86_400_000;

const MON: Record<string, number> = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
/** The date the offer ends, as the filing states it (the latest date in an "expire" / "extended until" sentence). */
export function expiryFromText(text: string | null | undefined): string | null {
  const t = String(text || '').replace(/\s+/g, ' ');
  let out: string | null = null;
  for (const m of t.matchAll(/\b(?:expir\w+|extended (?:the offer )?(?:until|to)|withdrawal rights)\b[^.]{0,220}?\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(20\d{2})/gi)) {
    const d = new Date(Date.UTC(+m[3], MON[m[1].toLowerCase()], +m[2])).toISOString().slice(0, 10);
    if (!out || d > out) out = d;
  }
  return out;
}

/** The close before the news. `first` = day of the first filing we hold. */
export function undisturbed(bars: readonly DealBar[], first: string): { price: number; day: string; jumpPct: number | null } | null {
  let end = -1;
  for (let i = 0; i < bars.length; i++) if (bars[i].d <= first) end = i;
  if (end < 1) return null;
  const last = Math.min(bars.length - 1, end + 2), from = Math.max(1, end - 45);
  let bi = -1, bj = 0;
  for (let i = from; i <= last; i++) { const j = bars[i].c / bars[i - 1].c - 1; if (j > bj) { bj = j; bi = i; } }
  if (bi > 0 && bj >= 0.08) return { price: bars[bi - 1].c, day: bars[bi - 1].d, jumpPct: Math.round(bj * 1000) / 10 };
  const k = bars[end].d === first ? end - 1 : end;
  return { price: bars[k].c, day: bars[k].d, jumpPct: null };
}

export interface DealMaths { gapPct: number | null; failPct: number | null; oddsPct: number | null; yearlyPct: number | null; read: string }
const r1 = (x: number) => Math.round(x * 10) / 10;
export function dealMaths(a: { offer: number | null; now: number | null; before: number | null; expiry: string | null; partial: boolean; today: string; state: DealState }): DealMaths {
  const none: DealMaths = { gapPct: null, failPct: null, oddsPct: null, yearlyPct: null, read: '' };
  if (a.state === 'CLOSED') return { ...none, read: 'Completed: nothing left to earn' };
  if (a.state === 'ENDED') return { ...none, read: 'Deal called off' };
  if (a.offer == null || a.now == null) return { ...none, read: a.offer == null ? 'Offer price not found in the filing' : 'No current price' };
  const gap = (a.offer / a.now - 1) * 100;
  const fail = a.before != null ? (a.before / a.now - 1) * 100 : null;
  // the offer must lie clearly above the old price, else the "odds" are noise
  const odds = !a.partial && a.before != null && a.offer > a.before * 1.1 ? Math.max(0, Math.min(100, ((a.now - a.before) / (a.offer - a.before)) * 100)) : null;
  const days = a.expiry ? Math.round((Date.parse(a.expiry) - Date.parse(a.today)) / 86_400_000) : null;
  const yearly = days != null && days >= 14 && gap > 0 ? gap * (365 / days) : null;   // under two weeks a yearly rate says nothing
  const read = a.partial ? 'Only part of the shares will be bought: the gap counts for the accepted part only'
    : gap < -25 ? 'Trades far above this offer: something else is moving the share, read the filing'
      : gap < -0.5 ? 'Trades above the offer: the market expects a higher bid'
      : gap <= 1.5 ? 'Almost nothing left: the market treats it as done'
        : fail != null && -fail > gap * 8 ? 'Little to gain, a lot to lose if it fails'
          : odds == null && gap > 1.5 ? 'The share had already risen before this filing, so the odds cannot be read'
          : odds != null && odds < 60 ? 'The market has real doubts: read why before anything else'
            : 'A normal gap for a deal still open';
  return { gapPct: r1(gap), failPct: fail == null ? null : r1(fail), oddsPct: odds == null ? null : Math.round(odds), yearlyPct: yearly == null ? null : r1(yearly), read };
}

export interface DealRow {
  id: string; market: 'US' | 'IN'; ticker: string | null; name: string; kind: string; buyer: string | null;
  offer: number | null; offerSource: 'filing' | 'sentence' | null; quote: string | null; url: string | null; filed: string; partial: boolean;
  now: number | null; nowAt: string | null; before: number | null; beforeAt: string | null; expiry: string | null; state: DealState; mcapM: number | null; large: boolean | null;
  maths: DealMaths;
}
const ORDER: Record<DealState, number> = { OPEN: 0, UNKNOWN: 1, ENDED: 2, CLOSED: 3 };
/** Open deals with a full calculation first, widest gap first (partial offers after full ones). */
export function sortDeals(rows: DealRow[]): DealRow[] {
  const k = (r: DealRow) => ORDER[r.state] * 10 + (r.maths.gapPct == null ? 5 : r.partial ? 2 : 0);
  return [...rows].sort((a, b) => k(a) - k(b) || (b.maths.gapPct ?? -99) - (a.maths.gapPct ?? -99) || (a.filed < b.filed ? 1 : -1));
}

/** Company name words for matching a news headline to a listed company. */
export function targetFromSentence(text: string | null | undefined): string | null {
  const t = String(text || '').replace(/\s+/g, ' ');
  const N = "([A-Z][\\w.&'’-]*(?:\\s+(?:of\\s+)?[A-Z][\\w.&'’-]*){0,4})";
  const pats = [`outstanding (?:shares|common stock) of ${N}`, `^${N} to be acquired by`, `(?:will acquire|to acquire|to buy|acquires|buys)\\s+(?:[a-z]+(?:maker|er|or|ist)?\\s+){0,3}${N}`, `deal for ${N}`];
  for (const p of pats) { const m = t.match(new RegExp(p)); if (m) return m[1].replace(/\s+(?:in|for|at|by|all).*$/i, '').trim(); }
  return null;
}
const SUFFIX = /\b(?:incorporated|inc|corporation|corp|company|co|limited|ltd|plc|holdings?|group|the|llc|lp|nv|sa|ab|publ|global|common stock|class [ab])\b/g;
export const dealNameKey = (s: string): string => String(s || '').toLowerCase().replace(/\.com\b/g, 'com').replace(/[^a-z0-9 ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
