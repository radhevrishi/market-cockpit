'use client';
// zzz1482 — the jobs of one company, done where its name stands: alert, watchlist, note, logbook mark, size check, copy.
// Used by the quick card (right-click or long press on any company) and by the rows of the action list. Work: lib/quick-run.
import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { alertCondition, amountOf, money, parseCommand, ruleWords, type AlertRule } from '@/lib/quick-commands';
import { addNote, copyText, decide, findCompanies, makeAlerts, myLine, onWatchlist, readHeld, readWatchlist, setWatch, sizeLine, tvName, undoLast, undoText, type Found, type RunResult } from '@/lib/quick-run';
import { getDecision } from '@/lib/decisions';

type Ask = 'alert' | 'note' | 'size' | 'reject' | null;
const btn: CSSProperties = { border: '1px solid var(--mc-border-2)', borderRadius: 999, background: 'transparent', color: 'var(--mc-text-1)', fontSize: 13, fontWeight: 700, padding: '6px 11px', minHeight: 34, cursor: 'pointer' };
const field: CSSProperties = { flex: '1 1 150px', minWidth: 0, fontSize: 16, padding: '7px 10px', borderRadius: 9, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)' };
const HINT = { alert: 'Price, or -5%, or 200d', note: 'Your note', size: 'Amount in euros, empty = usual', reject: 'Why (may stay empty)' };

export default function QuickActions({ f, position = false, start = null }: { f: Omit<Found, 'held'>; position?: boolean; start?: Ask }) {
  const [ask, setAsk] = useState<Ask>(start), [text, setText] = useState(''), [said, setSaid] = useState<RunResult | null>(null), [busy, setBusy] = useState(false);
  const [watched, setWatched] = useState<boolean | null>(null), [mine, setMine] = useState(''), [mark, setMark] = useState<string | undefined>(), [live, setLive] = useState(f.last);
  const { t, m } = f;
  useEffect(() => {
    let on = true; setMark(getDecision(t, m)?.status);
    void readWatchlist().then((l) => { if (on && l) setWatched(onWatchlist(l, { t, m })); });
    if (f.last == null) void findCompanies([{ t, m }]).then((r) => { if (on) setLive(r.found[0][0]?.last ?? null); });
    if (position) void readHeld().then((h) => { if (on) setMine(myLine({ ...f, held: h.held.find((x) => x.market === m && x.sym === t) ?? null }, h.usMissing)); });
    return () => { on = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, m, position]);
  const me: Found = { ...f, last: live, held: null };
  const refresh = () => { setMark(getDecision(t, m)?.status); void readWatchlist().then((l) => { if (l) setWatched(onWatchlist(l, { t, m })); }); };
  const run = async (job: () => Promise<RunResult>) => { if (busy) return; setBusy(true); const r = await job().catch((): RunResult => ({ ok: false, text: 'This did not work just now.' })); setBusy(false); setSaid(r); if (r.ok) { setAsk(null); setText(''); } refresh(); };
  const c = ask === 'alert' && text.trim() ? parseCommand(`alert X ${text}`) : null, rule: AlertRule | null = c?.kind === 'alert' ? c.rule : null;
  const send = (e: FormEvent) => {
    e.preventDefault(); const v = text.trim();
    if (ask === 'alert') { if (!rule) setSaid({ ok: false, text: 'Type a price like 4500, a move like -5%, or a line like 200d.' }); else if (!alertCondition(rule, live)) setSaid({ ok: false, text: 'No price now, so say the side: above 4500, or below 4500.' }); else void run(() => makeAlerts([me], rule)); }
    else if (ask === 'note') { if (v) void run(() => addNote([me], v)); }
    else if (ask === 'size') { const a = v ? amountOf(v) : null; if (v && !a) setSaid({ ok: false, text: 'Type an amount in euros, for example 5000.' }); else void run(() => sizeLine(me, a)); }
    else if (ask === 'reject') void run(() => decide([me], 'REJECTED', v));
  };
  const open = (a: Ask) => { setAsk((x) => (x === a ? null : a)); setText(''); setSaid(null); };
  const on = (x: boolean): CSSProperties => ({ ...btn, ...(x ? { background: 'var(--mc-bg-3)', borderColor: 'var(--mc-cyan)' } : {}) });
  return (
    <div data-testid="quick-actions" style={{ marginTop: 10 }}>
      {mine ? <p style={{ margin: '0 0 8px', fontSize: 13.5, fontWeight: 650, color: 'var(--mc-text-1)', lineHeight: 1.45 }}>{mine}</p> : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" style={on(ask === 'alert')} onClick={() => open('alert')}>🔔 Alert</button>
        <button type="button" style={on(!!watched)} disabled={busy} onClick={() => void run(() => setWatch([me], !watched))}>{watched ? '✓ On watchlist' : '👁 Watch'}</button>
        <button type="button" style={on(ask === 'note')} onClick={() => open('note')}>📝 Note</button>
        <button type="button" style={on(ask === 'size')} onClick={() => open('size')}>⚖️ How much fits</button>
        <button type="button" title="Logbook mark. No order is placed." style={on(mark === 'BUY')} disabled={busy} onClick={() => void run(() => decide([me], 'BUY', ''))}>Mark Buy</button>
        <button type="button" title="Logbook mark: hides it on lists that respect your rejections" style={on(mark === 'REJECTED' || ask === 'reject')} onClick={() => open('reject')}>{mark === 'REJECTED' ? '✕ Rejected' : '✕ Reject'}</button>
        <button type="button" style={btn} onClick={() => void run(() => copyText(tvName(me), tvName(me)))}>Copy for TradingView</button>
      </div>
      {ask ? <form onSubmit={send} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        <input autoFocus aria-label={HINT[ask]} placeholder={HINT[ask]} value={text} onChange={(e) => setText(e.target.value)} style={field} />
        <button type="submit" disabled={busy} style={{ ...btn, background: 'var(--mc-cyan)', color: '#000' }}>{busy ? '…' : ask === 'size' ? 'Check' : ask === 'reject' ? 'Reject' : 'Save'}</button>
        <span style={{ flexBasis: '100%', fontSize: 12.5, color: 'var(--mc-text-3)' }}>{ask === 'alert' ? `${rule ? `When ${t} ${ruleWords(rule, m, live)}. ` : ''}${live != null ? `Now ${money(live, m)}.` : ''}` : ''}</span>
      </form> : null}
      {said ? <p role="status" style={{ margin: '8px 0 0', fontSize: 13.5, lineHeight: 1.45, fontWeight: 650, color: said.ok ? 'var(--mc-text-1)' : 'var(--mc-warn)' }}>{said.ok ? '' : '⚠ '}{said.text}
        {said.ok && undoText() && /set:|watchlist\.|saved|marked/i.test(said.text) ? <button type="button" onClick={() => void undoLast().then((r) => { setSaid(r); refresh(); })} style={{ ...btn, marginLeft: 8, padding: '3px 10px', minHeight: 28 }}>Undo</button> : null}</p> : null}
    </div>
  );
}
