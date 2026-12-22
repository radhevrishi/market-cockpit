'use client';
// zzz1428 — past days: Home as it stood on an earlier day, from the copies kept on this device. Shows what was known THAT day.
import { useEffect, useMemo, useState } from 'react';
import { COPY_EVENT, copyOn, readCopy } from '@/lib/home-copy';
import { compareDays, eurText, timeText, type HomeState } from '@/lib/home-state';
const dl = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export default function PastDays({ now }: { now: HomeState | null }) {
  const [days, setDays] = useState<HomeState[] | null>(null), [i, setI] = useState<number | null>(null);
  useEffect(() => { let on = true; const read = () => { void readCopy().then((a) => { if (on) setDays(a); }).catch(() => { if (on) setDays([]); }); }; read(); window.addEventListener(COPY_EVENT, read); return () => { on = false; window.removeEventListener(COPY_EVENT, read); }; }, []);
  const past = useMemo(() => (days || []).filter((d) => !now || d.day < now.day), [days, now]);
  const at = past.length ? Math.min(i ?? past.length - 1, past.length - 1) : -1, s = at >= 0 ? past[at] : null;
  const diff = useMemo(() => (s && now ? compareDays(s, now) : null), [s, now]);
  return (
    <section data-testid="home-past" style={{ border: '1px solid var(--mc-border-2)', borderRadius: 14, background: 'var(--mc-bg-1)', padding: '14px 16px', fontSize: 14.5, color: 'var(--mc-text-2)' }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--mc-text-1)' }}>Past days</h2>
      {!s ? <div style={{ color: 'var(--mc-text-4)', marginTop: 4 }}>{days == null ? 'Reading…' : typeof window !== 'undefined' && !copyOn() ? 'The offline copy is off, so no days are kept.' : 'Starts now: each day you open Home is kept on this device for 90 days. The first past day appears tomorrow.'}</div> : <>
        <label style={{ display: 'flex', gap: 12, alignItems: 'center', margin: '8px 0', flexWrap: 'wrap' }}><input type="range" aria-label="Day" aria-valuetext={dl(s.day)} min={0} max={Math.max(0, past.length - 1)} value={at} disabled={past.length < 2} onChange={(e) => setI(Number(e.target.value))} style={{ flex: 1, minWidth: 180 }} /><b style={{ color: 'var(--mc-text-1)' }}>{dl(s.day)}</b></label>
        <div>Whole book <b>{eurText(s.total)}</b> · last move {eurText(s.dayEur, true)}{s.badDayEur != null ? ` · bad day ${eurText(-s.badDayEur)}` : ''} <span style={{ color: 'var(--mc-text-4)' }}>(as read {timeText(s.at)})</span></div>
        <div style={{ marginTop: 8 }}><b>Needed you that day</b>{s.scope !== 'BOTH' ? ` (${s.scope === 'IN' ? 'India' : 'USA'} only)` : ''}: {s.actions.length ? s.actions.map((a) => `${a.sym} ${a.kind.toLowerCase()}`).join(' · ') : s.gaps.length ? 'nothing found, but the check was incomplete' : 'nothing new'}</div>
        {diff ? <div style={{ marginTop: 8 }}><b>From then to now</b>: book {eurText(diff.total, true)}{diff.changes.length ? ` · ${diff.changes.map((c) => `${c.sym} ${c.kind === 'moved' ? eurText(c.eur, true) : c.kind === 'new' ? `new, ${eurText(c.eur)}` : `gone, was ${eurText(-c.eur)}`}`).join(' · ')}` : ''}. <span style={{ color: 'var(--mc-text-4)' }}>Includes buys, sells, deposits and currency, so it is not a return.</span></div> : null}
      </>}
    </section>
  );
}
