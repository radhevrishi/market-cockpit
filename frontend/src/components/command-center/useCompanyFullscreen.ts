'use client';

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

// Keep the existing chart, call tabs and editors in the same React subtree.
// A viewport overlay also leaves body-mounted chart menus and dialogs usable.
export function useCompanyFullscreen(panel: RefObject<HTMLElement | null>, enabled: boolean) {
  const [active, setActive] = useState(false);
  const expanded = active && enabled;
  const trigger = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const previous = useRef({ panel: 0, page: 0 });
  const enter = () => {
    previous.current = { panel: panel.current?.scrollTop ?? 0, page: window.scrollY };
    setActive(true);
  };
  const exit = () => setActive(false);

  useLayoutEffect(() => {
    if (!active) return;
    if (!enabled) {
      // The selected stock can disappear on a live shortlist refresh.
      const id = requestAnimationFrame(exit);
      return () => cancelAnimationFrame(id);
    }
    const el = panel.current;
    if (!el) return;
    const opener = trigger.current;
    const position = previous.current;
    const html = document.documentElement;
    const body = document.body;
    const oldHtml = html.style.overflow, oldBody = body.style.overflow;
    html.style.overflow = body.style.overflow = 'hidden';
    el.scrollTo({ top: 0, behavior: 'instant' });
    done.current?.focus({ preventScroll: true });

    // Let an open editor, menu or modal handle its own Escape first. Record
    // this before a child handler can dismiss the overlay in the same keypress.
    const nested = new WeakSet<KeyboardEvent>();
    const capture = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      const overlays = document.querySelectorAll<HTMLElement>(
        'dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"],[role="menu"],[role="listbox"]',
      );
      for (const layer of overlays) {
        if (layer === el || layer.contains(el) || !layer.getClientRects().length || layer.closest('[aria-hidden=true]')) continue;
        if (el.contains(layer) || !layer.closest('.mc-cc') || (e.target instanceof Node && layer.contains(e.target))) {
          nested.add(e);
          return;
        }
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || nested.has(e)) return;
      if (e.key === 'Escape' && !e.repeat) {
        e.preventDefault();
        exit();
      }
      if (e.key !== 'Tab') return;
      const controls = Array.from(el.querySelectorAll<HTMLElement>(
        'button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex],[contenteditable=true]',
      )).filter(x => x.tabIndex >= 0 && x.getClientRects().length && !x.closest('[inert]'));
      const first = controls[0], last = controls.at(-1);
      const outside = !el.contains(document.activeElement);
      if (first && last && (outside || document.activeElement === (e.shiftKey ? first : last))) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', capture, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', capture, true);
      window.removeEventListener('keydown', key);
      html.style.overflow = oldHtml;
      body.style.overflow = oldBody;
      // React has restored the split layout before its next paint.
      el.scrollTo({ top: position.panel, behavior: 'instant' });
      if (opener?.isConnected) {
        opener.focus({ preventScroll: true });
        window.scrollTo({ top: position.page, behavior: 'instant' });
      }
    };
  }, [active, enabled, panel]);

  return { expanded, enter, exit, trigger, done };
}
