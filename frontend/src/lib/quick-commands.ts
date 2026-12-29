// zzz1482: one line typed into the search box does a job that used to need a page: "alert HAL 4500", "watch HAL BEL",
// "note HAL margin worry", "size HAL 5000". Pure: reads the line and says in words what will happen. lib/quick-run.ts does it.

export type CmdMarket = 'IN' | 'US';
export interface CmdTicker { t: string; m: CmdMarket | null }
export type Currency = 'EUR' | 'INR' | 'USD';
export type AlertRule = { by: 'price'; value: number; dir: 'above' | 'below' | null } | { by: 'pct'; value: number } | { by: 'ma'; len: 20 | 50 | 150 | 200 };
export type QuickCommand =
  | { kind: 'alert'; tickers: CmdTicker[]; rule: AlertRule }
  | { kind: 'watch' | 'unwatch' | 'price' | 'my' | 'why'; tickers: CmdTicker[] }
  | { kind: 'note'; tickers: CmdTicker[]; text: string }
  | { kind: 'decide'; status: 'BUY' | 'WATCH' | 'REJECTED'; tickers: CmdTicker[]; text: string }
  | { kind: 'open'; where: 'chart' | 'page' | 'news' | 'lab' | 'guidance'; tickers: CmdTicker[] }
  | { kind: 'size'; tickers: CmdTicker[]; amount: number | null }
  | { kind: 'convert'; amount: number; from: Currency; to: Currency | null }
  | { kind: 'copy'; what: 'holdings' | 'watchlist' }
  | { kind: 'theme'; to: 'dark' | 'light' }
  | { kind: 'market'; to: 'IN' | 'US' | 'BOTH' }
  | { kind: 'undo' } | { kind: 'help' }
  | { kind: 'hint'; text: string };

/** What the help list shows; the first word of each line is a command. */
export const COMMAND_HELP: ReadonlyArray<readonly [string, string]> = [
  ['alert HAL 4500', 'Price alert, above or below is found by itself'],
  ['alert HAL -5%', 'Alert when it moves that much in a day'],
  ['alert HAL 200d', 'Alert when it crosses its 200-day line (20d, 50d, 150d too)'],
  ['watch HAL BEL', 'Put on your watchlist, several at once'],
  ['unwatch HAL', 'Take off your watchlist'],
  ['note HAL margin worry', 'Add a dated note to the logbook'],
  ['buy HAL order book', 'Mark as Buy in the logbook (no order is placed)'],
  ['reject HAL too much debt', 'Mark as Rejected everywhere'],
  ['chart HAL', 'Open its chart'],
  ['page HAL', 'Open its company page (news HAL, guidance HAL too)'],
  ['lab HAL NETWEB', 'Compare companies side by side'],
  ['size HAL 5000', 'How much fits your book, in euros'],
  ['price HAL NVDA', 'Live prices here'],
  ['my HAL', 'Your shares, cost and gain'],
  ['why HAL', 'Why you own it'],
  ['5000 eur in inr', 'Convert euro, rupee and dollar'],
  ['copy holdings', 'Your holdings for TradingView (copy watchlist too)'],
  ['dark', 'Change the colours (light too)'],
  ['home india', 'Market shown on Home (home usa, home both)'],
  ['undo', 'Take the last command back'],
];

