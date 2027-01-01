'use client';
// zzz1483 — everything that arrives by itself, on one page: automatic price alerts, the two daily messages, and one choice per topic.
import { useEffect, useState } from 'react';
import NavLink from '@/components/NavLink';
import { KIND_WORD, TOPICS, howOf, kindOf, type AutoKind, type AutoSettings, type How } from '@/lib/autopilot';
const API = '/api/v1/autopilot';
const say = async (body: unknown) => fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(280_000) }).then((r) => r.json()).catch(() => null) as Promise<any>;
const HOW: Record<How, string> = { now: 'At once', digest: 'In the daily message', never: 'Never' };
const box = { border: '1px solid var(--mc-border-1, #d5dbe5)', borderRadius: 12, padding: '14px 16px', background: 'var(--mc-bg-1, transparent)' } as const, dim = { color: 'var(--mc-text-3, #5b6675)', fontSize: 14 } as const;
const btn = { padding: '8px 14px', borderRadius: 8, border: '1px solid var(--mc-border-1, #c5cddb)', background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer' } as const;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'not yet');
export default function AutoPanel() {
  const [inactive,flag]=useState<number|null>(null);
  const [s, setS] = useState<AutoSettings | null>(null), [last, setLast] = useState<any>(null), [counts, setCounts] = useState<Record<string, number> | null>(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const load = async () => {
    const [j, a] = await Promise.all([fetch(API, { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).catch(() => null), fetch('/api/v1/price-alerts', { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).catch(() => null)]);
    if (j?.ok) { setS(j.settings); setLast(j.last); } else setMsg('The settings could not be read. Reload the page in a moment.');
    if (Array.isArray(a?.alerts)) { flag(a.alerts.filter((x:any)=>kindOf(String(x.id))&&(x.status!=='active'||(x.expiresAt&&Date.parse(x.expiresAt)<=Date.now()))).length); const c: Record<string, number> = {}; for (const x of a.alerts) { const k = kindOf(String(x.id)); if (k) c[k] = (c[k] || 0) + 1; } setCounts(c); }
  };
  useEffect(() => { void load(); }, []);
  const save = async (n: AutoSettings) => { const was = s; setS(n); setMsg('Saving…'); const j = await say({ action: 'settings', settings: n }); if (j?.ok) { setS(j.settings); setMsg('Saved.'); } else { setS(was); setMsg('Not saved, try again.'); } };
  const run = async (back = false) => { setBusy(true); setMsg('Working. This takes one to three minutes; you can leave the page.'); if (back) await say({ action: 'back' }); const j = await say({ action: 'run' }); await load(); setBusy(false); setMsg(j?.ok ? 'Done. All lines are up to date.' : j ? `Done with gaps: ${j.error || 'one market could not be read'}.` : 'No answer yet. The run goes on at the server; look again in a few minutes.'); };
  if (!s) return <div style={{ padding: 20, fontSize: 15 }}>{msg || 'Loading…'}</div>;
  const Sw = ({ k, t, d }: { k: 'alerts' | 'morning' | 'evening' | 'quiet' | 'weekend'; t: string; d: string }) => (
    <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '9px 0', cursor: 'pointer' }}><input type="checkbox" checked={s[k]} onChange={(e) => void save({ ...s, [k]: e.target.checked })} style={{ width: 20, height: 20, marginTop: 2, flex: 'none' }} /><span><b style={{ fontSize: 15 }}>{t}</b><br /><span style={dim}>{d}</span></span></label>
  );
  const kinds: AutoKind[] = ['sell', 'wait', 'back', 'fall'], gaps = [...(last?.IN?.gaps || []), ...(last?.US?.gaps || [])];
  return (
    <div style={{ padding: '4px 20px 30px', display: 'grid', gap: 14, maxWidth: 1100 }} data-testid="auto-panel">
      <div role="status" style={{ minHeight: 20, fontSize: 14, fontWeight: 700 }}>{msg}</div>
      <section style={box}>
        <h2 style={{ fontSize: 18, margin: 0 }}>Price alerts that set themselves</h2>
        {inactive!=null&&<p data-risk="auto">{inactive} automatic rules inactive or expired at the last read. <NavLink href="/alerts-center?view=price">Check India downside coverage and rule overlaps</NavLink></p>}
        <Sw k="alerts" t="Keep price alerts for me" d="Every holding gets an alert at the line its sell rule watches and for a fall of 9% or more in a day. Names on your watchlist get one at the planned price after a result. Sold names get one when they are back over their line. The lines move with the rule, twice a day." />
        <p style={{ ...dim, margin: '4px 0 10px' }}>{counts ? kinds.filter((k) => counts[k]).map((k) => `${KIND_WORD[k]}: ${counts[k]}`).join(' · ') || 'None set yet. The first run makes them.' : 'Number of alerts not read.'} <br />Last run: India {when(last?.IN?.at)}, USA {when(last?.US?.at)} (Kassel time).{gaps.length ? ` Gaps: ${gaps.join(', ')}.` : ''}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button type="button" style={btn} disabled={busy} onClick={() => void run()}>{busy ? 'Working…' : 'Update now'}</button><button type="button" style={btn} disabled={busy} title="Automatic alerts you deleted by hand stay away until you press this" onClick={() => void run(true)}>Bring back the ones I deleted</button></div>
      </section>
      <section style={box}>
        <h2 style={{ fontSize: 18, margin: 0 }}>Two daily messages</h2>
        <Sw k="morning" t="Morning message, 07:30 Kassel time, Monday to Friday" d="What to do today, results of your companies, alerts of the night and the reports you chose below." />
        <Sw k="evening" t="Evening message, 22:15 Kassel time, Monday to Friday" d="What changed during the day, big moves in your book, trades noted in your logbook." />
        <Sw k="quiet" t="Quiet at night, 23:00 to 07:00" d="Reports wait for the morning message. Phone notices arrive without sound. Price alerts are not held back." />
        <Sw k="weekend" t="Quiet on Saturday and Sunday" d="Reports wait for Monday morning." />
      </section>
      <Preview />
      <section style={box}>
        <h2 style={{ fontSize: 18, margin: '0 0 4px' }}>What reaches you, and how</h2>
        <p style={{ ...dim, margin: '0 0 6px' }}>If you switch off both daily messages, everything set to &quot;In the daily message&quot; comes at once instead, so nothing gets lost. Your own price alerts and warnings about broken jobs are not in this list.</p>
        {TOPICS.map((t) => (
          <div key={t.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderTop: '1px solid var(--mc-border-1, #e3e8f0)' }}>
            <span style={{ flex: '1 1 300px' }}><b style={{ fontSize: 15 }}>{t.label}</b><br /><span style={dim}>{t.note}</span></span>
            <select aria-label={t.label} value={howOf(s, t.id)} onChange={(e) => void save({ ...s, topics: { ...s.topics, [t.id]: e.target.value as How } })} style={{ fontSize: 15, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--mc-border-1, #c5cddb)', background: 'var(--mc-bg-2, transparent)', color: 'inherit', minWidth: 190 }}>{t.can.map((h) => <option key={h} value={h}>{HOW[h]}</option>)}</select>
          </div>
        ))}
        <p style={{ ...dim, margin: '10px 0 0' }}>Phone notices need this device to be switched on once: <NavLink href="/alerts-center?view=price">Price alerts, &quot;Alerts on this phone&quot;</NavLink>.</p>
      </section>
    </div>
  );
}

function Preview() {
  const [m, setM] = useState<{ subject: string; text: string } | null | string>(null);
  const show = async (kind: 'morning' | 'evening') => { setM('Loading the message…'); const j = await fetch(`${API}?view=message&kind=${kind}`, { cache: 'no-store', signal: AbortSignal.timeout(90_000) }).then((r) => r.json()).catch(() => null); setM(!j?.ok ? 'The message could not be read just now. Try again in a moment.' : j.message || 'Nothing to say right now, so no message would be sent.'); };
  return (
    <section style={box}>
      <h2 style={{ fontSize: 18, margin: '0 0 8px' }}>How the message looks now</h2>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button type="button" style={btn} onClick={() => void show('morning')}>Show the morning message</button><button type="button" style={btn} onClick={() => void show('evening')}>Show the evening message</button></div>
      {typeof m === 'string' ? <p style={dim}>{m}</p> : m ? <><h3 style={{ fontSize: 15, margin: '12px 0 4px' }}>{m.subject}</h3><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit', fontSize: 14, lineHeight: 1.5, margin: 0, maxHeight: 480, overflowY: 'auto' }}>{m.text}</pre></> : null}
    </section>
  );
}
