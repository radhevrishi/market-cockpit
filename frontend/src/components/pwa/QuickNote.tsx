'use client';
// zzz1428 — quick note: N anywhere (or "/?note=1" from the Dock menu / a macOS Shortcut), a ticker, a line, Enter. Goes on top of the
// company's note in the Decision Logbook, so the Command Center and every device show it.
import { useEffect, useRef, useState } from 'react';
import { ModalDialog } from '@/components/ModalDialog';
import { decisionLookup, readDecisions, setDecision } from '@/lib/decisions';
import { CC_REVIEW_KEY, cleanReviews, reviewId } from '@/lib/command-center/review';
import { tickerFromHref } from '@/lib/desktop-keys';
import { cleanNoteTicker, noteOf, quickNoteInput } from '@/lib/quick-note';
export const OPEN_NOTE = 'mc:quick-note:open';
type Mk = 'IN' | 'US';
const LAST = 'mc:quick-note:market:v1';
const legacyOf = (m: Mk, t: string) => { try { return cleanReviews(JSON.parse(localStorage.getItem(CC_REVIEW_KEY) || '{}'))[reviewId(m, t)]; } catch { return undefined; } };

export default function QuickNote({ pathname, search }: { pathname: string; search: string }) {
  const [open, setOpen] = useState(false);
  const [m, setM] = useState<Mk>('IN'), [t, setT] = useState(''), [text, setText] = useState(''), [msg, setMsg] = useState<{ ok: boolean; s: string } | null>(null);
  const at = useRef(''); at.current = `${pathname}?${search}`;
  useEffect(() => {
    const show = () => {
      const q = new URLSearchParams(at.current.split('?')[1] || ''), sym = tickerFromHref(at.current), mk = String(q.get('market') || '').toUpperCase();
      let last: string | null = null; try { last = localStorage.getItem(LAST); } catch { /* */ }
      if (sym) setT(sym);
      setM(/^US/.test(mk) ? 'US' : /^IN/.test(mk) ? 'IN' : last === 'US' ? 'US' : 'IN'); setMsg(null); setOpen(true);
    };
    window.addEventListener(OPEN_NOTE, show); return () => window.removeEventListener(OPEN_NOTE, show);
  }, []);
  useEffect(() => { if (new URLSearchParams(search).get('note') === '1') window.dispatchEvent(new Event(OPEN_NOTE)); }, [search]);
  if (!open) return null;
  const sym = cleanNoteTicker(t), old = sym ? noteOf(readDecisions(), sym, m, legacyOf(m, sym)) : '';
  const save = () => {
    const r = quickNoteInput(readDecisions(), t, m, text, new Date(), sym ? legacyOf(m, sym) : undefined);
    if (r.error !== undefined) { setMsg({ ok: false, s: r.error }); return; }
    setDecision(r.input);
    // read back: a full or blocked browser store must not look like a saved note
    if (decisionLookup(readDecisions(), sym, m)?.chartNote !== r.input.chartNote) { setMsg({ ok: false, s: 'Could not be saved in this browser. Your text is still here.' }); return; }
    try { localStorage.setItem(LAST, m); } catch { /* */ }
    setText(''); setMsg({ ok: true, s: `Saved to ${sym}.` });
  };
  const f = { fontSize: 15, padding: '7px 10px', borderRadius: 9, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)' } as const;
  return (
    <ModalDialog aria-label="Quick note" onDismiss={() => setOpen(false)} style={{ border: '1px solid var(--mc-border-2)', borderRadius: 14, background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)', padding: 18, width: 'min(520px, 94vw)', margin: 'auto' }}>
      <form data-testid="quick-note" onSubmit={(e) => { e.preventDefault(); save(); }} style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'baseline' }}><b style={{ fontSize: 17 }}>Quick note</b><button type="button" onClick={() => setOpen(false)} aria-label="Close" style={{ marginLeft: 'auto', border: 0, background: 'transparent', color: 'var(--mc-text-3)', fontSize: 16, cursor: 'pointer' }}>✕</button></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input {...(t ? {} : { 'data-dialog-focus': true })} aria-label="Ticker" placeholder="Ticker" value={t} onChange={(e) => { setT(e.target.value.toUpperCase()); setMsg(null); }} autoComplete="off" style={{ ...f, flex: 1, minWidth: 0 }} />
          <select aria-label="Market" value={m} onChange={(e) => { setM(e.target.value as Mk); setMsg(null); }} style={f}><option value="IN">India</option><option value="US">USA</option></select>
        </div>
        <textarea {...(t ? { 'data-dialog-focus': true } : {})} aria-label="Note" rows={3} placeholder="Why buy, why sell, what to check…" value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); save(); } }} style={{ ...f, resize: 'vertical' }} />
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><button type="submit" style={{ ...f, background: 'var(--mc-cyan)', color: '#000', fontWeight: 800, cursor: 'pointer' }}>Save note</button>
          <span role="status" style={{ fontSize: 14, color: msg ? (msg.ok ? 'var(--mc-bullish)' : 'var(--mc-warn)') : 'var(--mc-text-4)' }}>{msg?.s ?? 'Enter saves, Shift+Enter starts a new line'}</span></div>
        {old ? <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', whiteSpace: 'pre-wrap', maxHeight: 160, overflowY: 'auto', borderTop: '1px solid var(--mc-border-1)', paddingTop: 8 }}><b>{sym} so far</b>{'\n'}{old}</div> : null}
      </form>
    </ModalDialog>
  );
}
