// zzz1368 — Home "In play" news (pure): the same feed the legacy in-play list used (/api/v1/news), made useful:
//   • only the last 36 hours, no structural theses (they live on Bottlenecks), no sports / exam / lifestyle filler;
//   • the same story from several outlets is ONE row ("+2 more sources");
//   • tickers tagged and the owner's names first (owned > Conviction Beats bench > watchlist), then importance, then time;
//   • generic macro / general news only when it names one of his companies or is marked important;
//   • follows the India / USA / Both switch (global stories show under both).
export type NewsMk = 'IN' | 'US';
export type Mine = 'held' | 'bench' | 'watch' | null;
export interface HomeNews {
  id: string; title: string; url: string | null; source: string | null; at: number; region: string;
  type: string; tone: 'pos' | 'neg' | null; importance: number; tickers: string[]; impact: string | null;
  mine: Mine; mineTickers: string[]; more: string[];
}
const OFF_TOPIC_RX = /\b(?:fifa|world cup|premier league|epl|la liga|champions league|champions trophy|playing xi|kick[- ]?off|how to watch|ipl |bcci|t20 |ranji|cricket\s+(?:match|score|live)|football\s+(?:match|score|live)|bollywood|hollywood|box office|movie review|film review|web series|trailer launch|album launch|concert tour|neet result|jee main|jee advanced|upsc (?:result|prelims|mains)|ssc (?:cgl|chsl|result)|cbse (?:result|class\s+(?:10|12))|icse result|admit card|hall ticket|answer key|merit list|horoscope|astrology|lottery|jackpot|recipe)\b/i;
const STOP = new Set('a an the and or of to in on for with by at as is are was be from its it this that after over into amid says said new share shares stock stocks q1 q2 q3 q4 fy26 fy27 ltd limited inc'.split(' '));
const words = (s: string) => new Set(String(s || '').toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
function jaccard(a: Set<string>, b: Set<string>) { let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.max(1, a.size + b.size - n); }
const decode = (s: string) => String(s || '').replace(/&amp;/gi, '&').replace(/&#0?39;|&apos;/gi, "'").replace(/&quot;/gi, '"').trim();
export const isStructuralNews = (a: any) => !!(a?.is_synthetic || a?.structural_status || a?.feed_layer === 'STRUCTURAL_ALPHA' || a?.feed_type === 'STRUCTURAL_ALPHA' || a?.freshness_layer === 'PERSISTENT_THEME' || /^\[STRUCTURAL/.test(String(a?.title || '')));

export function homeNews(raw: readonly any[], opts: { now: number; show: (m: NewsMk) => boolean; mineOf: (ticker: string) => Mine; maxAgeH?: number; max?: number }): HomeNews[] {
  const maxAge = (opts.maxAgeH ?? 36) * 3600_000;
  const cand: Array<HomeNews & { w: Set<string>; rank: number }> = [];
  for (const a of raw || []) {
    const title = decode(a?.title || a?.headline || '');
    if (!title || isStructuralNews(a)) continue;
    const at = Date.parse(String(a?.published_at || ''));
    if (!Number.isFinite(at) || opts.now - at > maxAge || at - opts.now > 600_000) continue;
    if (OFF_TOPIC_RX.test(`${title} ${a?.summary || ''}`)) continue;
    const region = String(a?.region || 'GLOBAL').toUpperCase();
    if (region === 'IN' && !opts.show('IN')) continue;
    if (region === 'US' && !opts.show('US')) continue;
    const tickers: string[] = [...new Set<string>([a?.primary_ticker, ...(Array.isArray(a?.ticker_symbols) ? a.ticker_symbols : [])].filter(Boolean).map((t: string) => String(t).toUpperCase()))].slice(0, 6);
    const mineTickers = tickers.filter((t) => opts.mineOf(t));
    const order: Mine[] = ['held', 'bench', 'watch'];
    const mine = order.find((k) => mineTickers.some((t) => opts.mineOf(t) === k)) ?? null;
    const type = String(a?.article_type || 'GENERAL').toUpperCase();
    const importance = Number(a?.importance_score) || 0;
    // generic macro / general items: only when they touch his names or are marked important
    if ((type === 'GENERAL' || type === 'MACRO') && !mine && importance < 0.5) continue;
    const dir = String(a?.sentiment?.direction || '').toLowerCase();
    const tone = dir === 'positive' || dir === 'bullish' ? 'pos' : dir === 'negative' || dir === 'bearish' ? 'neg' : null;
    const ageH = (opts.now - at) / 3600_000;
    const rank = (mine === 'held' ? 3 : mine === 'bench' ? 2 : mine === 'watch' ? 1.5 : 0) + importance * 2 + Math.max(0, 1 - ageH / 36) + (type === 'CORPORATE' ? 0.3 : 0);
    cand.push({ id: String(a?.id || a?.source_url || title), title, url: a?.source_url || a?.url || null, source: a?.source_name || null, at, region, type, tone, importance, tickers,
      impact: a?.impact_statement ? decode(a.impact_statement) : null, mine, mineTickers, more: [], w: words(title), rank });
  }
  cand.sort((x, y) => y.rank - x.rank || y.at - x.at);
  const out: typeof cand = [];
  for (const c of cand) {
    const dup = out.find((o) => {
      const sim = jaccard(o.w, c.w);
      const shared = c.tickers.some((t) => o.tickers.includes(t));
      return sim >= 0.6 || (shared && sim >= 0.3);
    });
    if (dup) { if (c.source && c.source !== dup.source && !dup.more.includes(c.source)) dup.more.push(c.source); continue; }
    out.push(c);
  }
  return out.slice(0, opts.max ?? 12).map(({ w: _w, rank: _r, ...x }) => x);
}
