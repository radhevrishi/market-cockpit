'use client';
// zzz1428 — the app tools of Home: glance window, quick note, one-page briefing, and the copy kept for when there is no internet.
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { TOGGLE_GLANCE } from '@/components/pwa/Glance';
import { OPEN_NOTE } from '@/components/pwa/QuickNote';
import { copyOn, setCopyOn } from '@/lib/home-copy';
import { timeText, type HomeState } from '@/lib/home-state';
export default function HomeTools({ state, copyAt }: { state: HomeState | null; copyAt: string | null }) {
  const [on, setOn] = useState(true), [busy, setBusy] = useState(false);
  useEffect(() => { setOn(copyOn()); }, []);
  const b = { border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-cyan)', borderRadius: 999, padding: '2px 11px', fontSize: 14, fontWeight: 700, cursor: 'pointer' } as const;
  const pdf = async () => { if (!state) return; setBusy(true); try { await (await import('@/lib/home-brief-pdf')).saveBriefing(state); } catch { toast.error('The PDF could not be made. Try again.'); } setBusy(false); };
  return (
    <div data-testid="home-tools" className="mc-swipe-mobile" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 13.5, color: 'var(--mc-text-3)' }}>
      <button type="button" style={b} title="A small window with the euro total and the top action. In Chrome it stays on top of other apps. Key: G" onClick={() => window.dispatchEvent(new Event(TOGGLE_GLANCE))}>Glance window</button>
      <button type="button" style={b} title="Key: N" onClick={() => window.dispatchEvent(new Event(OPEN_NOTE))}>Quick note</button>
      <button type="button" style={{ ...b, opacity: state && !busy ? 1 : 0.5 }} disabled={!state || busy} title={state ? 'One or two pages, with the time of every number' : 'Ready once your book has been checked'} onClick={() => void pdf()}>{busy ? 'Making the PDF…' : 'Briefing PDF'}</button>
      <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginLeft: 6, cursor: 'pointer' }} title="An encrypted copy of this page's main numbers on this device, one a day for 90 days. It opens when there is no internet and fills Past days. Anyone who can use this browser can open it. Switching it off or signing out deletes it.">
        <input type="checkbox" checked={on} onChange={(e) => { const v = e.target.checked; if (!v && !window.confirm('Delete the offline copy and all past days kept on this device?')) return; setOn(v); void setCopyOn(v); }} />
        Offline copy{on ? (copyAt ? ` saved ${timeText(copyAt)}` : '') : ' off'}</label>
    </div>
  );
}
