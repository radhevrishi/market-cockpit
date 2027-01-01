'use client';
// zzz1428 — glance window: a small window that stays on top of other apps (Chrome / Edge "document picture-in-picture"; Safari and
// Firefox get an ordinary small window). Euro total and last move are read again every minute with the SAME code as Home
// (_home/book-read, bookTotals); the top action and next results are Home's last check, each with its own time.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { cashEurOf, eurPositions, readIndia, readIndiaCash, readQuotes, readUs, usCashNow, type Px } from '@/app/(dashboard)/_home/book-read';
import { ageText, bookTotals, eurText, kasselDay, type HomeState } from '@/lib/home-state';
import { COPY_EVENT, readCopy } from '@/lib/home-copy';
import { isIndianMarketOpen, isUSMarketOpen } from '@/lib/market-hours';
export const TOGGLE_GLANCE = 'mc:glance:toggle';
export const glanceOnTop = () => typeof window !== 'undefined' && 'documentPictureInPicture' in window;
interface Live { total: number; day: number; dayPct: number | null; at: number; missing: number; note: string | null }

async function readLive(old: Map<string, Px>, first: boolean): Promise<{ live: Live; px: Map<string, Px> } | null> {
  const [inn,us] = await Promise.all([readIndia(),readUs()]), px = new Map(old), now = new Date(); if (!us || !inn) return null;
  const fx = await fetch('/api/v1/fx', { signal: AbortSignal.timeout(12_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (typeof fx?.eurUsd !== 'number' || typeof fx?.usdInr !== 'number') return null;
  // a closed market is read once, then its last price stands
  const wantIn = inn.length > 0 && (first || isIndianMarketOpen(now)), wantUs = us.length > 0 && (first || isUSMarketOpen(now));
  const [a, b] = await Promise.all([wantIn ? readQuotes('IN', inn.map((h) => h.sym)) : null, wantUs ? readQuotes('US', us.map((h) => h.sym)) : null]);
  if ((a && !a.size) || (b && !b.size)) return null;
  a?.forEach((v, k) => px.set(`IN:${k}`, v)); b?.forEach((v, k) => px.set(`US:${k}`, v));
  const held = [...inn, ...us], ps = eurPositions(held, px, fx); if (!ps.length) return null;
  const t = bookTotals(ps, cashEurOf(readIndiaCash(), usCashNow(), fx));
  return { px, live: { total: t.total, day: t.day, dayPct: t.dayPct, at: Date.now(), missing: held.length - ps.length, note: null } };
}

export default function Glance() {
  const router = useRouter();
  const [win, setWin] = useState<Window | null>(null);
  const [live, setLive] = useState<Live | null>(null), [failed, setFailed] = useState(false), [home, setHome] = useState<HomeState | null>(null), [, tick] = useState(0);
  const ref = useRef<Window | null>(null);
  const toggle = useCallback(async () => {
    if (ref.current && !ref.current.closed) { ref.current.close(); return; }
    let w: Window | null = null;
    try { w = glanceOnTop() ? await (window as any).documentPictureInPicture.requestWindow({ width: 340, height: 250 }) : window.open('', 'mc-glance', 'popup,width=340,height=270'); } catch { w = null; }
    if (!w) { toast.error('The browser did not allow the glance window. Press the button once more.'); return; }
    w.document.title = 'Cockpit glance'; w.document.body.replaceChildren(); w.document.body.style.cssText = 'margin:0;background:#0A0E1A;color:#F1F5F9;font-family:-apple-system,system-ui,sans-serif';
    w.addEventListener('pagehide', () => { if (ref.current === w) { ref.current = null; setWin(null); } });
    ref.current = w; setWin(w);
  }, []);
  useEffect(() => { const on = () => { void toggle(); }; window.addEventListener(TOGGLE_GLANCE, on); return () => window.removeEventListener(TOGGLE_GLANCE, on); }, [toggle]);
  useEffect(() => { const bye = () => ref.current?.close(); window.addEventListener('pagehide', bye); return () => { window.removeEventListener('pagehide', bye); bye(); }; }, []);
  useEffect(() => {
    if (!win) return;
    let alive = true, busy = false, first = true, px = new Map<string, Px>();
    const read = async () => { if (busy) return; busy = true; const r = await readLive(px, first).catch(() => null); busy = false; if (!alive) return; tick((n) => n + 1); if (r) { px = r.px; first = false; setLive(r.live); } setFailed(!r); };
    const last = () => { void readCopy(true).then((a) => { if (alive) setHome(a[0] ?? null); }).catch(() => undefined); };
    void read(); last(); window.addEventListener(COPY_EVENT, last);
    const t = win.setInterval(() => { void read(); }, 60_000);   // the small window's own clock: the big one may be minimised, where timers slow down
    return () => { alive = false; try { win.clearInterval(t); } catch { /* closed */ } window.removeEventListener(COPY_EVENT, last); };
  }, [win]);
  if (!win) return null;
  const go = (href: string) => { try { window.focus(); } catch { /* */ } router.push(href); };
  const dim = { fontSize: 12, color: '#94A3B8' } as const, link = { display: 'block', width: '100%', textAlign: 'left', border: 0, background: 'transparent', color: '#F1F5F9', font: 'inherit', fontSize: 13.5, padding: '3px 0', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
  const total = live?.total ?? home?.total, day = live?.day ?? home?.dayEur, dayPct = live ? live.dayPct : home?.dayPct, at = live?.at ?? home?.at;
  const old = at != null && Date.now() - new Date(at).getTime() > 5 * 60_000 && (isIndianMarketOpen(new Date()) || isUSMarketOpen(new Date()));
  const a = home?.actions[0], n = home?.next.find((x) => x.date >= kasselDay(new Date()));
  return createPortal(
    <div data-testid="glance" style={{ padding: '10px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}><b style={{ fontSize: 26 }}>{total != null ? eurText(total) : 'Reading…'}</b><b style={{ fontSize: 15, color: day == null ? '#94A3B8' : day > 0 ? '#34D399' : day < 0 ? '#F87171' : '#94A3B8' }}>{day != null ? eurText(day, true) : ''}{dayPct != null ? ` (${dayPct > 0 ? '+' : ''}${dayPct.toFixed(2)}%)` : ''}</b></div>
      <div style={{ ...dim, color: old || (failed && !live) ? '#FBBF24' : dim.color }}>{at != null ? `read ${ageText(at)}` : ''}{failed ? ' · last read failed, trying again' : ''}{live?.missing ? ` · ${live.missing} without a price` : ''}</div>
      <div style={{ borderTop: '1px solid #1E293B', marginTop: 8, paddingTop: 6 }}>
        {home ? <>
          <div style={dim}>Needs you · Home checked {ageText(home.actionsAt ?? home.at)}</div>
          {a ? <button type="button" style={link} onClick={() => go(a.href)}><b>{a.sym}</b> {a.kind}</button> : <div style={{ fontSize: 13.5, padding: '3px 0' }}>{home.gaps.length ? 'Nothing found, but the check was incomplete' : 'Nothing new'}</div>}
          {home.actions.length > 1 ? <button type="button" style={{ ...link, color: '#22D3EE' }} onClick={() => go('/?show=actions')}>+{home.actions.length - 1} more</button> : null}
          <div style={{ ...dim, marginTop: 4 }}>Next results</div>
          {n ? <button type="button" style={link} onClick={() => go(`/command-center?symbol=${encodeURIComponent(n.sym)}&market=${n.m}`)}><b>{n.sym}</b> {n.date}{n.when ? ` ${n.when}` : ''}</button> : <div style={{ fontSize: 13.5 }}>none of your holdings within 10 days</div>}
        </> : <div style={dim}>Open Home once to fill in what needs you.</div>}
      </div>
    </div>, win.document.body);
}
