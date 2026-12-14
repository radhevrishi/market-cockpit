'use client';
// zzz778 — the one public page. Owner password → site cookie → back to `next`.
import { customerSite, loginStarted } from '@/lib/owner-access';
import { useState, useRef, useEffect } from 'react';

export default function LoginPage() {
  const [ready, setReady] = useState(false);
  const [portal, setPortal] = useState<string | null>(null);
  const finishTiming = useRef<(() => void) | null>(null);
  useEffect(() => {
    setPortal(customerSite(process.env.NEXT_PUBLIC_CUSTOMER_URL, window.location.origin));
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready && !finishTiming.current) finishTiming.current = loginStarted(performance.now());
  }, [ready]);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);   // zzz964 — show / hide the password
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (msg) alert.current?.scrollIntoView({ block: 'nearest' });
  }, [msg]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !pw) return;
    setBusy(true); setMsg(null); setShow(false);
    try {
      const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw }), signal: AbortSignal.timeout(20000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        finishTiming.current?.();
        const next = new URLSearchParams(window.location.search).get('next') || '/';
        const destination = next.startsWith('/') ? new URL(next, window.location.origin) : null;
        window.location.replace(destination?.origin === window.location.origin ? destination.href : '/');
        return;
      }
      setMsg(j.error === 'not_configured' || j.error === 'session_unavailable' ? j.message : j.error === 'wrong_password' ? 'Wrong password.' : r.status === 429 ? `Too many attempts — wait ${Number(j.resetInSeconds) > 0 ? `${j.resetInSeconds} s` : 'a minute'}.` : 'Login failed.');
    } catch { setMsg('Could not connect. Check your connection and select Log in again.'); }
    setBusy(false);
  };
  return (
    <main style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--mc-bg-0)', color: 'var(--mc-text-0)', padding: 16 }}>
      <form onSubmit={submit} aria-labelledby="login-title" style={{ width: '100%', maxWidth: 360, display: 'flex', flexDirection: 'column', gap: 12, padding: 24, border: '1px solid var(--mc-border-2)', borderRadius: 12, background: 'var(--mc-bg-1)' }}>
        <h1 id="login-title" style={{ fontSize: 21, fontWeight: 750 }}>Market Cockpit</h1>
        <p style={{ fontSize: 13, color: 'var(--mc-text-2)' }}>Owner sign-in</p>
        <noscript>Enable JavaScript and reload to sign in.</noscript>
        {!ready && <p role="status" style={{ fontSize: 13 }}>Loading sign-in… If the button stays disabled, check your connection and reload this page.</p>}
        <label htmlFor="owner-password">Owner password</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input id="owner-password" readOnly={busy} enterKeyHint="go" type={show ? 'text' : 'password'} autoFocus autoComplete="current-password" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            value={pw} onChange={(e) => { setPw(e.target.value); setMsg(null); }} placeholder="Password" aria-label="Password"
            style={{ flex: 1, minWidth: 0, minHeight: 44, fontSize: 16, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-0)', color: 'var(--mc-text-0)' }} />
          <button type="button" disabled={busy} onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}
            style={{ minHeight: 44, fontSize: 12, fontWeight: 700, padding: '5px 8px', borderRadius: 6, border: '1px solid var(--mc-border-2)', background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)', cursor: 'pointer' }}>
            {show ? 'Hide' : 'Show'}
          </button>
        </div>
        <button type="submit" disabled={busy || !pw} style={{ minHeight: 44, fontSize: 15, fontWeight: 750, padding: '10px 12px', borderRadius: 8, border: 'none', background: 'var(--mc-accent-dark)', color: '#fff', cursor: busy ? 'wait' : 'pointer', opacity: busy || !pw ? 0.6 : 1 }}>{busy ? 'Checking…' : 'Log in'}</button>
        {msg && <div ref={alert} role="alert" style={{ fontSize: 13, color: 'var(--mc-bearish)' }}>{msg}</div>}
        <p style={{ fontSize: 13, overflowWrap: 'anywhere' }}>
          {portal ? <a href={portal} referrerPolicy="no-referrer" style={{ textDecoration: 'underline' }}>Go to customer sign-in</a>
            : 'Customer access is separate. Ask your administrator for the customer sign-in link.'}
        </p>
        <details id="help" style={{ fontSize: 13 }}>
          <summary style={{ cursor: 'pointer' }}>Need help signing in?</summary>
          <p>Access is limited to the owner. Check your password manager and Caps Lock. If you lost access, ask the deployment administrator to reset the owner password. Never send your password in a message.</p>
        </details>
      </form>
    </main>
  );
}
