'use client';
// zzz1379 — Mac desktop app: hub shortcuts (lib/desktop-keys) + a "?" list. Mounted once in the dashboard shell.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { deskShortcut, shortcutList, tickerFromHref } from '@/lib/desktop-keys';
import { isStandalone } from './pwa-state';
import { OPEN_NOTE } from './QuickNote';
import { TOGGLE_GLANCE } from './Glance';

const isMac = () => typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent || '');
const typingIn = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
};

/** Dock / taskbar badge on the installed app (Safari web apps and Chrome apps support it); 0 clears it. */
export function setDockBadge(n: number): void {
  try {
    const nav = navigator as any;
    if (n > 0 && typeof nav.setAppBadge === 'function') void nav.setAppBadge(n).catch(() => {});
    else if (typeof nav.clearAppBadge === 'function') void nav.clearAppBadge().catch(() => {});
  } catch { /* not supported */ }
}

export default function DesktopShortcuts() {
  const router = useRouter();
  const [help, setHelp] = useState(false);
  const [env, setEnv] = useState({ mac: true, standalone: false });
  useEffect(() => { setEnv({ mac: isMac(), standalone: isStandalone() }); }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat) return;
      if (e.key === 'Escape' && help) { setHelp(false); return; }
      const a = deskShortcut(e, { ...env, typing: typingIn(e.target) });
      if (!a) return;
      // zzz1428 — the Command Center has its own N (its note box) and G; a dialog that is open keeps its keys
      if ((a.kind === 'note' || a.kind === 'glance') && (window.location.pathname === '/command-center' || document.querySelector('dialog[open]') || e.defaultPrevented)) return;
      e.preventDefault();
      if (a.kind === 'go') router.push(a.href);
      else if (a.kind === 'back') window.history.back();
      else if (a.kind === 'forward') window.history.forward();
      else if (a.kind === 'note') window.dispatchEvent(new Event(OPEN_NOTE));
      else if (a.kind === 'glance') window.dispatchEvent(new Event(TOGGLE_GLANCE));
      else if (a.kind === 'help') setHelp((v) => !v);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [env, help, router]);
  // zzz1428 — dragging a company link into a note, a chart or another app drops its ticker, not a long address
  useEffect(() => {
    const on = (e: DragEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null; if (!a || !e.dataTransfer || a.origin !== window.location.origin) return;
      const t = tickerFromHref(a.href); if (!t) return;
      e.dataTransfer.clearData(); e.dataTransfer.setData('text/plain', t);
    };
    document.addEventListener('dragstart', on);
    return () => document.removeEventListener('dragstart', on);
  }, []);
  if (!help) return null;
  return (
    <div role="dialog" aria-label="Keyboard shortcuts" onClick={() => setHelp(false)}
      style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.45)', display: 'grid', placeItems: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-2)', borderRadius: 14, padding: '18px 22px', minWidth: 340, boxShadow: '0 20px 60px rgba(0,0,0,0.4)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', marginBottom: 10 }}>
          <b style={{ fontSize: 17 }}>Keyboard shortcuts</b>
          <span style={{ marginLeft: 'auto', fontSize: 12.5, color: 'var(--mc-text-4)' }}>{env.standalone ? 'app window' : 'browser tab'} · Esc to close</span>
        </div>
        <table style={{ borderCollapse: 'collapse', fontSize: 14.5 }}><tbody>
          {shortcutList(env).map(([k, v]) => (
            <tr key={k}><td style={{ padding: '3px 16px 3px 0' }}><kbd style={{ border: '1px solid var(--mc-border-2)', borderRadius: 6, padding: '1px 7px', fontFamily: 'inherit', fontWeight: 800 }}>{k}</kbd></td><td>{v}</td></tr>
          ))}
        </tbody></table>
      </div>
    </div>
  );
}
