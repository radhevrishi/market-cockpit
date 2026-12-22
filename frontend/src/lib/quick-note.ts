// zzz1428 — quick note (pure): a dated line added on top of the company's note in the Decision Logbook (`chartNote`, the note the
// Command Center shows and syncs). Never replaces what is there; refuses when the note would pass 4,000 characters.
import { chartDecisionInput } from './command-center/decision-record';
import type { Review } from './command-center/review';
import { decisionLookup, normalizeDecisionSymbol, type Decision, type DecisionMarket } from './decisions';
export const NOTE_LIMIT = 4000;
export const noteOf = (map: Record<string, Decision>, t: string, m: DecisionMarket, legacy?: Review): string => decisionLookup(map, t, m)?.chartNote ?? legacy?.note ?? '';
export function addNoteLine(old: string, text: string, now: Date): string | null {
  const t = text.trim(); if (!t) return null;
  const stamp = now.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  const out = `${stamp}: ${t}${old.trim() ? `\n${old.trimEnd()}` : ''}`;
  return out.length > NOTE_LIMIT ? null : out;
}
export const cleanNoteTicker = (s: string): string => { const t = normalizeDecisionSymbol(s); return /^[A-Z0-9][A-Z0-9&.\-]{0,19}$/.test(t) ? t : ''; };
export function quickNoteInput(map: Record<string, Decision>, ticker: string, m: DecisionMarket, text: string, now = new Date(), legacy?: Review) {
  const t = cleanNoteTicker(ticker); if (!t) return { error: 'Enter a ticker.' } as const;
  if (!text.trim()) return { error: 'Write the note first.' } as const;
  const note = addNoteLine(noteOf(map, t, m, legacy), text, now);
  if (!note) return { error: `The note of ${t} is full (4,000 characters). Shorten it in the Command Center first.` } as const;
  return { input: chartDecisionInput(map, m, t, { note }, legacy, now.toISOString()) } as const;
}
