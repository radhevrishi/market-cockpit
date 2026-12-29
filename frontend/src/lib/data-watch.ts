// Pure helpers for the data watch (zzz749). Kept out of the route file so
// they can be imported and tested — a route module may export only handlers.

export type WatchLevel = 'ok' | 'warn' | 'fail';
export interface WatchCheck {
  id: string;
  name: string;
  level: WatchLevel;
  detail: string;
  /** What a human should do. Only present when the watch could not heal it. */
  action?: string;
  healed?: string;
  ms: number;
}
export interface WatchResult {
  ran_at: string;
  ist_date: string;
  checks: WatchCheck[];
  fails: number;
  warns: number;
  healed: number;
  alerted: boolean;
  alert_note?: string;
}

/** India results seasons: the fortnight before and the month of each quarter's prints. */
export function indiaResultsSeason(isoDate: string): boolean {
  const md = isoDate.slice(5);   // MM-DD
  const inRange = (a: string, b: string) => md >= a && md <= b;
  return inRange('09-25', '11-15') || inRange('12-25', '12-31') || inRange('01-01', '02-15') || inRange('04-01', '05-31') || inRange('06-25', '08-15');
}

/** Minimum upcoming meetings a healthy calendar shows on this date. */
export function upcomingFloor(isoDate: string): number {
  return indiaResultsSeason(isoDate) ? 25 : 3;
}

/** Same failing set → same signature; the alert cooldown keys on it. */
export function failureSignature(checks: WatchCheck[]): string {
  return checks.filter((c) => c.level !== 'ok').map((c) => `${c.id}:${c.level}`).sort().join('|');
}

// ── zzz1482: what the owner is told, and when ───────────────────────────────

/** A collector that ends with "deferred:" was refused by the source. It is known, its stand-in is in use: not a fault. */
export const refusedBySource = (r: { error?: unknown } | null | undefined): boolean => /^\s*deferred:/i.test(String(r?.error || ''));

const PLAIN: Record<string, { what: string; todo: string }> = {
  'india-calendar': { what: 'The India results calendar is nearly empty.', todo: 'Nothing for you to do yet. If it is still empty tomorrow, tell Claude.' },
  'calendar-cron': { what: 'No results dates were found for the next 30 days.', todo: 'Nothing for you to do yet. If it stays, tell Claude.' },
  anthropic: { what: 'The AI service refuses our calls, so no document is being read.', todo: 'Check the balance and the spending limit in your OpenAI account.' },
  'us-graded': { what: 'The US results of the day were not graded.', todo: 'Nothing for you to do. It is tried again by itself.' },
  'ai-gainers': { what: 'The daily gainers of India were not read.', todo: 'Nothing for you to do. It is tried again by itself.' },
  'portfolio-evidence': { what: 'The filings of your holdings could not be read.', todo: 'Open Portfolio Catalysts and press Read on one card to see the reason.' },
  heartbeats: { what: 'An automatic job has not run for longer than it should.', todo: 'It was already tried again. Tell Claude the name below.' },
  'screen-inputs': { what: 'One of the price lists (J-Curve, Early Stage 2, Multiyear Breakout, MA Screener) lacks its price readings and may look empty.', todo: 'Wait for the next rebuild. If this message comes again, tell Claude.' },
  holidays: { what: 'The list of market holidays for next year is missing.', todo: 'Tell Claude. Without it closed days count as trading days.' },
};

/** Only faults that were there at the last look too: most repair themselves within hours. */
export function lastingFaults(now: readonly WatchCheck[], before: readonly WatchCheck[] | null | undefined): WatchCheck[] {
  const was = new Set((before || []).filter((c) => c.level === 'fail').map((c) => c.id));
  return now.filter((c) => c.level === 'fail' && (c.id === 'anthropic' || was.has(c.id)));
}

export function plainFaults(faults: readonly WatchCheck[]): { subject: string; text: string } {
  const first = PLAIN[faults[0]?.id]?.what || faults[0]?.name || '';
  return {
    subject: faults.length === 1 ? `Portal: ${first}` : `Portal: ${faults.length} things did not work`,
    text: faults.map((c) => {
      const p = PLAIN[c.id];
      return `${p?.what || c.name}\nWhat to do: ${p?.todo || c.action || 'Tell Claude.'}\nDetail: ${c.detail.slice(0, 300)}`;
    }).join('\n\n'),
  };
}
