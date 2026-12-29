'use client';
// zzz1485 — the line of the day on Home: closed days ahead and old data of his own; at the weekend the week that was and the week ahead.
import { useEffect, useState } from 'react';
import NavLink from '@/components/NavLink';
import { addDays, isTradingDay } from '@/lib/exchange-calendar';
import { against, type Remind, type Review } from '@/lib/review';
interface Note { remind: Remind[]; holiday: string[] }
const pc = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`, tone = (v: number) => (v > 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)');
const read = async (q: string): Promise<any> => { try { const r = await fetch(`/api/v1/review?${q}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) }); return r.ok ? await r.json() : null; } catch { return null; } };
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });

export default function DayNote({ now }: { now: Date | null }) {
  const [note, setNote] = useState<Note | null>(null), [week, setWeek] = useState<Review | null>(null);
  const today = now ? now.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' }) : null, off = !!today && [0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay());
  useEffect(() => { if (!today) return; let on = true; void read('view=remind').then((j) => { if (on && j?.ok) setNote(j); }); if (off) void read('p=week').then((j) => { if (on && j?.r) setWeek(j.r); }); return () => { on = false; }; }, [today, off]);
  if (!today || (!off && !note?.holiday.length && !note?.remind.length)) return null;
  const opens = (m: 'IN' | 'US') => { let d = addDays(today, 1); while (!isTradingDay(m, d)) d = addDays(d, 1); return day(d); }, i = opens('IN'), u = opens('US');
  const li = { fontSize: 14.5, color: 'var(--mc-text-2)', lineHeight: 1.5 } as const, a = { color: 'var(--mc-cyan)', textDecoration: 'none', fontWeight: 700 } as const;
  return (
    <div data-testid="home-day-note" style={{ border: '1px solid var(--mc-border-2)', borderRadius: 10, padding: '9px 12px', display: 'grid', gap: 4 }}>
      {off && <>
        <div style={li}><b style={{ color: 'var(--mc-text-1)' }}>Markets are closed.</b> {i === u ? `India and the USA open again on ${i}.` : `India opens again on ${i}, the USA on ${u}.`} The prices below are the last closes.</div>
        {week && <div style={li}><b style={{ color: 'var(--mc-text-1)' }}>Your week:</b> {week.parts.filter((p) => p.pct != null).map((p, n) => <span key={p.m}>{n ? '; ' : ''}{p.m === 'IN' ? 'India' : 'USA'} <b style={{ color: tone(p.pct!) }}>{pc(p.pct!)}</b>{p.idx != null ? `, ${against(p.pct!, p.idx)} than its small-cap index`.replace('level with it than its', 'level with its') : ''}</span>)}.</div>}
        {week && <div style={li}><b style={{ color: 'var(--mc-text-1)' }}>Next week:</b> {week.next.length ? `${week.next.slice(0, 8).map((x) => `${x.t} (${day(x.d)})`).join(', ')}${week.next.length > 8 ? ` and ${week.next.length - 8} more` : ''} report${week.next.length === 1 ? 's' : ''}.` : 'none of your companies is in the results calendar.'} <NavLink href="/weekly-review" style={a}>Open the week review</NavLink></div>}
      </>}
      {note?.holiday.map((h) => <div key={h} style={li}><b style={{ color: 'var(--mc-warn)' }}>{h}</b></div>)}
      {note?.remind.map((r) => <div key={r.id} style={li}>{r.text} <NavLink href={r.href} style={a}>Open</NavLink></div>)}
    </div>
  );
}
