'use client';
// zzz796 — "Install app" helper.
//   · Android / Chrome: a real Install button (uses the browser's install prompt).
//   · iPhone / iPad: a one-time hint — "Tap Share → Add to Home Screen" —
//     dismissible, remembered on this phone.
//   · InstallAppCard: the same help, always available (Settings + Menu).
import { useEffect, useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { useInstallState, promptInstall, hintDismissed, dismissHint } from './pwa-state';
import s from './pwa.module.css';

const isMacDesktop = () => typeof navigator !== 'undefined' && /Macintosh/.test(navigator.userAgent || '') && !((navigator as any).maxTouchPoints > 1);

export function InstallBanner() {
  const st = useInstallState();
  const [ready, setReady] = useState(false);
  const [gone, setGone] = useState(true);

  useEffect(() => {
    setGone(hintDismissed());
    const t = setTimeout(() => setReady(true), 3000); // don't greet with a popup
    return () => clearTimeout(t);
  }, []);

  if (!ready || gone || st.standalone || st.installed) return null;
  if (!st.canPrompt && !st.ios) return null;

  const close = () => { dismissHint(); setGone(true); };
  return (
    <div className={s.banner} role="dialog" aria-label="Install Market Cockpit">
      <img src="/icon-192.png" alt="" className={s.bannerIcon} />
      <div className={s.bannerText}>
        <strong>Get the Market Cockpit app</strong>
        {st.canPrompt
          ? <span>Opens full-screen from your home screen.</span>
          : <span>Tap <Share size={13} style={{ verticalAlign: '-2px' }} aria-label="Share" /> Share, then <b>Add to Home Screen</b>.</span>}
      </div>
      {st.canPrompt && (
        <button type="button" className={s.toastBtn} onClick={async () => { const r = await promptInstall(); if (r === 'accepted') close(); }}>
          Install
        </button>
      )}
      <button type="button" className={s.toastClose} aria-label="Not now" onClick={close}>✕</button>
    </div>
  );
}

/** zzz1428 — what the free app does beyond the website, and two things macOS adds for free. */
function AppExtras() {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return (
    <ul className={s.cardSteps}>
      <li><b>G</b> opens the glance window: euro total, last move, top action, next results. In Chrome it stays on top of other apps; in Safari it is an ordinary small window.</li>
      <li><b>N</b> writes a quick note on a company. Dragging a company name drops its ticker.</li>
      <li>In <b>⌘K</b>, type <b>riskiest</b>, <b>next results</b>, <b>needs me</b> or <b>my book</b>.</li>
      <li>Without internet the app shows the last saved copy of Home, with the time of every part.</li>
      <li>To add a note from any app: open <b>Shortcuts</b> on the Mac, make a new shortcut with <b>Open URLs</b> and the address <code>{origin}/?note=1</code>, then add a keyboard shortcut in its details. The same works with <code>{origin}/?show=actions</code> and <code>{origin}/?show=risk</code>, and Spotlight finds them by name.</li>
      <li>To let notices through in a Focus: <b>System Settings → Notifications</b> to allow them, then <b>Focus → Allowed Apps</b> and add Cockpit.</li>
    </ul>
  );
}

export function InstallAppCard({ compact = false }: { compact?: boolean }) {
  const st = useInstallState();
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <section className={s.card} style={compact ? { margin: 0 } : undefined} aria-label="Install app">
      <h2 className={s.cardTitle}><Smartphone size={18} aria-hidden /> Market Cockpit as an app</h2>
      {st.standalone ? (
        <><div className={s.ok}>✓ You&rsquo;re using the installed app.</div>{isMacDesktop() && <AppExtras />}</>
      ) : st.canPrompt ? (
        <>
          <div className={s.muted}>Install it once and open it from your home screen like any other app.</div>
          <button type="button" className={s.toastBtn} style={{ marginTop: 10 }}
            onClick={async () => {
              const r = await promptInstall();
              setMsg(r === 'accepted' ? 'Installed — look for “Cockpit” on your home screen.' : r === 'dismissed' ? 'No problem — you can install it later from here.' : null);
            }}>
            <Download size={15} style={{ verticalAlign: '-3px', marginRight: 6 }} aria-hidden />Install app
          </button>
          {msg && <div className={s.muted} style={{ marginTop: 8 }}>{msg}</div>}
        </>
      ) : isMacDesktop() ? (
        // zzz1379 — Mac: the portal becomes a real Dock app (own window, Dock icon with a badge, ⌘1–7 hubs, notifications)
        <>
          <div className={s.muted}>On your Mac, either browser turns it into a Dock app with its own window:</div>
          <ol className={s.cardSteps}>
            <li><b>Safari</b> (macOS 14+): <b>File → Add to Dock…</b> → Add. Log in once inside the app.</li>
            <li><b>Chrome</b>: <b>⋮ → Cast, save and share → Install page as app…</b> (or the install icon at the right of the address bar).</li>
            <li>Open <b>Cockpit</b> from the Dock. The Dock icon shows how many things need you today; right-click it for quick links.</li>
            <li>In the app: <b>⌘1–7</b> the seven hubs, <b>⌘0</b> Home, <b>⌘K</b> search, <b>⌘[ / ⌘]</b> back / forward, <b>?</b> all shortcuts.</li>
          </ol>
          <AppExtras />
        </>
      ) : st.ios ? (
        <ol className={s.cardSteps}>
          <li>Open this site in <b>Safari</b>.</li>
          <li>Tap the <b>Share</b> button (square with an arrow).</li>
          <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
          <li>Open <b>Cockpit</b> from your home screen and log in once.</li>
        </ol>
      ) : (
        <ol className={s.cardSteps}>
          <li>Open this site in <b>Chrome</b>.</li>
          <li>Tap the <b>⋮</b> menu (top right).</li>
          <li>Tap <b>Install app</b> (or <b>Add to Home screen</b>).</li>
          <li>Open <b>Cockpit</b> from your home screen. Press and hold the icon for quick links to your main pages.</li>
        </ol>
      )}
    </section>
  );
}
