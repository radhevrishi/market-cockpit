// zzz1500 — NSE answers the address of a CLOSED day with the file of the session before (25 Dec 2026 gave the file of 24 Dec, status 200;
// the same for 20 Oct, 10 Nov and 24 Nov 2026). Before, a holiday answered 404, and every reader took the file's address as its date: the
// holiday became a session with the prices and the volume of the day before. Every reader asks these two questions first. Pure.
import { isTradingDay } from './exchange-calendar';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** The session a daily price file belongs to, read from its own DATE1 column ("24-Dec-2026" → 2026-12-24). null = the file does not say. */
export function nseFileDate(csv: string): string | null {
  const lines = csv.slice(0, 4000).split(/\r?\n/);
  const at = (lines[0] || '').split(',').map((h) => h.trim().toUpperCase()).indexOf('DATE1');
  if (at < 0) return null;
  const m = /^(\d{1,2})-([A-Z]{3})-(\d{4})$/.exec(((lines[1] || '').split(',')[at] || '').trim().toUpperCase());
  const month = m ? MONTHS.indexOf(m[2]) : -1;
  return month < 0 ? null : `${m![3]}-${String(month + 1).padStart(2, '0')}-${m![1].padStart(2, '0')}`;
}
/** Does the file downloaded for `date` really hold that session? A file without a date column is taken as before. */
export const isFileOf = (csv: string, date: string): boolean => { const d = nseFileDate(csv); return d == null || d === date; };
/** A stored day counts only when the exchange was open: files stored before zzz1500 can carry the day before under a holiday's date. */
export const isNseSession = (date: string): boolean => isTradingDay('IN', date);
