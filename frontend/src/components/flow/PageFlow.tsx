'use client';
// zzz1485 — moving through the portal without extra clicks (rules: lib/page-flow). Mounted once in the dashboard shell:
// keys in every list, back to the same spot, pull to refresh, figures renewed when he comes back, one more try for a failed read,
// a file dropped anywhere, and the page another device was on.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import QuickActions from '@/components/QuickActions';
import { decide, findCompanies, linkOf, onWatchlist, readWatchlist, setWatch, undoLast, type Found, type RunResult } from '@/lib/quick-run';
import * as F from '@/lib/page-flow';

if (typeof window !== 'undefined' && !(window as any).__mcAgain) {
  (window as any).__mcAgain = true;
  const real = window.fetch.bind(window), wait = (ms: number, s?: AbortSignal | null) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); s?.addEventListener('abort', () => { clearTimeout(t); no(s.reason); }, { once: true }); });
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : null, method = init?.method || 'GET', signal = init?.signal;
    if (url == null) return real(input, init);
    try { const r = await real(input, init); if (!F.askAgain(method, url, location.origin, r.status) || signal?.aborted) return r; await wait(2000, signal).catch(() => null); return signal?.aborted ? r : await real(input, init).catch(() => r); }
    catch (e) { if (signal?.aborted || !navigator.onLine || !F.askAgain(method, url, location.origin, 'network')) throw e; await wait(2000, signal); return real(input, init); }
  };
}

const main = () => document.getElementById('main-content'), SPOTS = 'mc:spots:v1';
const spots = (): Record<string, number> => { try { return JSON.parse(sessionStorage.getItem(SPOTS) || '{}'); } catch { return {}; } };
const box: CSSProperties = { position: 'fixed', zIndex: 9000, left: '50%', transform: 'translateX(-50%)', bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))', maxWidth: 'min(560px, calc(100vw - 24px))', background: 'var(--mc-bg-1)', color: 'var(--mc-text-1)', border: '1px solid var(--mc-border-2)', borderRadius: 12, padding: '10px 14px', fontSize: 14.5, lineHeight: 1.45, boxShadow: '0 12px 40px rgba(0,0,0,.35)' };
const small: CSSProperties = { border: '1px solid var(--mc-border-2)', borderRadius: 8, background: 'transparent', color: 'var(--mc-text-1)', fontWeight: 700, fontSize: 13.5, padding: '4px 11px', minHeight: 32, cursor: 'pointer' };

interface Row { el: HTMLElement; c: F.Co }
/** The visible company rows of the page, in order: a row is the nearest table row, list item or card around a company link. */
function rowsOf(): Row[] {
  const root = main(); if (!root) return []; const here = location.pathname + location.search, seen = new Set<Element>(), out: Row[] = [];
  root.querySelectorAll<HTMLElement>('a[href],[data-ticker]').forEach((x) => {
    const d = x.dataset.ticker, c = d ? F.companyOf(`/x?ticker=${encodeURIComponent(d)}${x.dataset.market ? `&market=${x.dataset.market}` : ''}`, here) : F.companyOf((x as HTMLAnchorElement).href, here); if (!c) return;
    const el = x.closest<HTMLElement>('tr,li,article,[data-row],[data-ticker]') ?? x; if (seen.has(el) || !el.offsetParent) return; seen.add(el); out.push({ el, c });
  });
  return out;
}

