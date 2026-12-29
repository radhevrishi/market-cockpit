// zzz1482: a scheduled job that failed, or was missed altogether, gets a second and a third try by itself.
// Before, "the next slot is the retry": for a job that runs once a day that meant a day without its data.
// Pure. The scheduler (lib/app-scheduler.ts) asks this for every job once no ordinary slot is due.

const MIN = 60_000;
/** A job that comes back sooner than this repairs itself at its next slot. */
export const SECOND_TRY_MIN_GAP_H = 3;
/** Minutes to wait after the last end before try 2 and try 3. */
export const SECOND_TRY_WAIT_MIN = [10, 40] as const;
/** Data jobs are still useful hours later; a market message is not. */
export const LATEST_START_H = 8;
export const LATEST_MESSAGE_H = 2;
/** Weekly paid check, and a job with its own tries. */
const NEVER = new Set(['ai-eval', 'choke-themes-weekly']);
const IS_MESSAGE = /alert|brief|blockbuster|bb-evening|summary|best-picks|book-watch|thesis-watch|in-earnings|us-earnings-watch|leadership-regime/;

export interface SecondTryRow { last_ok_at?: string | null; last_ok?: boolean; exit_code?: number | null; updated_at?: string | null }
export interface SecondTryInput {
  name: string;
  slot: Date;
  next: Date | null;
  /** how long the ordinary scheduler may still start this slot (ms) */
  windowMs: number;
  row: SecondTryRow | null;
  /** extra tries already made for this slot */
  tries: number;
  now: Date;
}
export type SecondTry = { go: false } | { go: true; why: 'failed' | 'missed'; n: number };

/** 4xx = the request itself is refused (key, money, wrong address): asking again changes nothing. */
export function worthAnotherTry(status: number | null | undefined): boolean {
  if (!status) return true;
  return status === 408 || status === 425 || status === 429 || status >= 500 || (status >= 200 && status < 300);
}

export function secondTry(i: SecondTryInput): SecondTry {
  const no: SecondTry = { go: false };
  if (NEVER.has(i.name) || i.tries >= SECOND_TRY_WAIT_MIN.length) return no;
  const slot = i.slot.getTime(), now = i.now.getTime();
  if (i.next && i.next.getTime() - slot < SECOND_TRY_MIN_GAP_H * 60 * MIN) return no;
  const lateMin = (now - slot) / MIN;
  if (lateMin < 0 || lateMin > (IS_MESSAGE.test(i.name) ? LATEST_MESSAGE_H : LATEST_START_H) * 60) return no;
  if (i.next && i.next.getTime() - now < 30 * MIN) return no;
  const ok = Date.parse(String(i.row?.last_ok_at || ''));
  if (Number.isFinite(ok) && ok >= slot) return no;
  const end = Date.parse(String(i.row?.updated_at || ''));
  const endedInSlot = Number.isFinite(end) && end >= slot && i.row?.last_ok === false;
  if (endedInSlot) {
    if (!worthAnotherTry(i.row?.exit_code)) return no;
    return now - end >= SECOND_TRY_WAIT_MIN[i.tries] * MIN ? { go: true, why: 'failed', n: i.tries + 1 } : no;
  }
  // no run at all: the ordinary scheduler has the slot until its window closes. A job never seen before is not "missed".
  if (!i.row || now - slot < i.windowMs) return no;
  return { go: true, why: 'missed', n: i.tries + 1 };
}