const MAX_TICKERS = 12;
const WORDS = /^(the|and|for|from|with|all|my|new|to|of|in|on|at|is|a|an|list|lists|book|alerts)$/i;
/** "US:HAL", "nse:tcs", "HAL.NS" and plain "hal". Null = not a ticker. */
export function cmdTicker(raw: string): CmdTicker | null {
  const s = raw.trim().toUpperCase().replace(/[,;]+$/, '');
  const p = /^(NSE|BSE|IN|US|NASDAQ|NYSE|AMEX):(.+)$/.exec(s), sfx = /^(.+)\.(NS|BO|US)$/.exec(s);
  const t = p ? p[2] : sfx ? sfx[1] : s;
  if (!/^[A-Z0-9][A-Z0-9&.\-]{0,19}$/.test(t) || WORDS.test(t)) return null;
  const m: CmdMarket | null = p ? (/^(NSE|BSE|IN)$/.test(p[1]) ? 'IN' : 'US') : sfx ? (sfx[2] === 'US' ? 'US' : 'IN') : null;
  return { t, m };
}
const split = (s: string) => s.split(/[\s,;]+/).filter(Boolean);
/** All words as tickers, repeats dropped. Null when one of them cannot be a ticker. */
function tickersOf(words: string[]): CmdTicker[] | null {
  const out: CmdTicker[] = [];
  for (const w of words) { const c = cmdTicker(w); if (!c) return null; if (!out.some((x) => x.t === c.t && x.m === c.m)) out.push(c); }
  return out.length ? out.slice(0, MAX_TICKERS) : null;
}
/** Words typed in capitals at the start are companies, the rest is text. With no capitals only the first word is the company. */
function leading(words: string[]): { tickers: CmdTicker[]; text: string } | null {
  const first = words.length ? cmdTicker(words[0]) : null; if (!first) return null;
  const tickers = [first]; let i = 1;
  if (/[A-Z]/.test(words[0]) && words[0] === words[0].toUpperCase()) {
    for (; i < words.length && tickers.length < MAX_TICKERS; i++) {
      const w = words[i], c = /[A-Z]/.test(w) && w === w.toUpperCase() && w.replace(/[^A-Z]/g, '').length >= 2 ? cmdTicker(w) : null;
      if (!c) break; tickers.push(c);
    }
  }
  return { tickers, text: words.slice(i).join(' ') };
}
/** 4,500 / 4.500,5 / 1,20,000 / 5k / 2l: a plain number, or null. */
export function amountOf(raw: string): number | null {
  const m = /^[₹$€]?([\d.,]+)(k|l|lakh|cr|m)?[₹$€]?$/i.exec(raw.trim()); if (!m) return null;
  let s = m[1];
  if (/^\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');            // 4,500 and 1,20,000
  else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');   // 4.500,50
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');                        // 4500,5
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const x = Number(s) * ({ k: 1e3, l: 1e5, lakh: 1e5, cr: 1e7, m: 1e6 }[(m[2] || '').toLowerCase()] ?? 1);
  return x > 0 && Number.isFinite(x) ? x : null;
}
const CUR: Record<string, Currency> = { eur: 'EUR', euro: 'EUR', euros: 'EUR', '€': 'EUR', inr: 'INR', rs: 'INR', rupee: 'INR', rupees: 'INR', '₹': 'INR', usd: 'USD', dollar: 'USD', dollars: 'USD', '$': 'USD' };

function convertOf(line: string): QuickCommand | null {
  const m = /^([€₹$])?\s*([\d.,]+\s?(?:k|l|lakh|cr|m)?)\s*(eur|euros?|inr|rs|rupees?|usd|dollars?|€|₹|\$)?(?:\s*(?:in|to|=)?\s*(eur|euros?|inr|rs|rupees?|usd|dollars?|€|₹|\$))?$/i.exec(line);
  if (!m) return null;
  const from = CUR[(m[1] || m[3] || '').toLowerCase()], to = m[4] ? CUR[m[4].toLowerCase()] : null, amount = amountOf(m[2].replace(/\s/g, ''));
  return from && amount && to !== from ? { kind: 'convert', amount, from, to } : null;
}

function ruleOf(words: string[]): AlertRule | null {
  let dir: 'above' | 'below' | null = null; const rest: string[] = [];
  for (const w of words) {
    if (/^(above|over|>|>=|up)$/i.test(w)) dir = 'above';
    else if (/^(below|under|<|<=|down)$/i.test(w)) dir = 'below';
    else if (!/^(at|when|if|crosses|to|the|line|day|by|price)$/i.test(w)) rest.push(w);
  }
  if (rest.length !== 1) return null;
  const w = rest[0].replace(/^([<>])/, (x) => { dir = x === '>' ? 'above' : 'below'; return ''; });
  const pct = /^([+\-−])?(\d+(?:[.,]\d+)?)%$/.exec(w);
  if (pct) { const v = Number(pct[2].replace(',', '.')); return v > 0 && v <= 50 ? { by: 'pct', value: pct[1] && pct[1] !== '+' || (!pct[1] && dir === 'below') ? -v : v } : null; }
  const ma = /^(?:sma|ma|dma)?(20|50|150|200)(?:d|dma|sma|ma|-day)$/i.exec(w) || /^(?:sma|ma|dma)(20|50|150|200)$/i.exec(w);
  if (ma) return { by: 'ma', len: Number(ma[1]) as 20 | 50 | 150 | 200 };
  const value = amountOf(w); return value ? { by: 'price', value, dir } : null;
}

const OPEN: Record<string, 'chart' | 'page' | 'news' | 'lab' | 'guidance'> = { chart: 'chart', c: 'chart', page: 'page', company: 'page', open: 'page', news: 'news', filings: 'news', lab: 'lab', compare: 'lab', guidance: 'guidance' };
const hint = (text: string): QuickCommand => ({ kind: 'hint', text });

/** Null = an ordinary search. A command word without its rest gives a hint, so nobody has to know the form. */
export function parseCommand(input: string): QuickCommand | null {
  const line = input.trim().replace(/\s+/g, ' '); if (!line) return null;
  const conv = convertOf(line); if (conv) return conv;
  const words = line.split(' '), cmd = words[0].toLowerCase(), rest = words.slice(1), one = rest.length === 0;
  if (one && /^(help|commands|\?)$/.test(cmd)) return { kind: 'help' };
  if (one && cmd === 'undo') return { kind: 'undo' };
  if (one && (cmd === 'dark' || cmd === 'light')) return { kind: 'theme', to: cmd };
  if (cmd === 'home' && rest.length === 1) {
    const to = { india: 'IN', in: 'IN', usa: 'US', us: 'US', both: 'BOTH' }[rest[0].toLowerCase()] as 'IN' | 'US' | 'BOTH' | undefined;
    return to ? { kind: 'market', to } : null;
  }
  if (cmd === 'copy') return /^(holdings?|portfolio|book)$/i.test(rest[0] || '') && rest.length === 1 ? { kind: 'copy', what: 'holdings' }
    : /^watch(list)?$/i.test(rest[0] || '') && rest.length === 1 ? { kind: 'copy', what: 'watchlist' } : one ? hint('copy holdings, or copy watchlist') : null;
  if (cmd === 'alert') {
    if (one) return hint('alert HAL 4500, alert HAL -5%, or alert HAL 200d');
    const cut = rest.findIndex((w, i) => i > 0 && (/^[<>]/.test(w) || /[\d]/.test(w) && !cmdLooksLikeTicker(w) || /^(above|below|over|under|at|when|if|up|down)$/i.test(w)));
    const tickers = tickersOf(cut < 0 ? rest : rest.slice(0, cut)); if (!tickers) return null;
    const rule = cut < 0 ? null : ruleOf(rest.slice(cut));
    return rule ? { kind: 'alert', tickers, rule } : hint(`alert ${tickers[0].t} 4500, alert ${tickers[0].t} -5%, or alert ${tickers[0].t} 200d`);
  }
  if (one) return null;
  if (cmd === 'watch' || cmd === 'unwatch' || cmd === 'price' || cmd === 'my' || cmd === 'why') { const tickers = tickersOf(split(rest.join(' '))); return tickers ? { kind: cmd, tickers } : null; }
  if (OPEN[cmd]) { const tickers = tickersOf(split(rest.join(' '))); return tickers ? { kind: 'open', where: OPEN[cmd], tickers } : null; }
  if (cmd === 'note') { const l = leading(rest); return l ? l.text ? { kind: 'note', ...l } : hint(`note ${l.tickers[0].t} and then your text`) : null; }
  if (cmd === 'buy' || cmd === 'reject') { const l = leading(rest); return l ? { kind: 'decide', status: cmd === 'buy' ? 'BUY' : 'REJECTED', ...l } : null; }
  if (cmd === 'size') { const t = cmdTicker(rest[0]), amount = rest[1] ? amountOf(rest[1]) : null; return t && rest.length <= 3 ? { kind: 'size', tickers: [t], amount } : null; }
  return null;
}
/** 3MINDIA and 63MOONS are companies; 4500, 200d and 5% are not. */
function cmdLooksLikeTicker(w: string): boolean { return !/^\d+d(ma)?$/i.test(w) && amountOf(w) === null && !/%$/.test(w) && !!cmdTicker(w); }

/** Above or below, seen from the price now. */
export const sideOf = (rule: AlertRule & { by: 'price' }, last: number | null): 'above' | 'below' | null => rule.dir ?? (last == null || last === rule.value ? null : rule.value > last ? 'above' : 'below');

export interface AlertCond { type: 'price_cross_up' | 'price_cross_down' | 'move_up_pct' | 'move_down_pct' | 'ma_cross'; value?: number; bars?: number; ma?: 'SMA'; len?: 20 | 50 | 150 | 200 }
export function alertCondition(rule: AlertRule, last: number | null): AlertCond | null {
  if (rule.by === 'pct') return { type: rule.value >= 0 ? 'move_up_pct' : 'move_down_pct', value: Math.abs(rule.value), bars: 1 };
  if (rule.by === 'ma') return { type: 'ma_cross', ma: 'SMA', len: rule.len };
  const side = sideOf(rule, last); return side ? { type: side === 'above' ? 'price_cross_up' : 'price_cross_down', value: rule.value } : null;
}
export const money = (v: number, m: CmdMarket | Currency): string => {
  const c = m === 'IN' ? 'INR' : m === 'US' ? 'USD' : m;
  return `${{ INR: '₹', USD: '$', EUR: '€' }[c]}${v.toLocaleString(c === 'INR' ? 'en-IN' : 'en-US', { maximumFractionDigits: v >= 1000 ? 0 : 2 })}`;
};
export function ruleWords(rule: AlertRule, m: CmdMarket, last: number | null): string {
  if (rule.by === 'pct') return `${rule.value >= 0 ? 'rises' : 'falls'} ${Math.abs(rule.value)}% in a day`;
  if (rule.by === 'ma') return `crosses its ${rule.len}-day line`;
  const s = sideOf(rule, last); return s ? `goes ${s} ${money(rule.value, m)}` : `reaches ${money(rule.value, m)}`;
}
/** A price typed far away from today's price is nearly always a typing slip: asked, not refused. */
export const farOff = (rule: AlertRule, last: number | null): boolean => rule.by === 'price' && last != null && last > 0 && (rule.value / last > 3 || rule.value / last < 1 / 3);

export function convert(amount: number, from: Currency, to: Currency, fx: { eurUsd: number; usdInr: number }): number {
  const usd = from === 'USD' ? amount : from === 'EUR' ? amount * fx.eurUsd : amount / fx.usdInr;
  return to === 'USD' ? usd : to === 'EUR' ? usd / fx.eurUsd : usd * fx.usdInr;
}