export default function PageFlow() {
  const path = usePathname() || '/', sp = useSearchParams()?.toString() || '', router = useRouter(), qc = useQueryClient(), key = `${path}?${sp}`;
  const [say, setSay] = useState<{ text: string; undo?: boolean } | null>(null), [card, setCard] = useState<Found | null>(null), [pull, setPull] = useState(0), [file, setFile] = useState(false), [go, setGo] = useState<F.Place | null>(null), [stale, setStale] = useState(false);
  const cur = useRef<HTMLElement | null>(null), popped = useRef(false), spotKey = useRef(key), restoring = useRef(false);
  const tell = useCallback((r: RunResult | string, undo = false) => setSay(typeof r === 'string' ? { text: r } : { text: r.text, undo: undo && r.ok }), []);
  useEffect(() => { if (!say) return; const t = setTimeout(() => setSay(null), 7000); return () => clearTimeout(t); }, [say]);
  const renew = useCallback(() => { setStale(false); const y = main()?.scrollTop ?? 0; void qc.invalidateQueries(); window.dispatchEvent(new Event(F.RENEW_EVENT)); settle(y); }, [qc]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ── back to the same spot ──
  const settle = (y: number) => {
    if (y < 40) return; restoring.current = true; const end = Date.now() + 5000, m = main(); let alive = true;
    const stop = () => { alive = false; restoring.current = false; m?.removeEventListener('wheel', stop); m?.removeEventListener('touchstart', stop); window.removeEventListener('keydown', stop); };
    m?.addEventListener('wheel', stop, { passive: true, once: true }); m?.addEventListener('touchstart', stop, { passive: true, once: true }); window.addEventListener('keydown', stop, { once: true });
    const step = () => { if (!alive || !m) return; if (m.scrollHeight - m.clientHeight >= y - 5) { m.scrollTop = y; if (Math.abs(m.scrollTop - y) < 6 && Date.now() > end - 4200) return stop(); } if (Date.now() > end) return stop(); setTimeout(step, 120); };
    step();
  };
  useEffect(() => {
    const m = main(); if (!m) return; let t = 0;
    const save = () => { t = 0; if (popped.current || restoring.current) return; const s = spots(); delete s[spotKey.current]; s[spotKey.current] = Math.round(m.scrollTop); const ks = Object.keys(s); if (ks.length > 40) delete s[ks[0]]; try { sessionStorage.setItem(SPOTS, JSON.stringify(s)); } catch { /* full */ } };
    const on = () => { if (!t) t = window.setTimeout(save, 150); }, pop = () => { popped.current = true; };
    m.addEventListener('scroll', on, { passive: true }); window.addEventListener('popstate', pop);
    return () => { clearTimeout(t); m.removeEventListener('scroll', on); window.removeEventListener('popstate', pop); };
  }, []);
  useEffect(() => { spotKey.current = key; cur.current = null; setCard(null); if (popped.current) { popped.current = false; settle(spots()[key] ?? 0); } }, [key]);

  // ── keys in a list ──
  useEffect(() => {
    const mark = (r: Row | undefined) => { cur.current?.removeAttribute('data-list-cursor'); cur.current = r?.el ?? null; if (r) { r.el.setAttribute('data-list-cursor', ''); r.el.scrollIntoView({ block: 'nearest' }); } };
    const on = async (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.defaultPrevented || e.isComposing || (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) || F.ownKeys(location.pathname, location.search) || document.querySelector('dialog[open],[role="dialog"]')) return;
      const k = F.listKey(e); if (!k) return;
      if (typeof k === 'number' && location.pathname === '/stock-sheet') { const c = F.companyOf(location.href), a = c && F.around(F.keptList(), c), to = a && (k > 0 ? a.next : a.prev); if (to) { e.preventDefault(); router.push(linkOf.page(to)); } return; }
      const rows = rowsOf(), at = rows.findIndex((r) => r.el === cur.current);
      if (typeof k === 'number') { if (!rows.length) return; e.preventDefault(); mark(rows[at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + k))]); return; }
      const r = rows[at]; if (!r || (k === 'open' && t && t !== document.body && t.closest('a,button,summary,[tabindex]') && t.id !== 'main-content')) return;
      if (e.repeat) return; e.preventDefault();
      if (k === 'open') { F.keepList({ from: F.pageName(location.pathname, location.search), href: location.pathname + location.search, items: near(rows, r), at: Date.now() }); router.push(linkOf.page(r.c)); return; }
      if (k === 'chart') { router.push(linkOf.chart(r.c)); return; }
      const f = (await findCompanies([r.c]).catch(() => null))?.found[0]?.[0]; if (!f) { tell(`${r.c.t} could not be looked up just now.`); return; }
      if (k === 'alert') setCard(f);
      else if (k === 'reject') tell(await decide([f], 'REJECTED', ''), true);
      else { const l = await readWatchlist(); tell(l ? await setWatch([f], !onWatchlist(l, f)) : 'The watchlist could not be read just now.', !!l); }
    };
    const near = (rows: Row[], r: Row) => { const same = rows.filter((x) => x.el.parentElement === r.el.parentElement), xs = same.length > 2 ? same : rows, out: F.Co[] = []; for (const x of xs) if (!out.some((y) => F.sameCo(y, x.c))) out.push(x.c); return out.slice(0, 300); };
    const key = (e: KeyboardEvent) => { void on(e); };
    // a company opened from a list by click: remember the list for "previous / next"
    const click = (e: MouseEvent) => { const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null; if (!a || !main()?.contains(a) || location.pathname === '/stock-sheet' || !/\/stock-sheet\?/.test(a.href)) return; const rows = rowsOf(), r = rows.find((x) => x.el.contains(a)); if (!r) return; const items = near(rows, r); if (items.length > 1) F.keepList({ from: F.pageName(location.pathname, location.search), href: location.pathname + location.search, items, at: Date.now() }); };
    window.addEventListener('keydown', key); document.addEventListener('click', click, true);
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('click', click, true); };
  }, [router, tell]);

  // ── figures renewed: pulled down on a phone, or back after half an hour ──
  useEffect(() => {
    const m = main(); if (!m) return; let y0 = -1, x0 = 0, d = 0, hid = 0;
    const start = (e: TouchEvent) => { y0 = m.scrollTop <= 0 && e.touches.length === 1 && !F.keepsWork(location.pathname) && !document.querySelector('[role="dialog"]') ? e.touches[0].clientY : -1; x0 = e.touches[0].clientX; d = 0; };
    const move = (e: TouchEvent) => { if (y0 < 0) return; const dy = e.touches[0].clientY - y0; if (m.scrollTop > 0 || dy < 0 || Math.abs(e.touches[0].clientX - x0) > Math.max(24, dy)) { y0 = -1; d = 0; setPull(0); return; } d = dy; setPull(dy > 24 ? Math.min(1, dy / 130) : 0); };
    const end = () => { if (y0 >= 0 && d >= 130) { renew(); setSay({ text: 'Reading the figures again.' }); } y0 = -1; d = 0; setPull(0); };
    const vis = () => { if (document.hidden) { hid = Date.now(); return; } if (hid && Date.now() - hid > 30 * 60_000 && navigator.onLine && !F.keepsWork(location.pathname)) { if (F.hasTyping()) setStale(true); else renew(); } hid = 0; };
    const typing = (e: Event) => F.noteTyping(e.target);
    m.addEventListener('touchstart', start, { passive: true }); m.addEventListener('touchmove', move, { passive: true }); m.addEventListener('touchend', end); m.addEventListener('touchcancel', end); document.addEventListener('visibilitychange', vis); document.addEventListener('input', typing, true);
    return () => { m.removeEventListener('touchstart', start); m.removeEventListener('touchmove', move); m.removeEventListener('touchend', end); m.removeEventListener('touchcancel', end); document.removeEventListener('visibilitychange', vis); document.removeEventListener('input', typing, true); };
  }, [renew]);

  // ── a file dropped anywhere ──
  useEffect(() => {
    const has = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files'); let off = 0;
    const over = (e: DragEvent) => { if (!has(e) || e.defaultPrevented) return; e.preventDefault(); setFile(true); clearTimeout(off); off = window.setTimeout(() => setFile(false), 250); };
    const drop = async (e: DragEvent) => {
      setFile(false); if (!has(e) || e.defaultPrevented) return; e.preventDefault();
      const fs = [...(e.dataTransfer?.files || [])], kinds = await Promise.all(fs.map(async (f) => F.dropKind(f.name, await f.slice(0, 6000).text().catch(() => '')))), kind = kinds.find(Boolean);
      if (!kind) { tell('This file was not recognised. An Interactive Brokers statement (CSV) or a Zerodha tradebook (CSV or Excel) can be dropped on any page.'); return; }
      F.giveDrop({ kind, files: fs.filter((_, i) => kinds[i] === kind) }); router.push(F.DROP_HREF[kind]);
    };
    const dropped = (e: DragEvent) => { void drop(e); };
    window.addEventListener('dragover', over); window.addEventListener('drop', dropped); return () => { clearTimeout(off); window.removeEventListener('dragover', over); window.removeEventListener('drop', dropped); };
  }, [router, tell]);

  // ── the page the other device was on ──
  useEffect(() => {
    const dev = F.deviceId(), look = () => { let shut = 0; try { shut = Number(sessionStorage.getItem('mc:place-shut')) || 0; } catch { /* */ } const p = F.continueAt(F.readPlace(), dev, Date.now()); setGo(p && p.at > shut ? p : null); };
    if (path === '/') { look(); const t = [3000, 9000].map((ms) => setTimeout(look, ms)); return () => t.forEach(clearTimeout); }
    setGo(null); const put = () => F.writePlace({ href: path + (sp ? `?${sp}` : ''), name: F.pageName(path, sp), at: Date.now(), dev });
    const t = setTimeout(put, 20_000), hide = () => { if (document.hidden) put(); }; document.addEventListener('visibilitychange', hide);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', hide); };
  }, [path, sp]);
  const shut = () => { try { sessionStorage.setItem('mc:place-shut', String(Date.now())); } catch { /* */ } setGo(null); };

  return <>
    {pull > 0 && <div aria-hidden style={{ position: 'fixed', top: 58, left: '50%', transform: 'translateX(-50%)', zIndex: 9000, background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '6px 14px', fontSize: 13.5, color: pull >= 1 ? 'var(--mc-cyan)' : 'var(--mc-text-3)', opacity: 0.4 + pull * 0.6 }}>{pull >= 1 ? 'Let go to refresh' : 'Pull down to refresh'}</div>}
    {file && <div aria-hidden style={{ position: 'fixed', inset: 10, zIndex: 9500, pointerEvents: 'none', border: '3px dashed var(--mc-cyan)', borderRadius: 16, display: 'grid', placeItems: 'center' }}><span style={{ ...box, position: 'static', transform: 'none' }}>Drop your Interactive Brokers statement or Zerodha tradebook here</span></div>}
    {card ? <div role="dialog" aria-label={`${card.t} actions`} style={box}><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><b>{card.n || card.t}</b><button type="button" style={{ ...small, marginLeft: 'auto' }} onClick={() => setCard(null)}>Close</button></div><QuickActions f={card} start="alert" /></div>
      : say ? <div role="status" style={{ ...box, display: 'flex', gap: 12, alignItems: 'center' }}><span>{say.text}</span>{say.undo && <button type="button" style={small} onClick={() => void undoLast().then((r) => tell(r))}>Undo</button>}</div>
        : stale ? <div role="status" style={{ ...box, display: 'flex', gap: 12, alignItems: 'center' }}><span>These figures are more than half an hour old. Your text is still here.</span><button type="button" style={small} onClick={renew}>Refresh</button></div>
          : go ? <div role="status" style={{ ...box, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><span>On your other device you were on {go.name}.</span><button type="button" style={{ ...small, borderColor: 'var(--mc-cyan)' }} onClick={() => { shut(); router.push(go.href); }}>Continue there</button><button type="button" style={small} onClick={shut}>Not now</button></div> : null}
  </>;
}
