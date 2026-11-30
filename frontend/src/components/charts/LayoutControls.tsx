'use client';
// zzz944 — chart LAYOUTS for /charts: the store hook, the layout picker (name ▾ ● Save), the Indicators panel and the
// TradingView-style legend at the top-left of the chart with an eye toggle per line.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { missingValueText, stripFit } from '@/lib/chart-readability';
import {
  CHART_LAYOUTS_KEY, EXTRA_INFO, EXTRA_TYPES, SPECIAL_EXTRAS, MAX_EXTRAS, MAX_LINES, activeLayout, addExtraBlockedReason, cleanLayout, clearDropped, deleteLayout, droppedNote, mergeLayoutStores, regularExtraCount,
  newExtra, newLayoutId, renameLayout, saveLayout, saveLayoutAs, sameSettings, toggleRow,
  type ChartLayout, type Extra, type ExtraType, type LayoutStore, type LegendRow, type MaLine,
} from '@/lib/chart-layouts';
import { loadLayoutStore, saveLayoutStore } from '@/lib/chart-storage';
import { fmtPrice } from '@/lib/chart-math';
import { patternsOn, withPatterns } from './pattern-view';
import { stageOn, withStage } from './stage-view';
import { setupsOn, withSetups } from './setup-view';
import { accOn, withAcc } from './acc-view';
import { autoLinesOn, withAutoLines } from './auto-lines-view';
import { STAGE_TOOLTIP } from '@/lib/stage-analysis';

// ── store hook ────────────────────────────────────────────────────────────────
const LAYOUT_DRAFT_KEY = 'mc:chart-layout-draft:v1';
/** Saved layouts + the working copy on screen. `dirty` = the working copy differs from the saved layout (● in the picker). */
export function useLayouts() {
  // the /charts workspace renders in the browser only (ssr:false), so storage is read on first render
  const [store, setStore] = useState<LayoutStore>(() => loadLayoutStore());
  // zzz969 — an unsaved indicator change survives a reload (kept as a draft per layout until Save / Undo / switch)
  const [working, setWorking] = useState<ChartLayout>(() => {
    const base = cleanLayout(activeLayout(store));
    try {
      const d = JSON.parse(localStorage.getItem(LAYOUT_DRAFT_KEY) || 'null');
      if (d && d.id === store.activeId && d.working) { const w = cleanLayout(d.working); if (!sameSettings(w, base)) return w; }
    } catch { /* no draft */ }
    return base;
  });
  const lastWritten = useRef('');
  const workingRef = useRef(working);
  useEffect(() => { workingRef.current = working; }, [working]);
  const storeRef = useRef(store);
  useEffect(() => { storeRef.current = store; }, [store]);

  useEffect(() => {
    const json = JSON.stringify(store);
    if (json === lastWritten.current) return;
    lastWritten.current = json;
    saveLayoutStore(store);
  }, [store]);

  // another tab or device changed the layouts: merge, and follow the saved layout unless there are unsaved changes here
  useEffect(() => {
    const reload = () => {
      let raw: string | null = null;
      try { raw = localStorage.getItem(CHART_LAYOUTS_KEY); } catch { return; }
      if (!raw || raw === lastWritten.current) return;
      let parsed: unknown; try { parsed = JSON.parse(raw); } catch { return; }
      const merged = mergeLayoutStores(storeRef.current, parsed);
      const wasClean = sameSettings(workingRef.current, activeLayout(storeRef.current));
      lastWritten.current = JSON.stringify(merged);
      setStore(merged);
      if (wasClean) setWorking(cleanLayout(activeLayout(merged)));
    };
    const onStorage = (e: StorageEvent) => { if (e.key === CHART_LAYOUTS_KEY) reload(); };
    const onRestored = (e: Event) => { const keys = (e as CustomEvent).detail?.keys; if (Array.isArray(keys) && keys.includes(CHART_LAYOUTS_KEY)) reload(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('mc:vault:restored', onRestored);
    return () => { window.removeEventListener('storage', onStorage); window.removeEventListener('mc:vault:restored', onRestored); };
  }, []);

  const saved = activeLayout(store);
  const dirty = !sameSettings(working, saved);
  useEffect(() => {
    try {
      if (dirty) localStorage.setItem(LAYOUT_DRAFT_KEY, JSON.stringify({ id: store.activeId, working, at: Date.now() }));
      else localStorage.removeItem(LAYOUT_DRAFT_KEY);
    } catch { /* drafts are a convenience */ }
  }, [dirty, working, store.activeId]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const switchTo = useCallback((id: string, saveFirst = false) => {
    const base = saveFirst ? saveLayout(storeRef.current, workingRef.current) : storeRef.current;
    const n = { ...base, activeId: id };
    storeRef.current = n; setStore(n); setWorking(cleanLayout(activeLayout(n)));
  }, []);
  const save = useCallback(() => setStore((s) => saveLayout(s, workingRef.current)), []);
  const saveAs = useCallback((name: string) => setStore((s) => saveLayoutAs(s, workingRef.current, name)), []);
  const rename = useCallback((name: string) => setStore((s) => renameLayout(s, s.activeId, name)), []);
  const remove = useCallback(() => {
    const n = deleteLayout(storeRef.current, storeRef.current.activeId);
    storeRef.current = n; setStore(n); setWorking(cleanLayout(activeLayout(n)));
  }, []);
  const revert = useCallback(() => setWorking(cleanLayout(activeLayout(storeRef.current))), []);
  // zzz1044b (F06) — the owner has read the "indicators were not loaded" note: clear it on screen and in the stored layout
  // (save time unchanged, so it never wins a merge over a newer copy from another device)
  const dismissDropped = useCallback(() => {
    setWorking((w) => clearDropped(w));
    setStore((s) => ({ ...s, layouts: s.layouts.map((l) => (l.id === s.activeId ? clearDropped(l) : l)) }));
  }, []);
  return { store, working, setWorking, saved, dirty, switchTo, save, saveAs, rename, remove, revert, dismissDropped };
}

const smallBtn = (active = false): React.CSSProperties => ({
  padding: '4px 10px', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
  border: `1px solid ${active ? 'var(--mc-accent)' : 'var(--mc-border-1)'}`,
  background: active ? 'var(--mc-accent)' : 'var(--mc-bg-1)', color: active ? '#ffffff' : 'var(--mc-text-1)',
});
// zzz1013 — popovers in the chart page's terminal style (radius 10, layered shadow from --ct-shadow, hover via .ct-menu rules)
const menuStyle: React.CSSProperties = { position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 40, minWidth: 230, padding: 4, borderRadius: 10, border: '1px solid var(--mc-border-1)', background: 'var(--mc-bg-0)', boxShadow: 'var(--ct-shadow, 0 8px 24px rgba(0,0,0,.15))' };
const menuItem: React.CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: '7px 10px', border: 'none', background: 'none', color: 'var(--mc-text-1)', fontSize: 13, borderRadius: 6, cursor: 'pointer' };
const groupHead: React.CSSProperties = { fontSize: 11.5, fontWeight: 650, color: 'var(--mc-text-3)', margin: '4px 0 6px' };

// ── layout picker: [Manual Support Resistance ● ▾] [Save] ─────────────────────
export function LayoutPicker({ L }: { L: ReturnType<typeof useLayouts> }) {
  const [open, setOpen] = useState(false);
  const pick = (id: string) => {
    if (id === L.store.activeId) { setOpen(false); return; }
    if (L.dirty) {
      // zzz969 — Save / Discard / Stay instead of a yes-no that only offered to drop the changes
      const ans = window.prompt(`“${L.saved.name}” has unsaved indicator changes.\nType S to save them first, D to discard them, or press Cancel to stay.`, 'S');
      if (ans == null) return;
      const keep = /^s/i.test(ans.trim());
      if (!keep && !/^d/i.test(ans.trim())) return;
      L.switchTo(id, keep); setOpen(false); return;
    }
    L.switchTo(id); setOpen(false);
  };
  return (
    <div className="ct-layout" style={{ position: 'relative', display: 'flex', alignItems: 'center', height: 32, boxSizing: 'border-box', border: '1px solid var(--mc-border-1)', borderRadius: 8, background: 'var(--mc-bg-0)', overflow: 'visible' }}>
      <button type="button" aria-label="Chart layout" title="Chart layouts (indicator sets)" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        style={{ ...smallBtn(), height: 30, background: 'transparent', border: 'none', borderRadius: '8px 0 0 8px', fontSize: 12.5, maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        <span className="ct-layout-label" style={{ color: 'var(--mc-text-4)', fontWeight: 600, marginRight: 6 }}>Layout</span>{L.saved.name}{L.dirty ? <span title="Unsaved changes" style={{ color: 'var(--mc-accent)', marginLeft: 4 }}>●</span> : null} ▾
      </button>
      <button type="button" disabled={!L.dirty} onClick={L.save} title={L.dirty ? `Save these indicators into “${L.saved.name}”` : 'Nothing to save'}
        style={{ ...smallBtn(false), height: 30, border: 'none', borderLeft: '1px solid var(--mc-border-1)', borderRadius: '0 8px 8px 0', fontSize: 12.5, background: L.dirty ? 'var(--mc-accent)' : 'transparent', color: L.dirty ? 'var(--ct-on-accent, #fff)' : 'var(--mc-text-4)', cursor: L.dirty ? 'pointer' : 'default' }}>Save</button>
      {open && (
        <div className="ct-menu" style={menuStyle} onMouseLeave={() => setOpen(false)}>
          <div style={{ padding: '4px 10px', fontSize: 11.5, color: 'var(--mc-text-3)', fontWeight: 650 }}>Layouts</div>
          {L.store.layouts.map((l) => (
            <button key={l.id} type="button" style={{ ...menuItem, fontWeight: l.id === L.store.activeId ? 700 : 400 }} onClick={() => pick(l.id)}>
              {l.id === L.store.activeId ? '✓ ' : ''}{l.name}
            </button>
          ))}
          <div style={{ borderTop: '1px solid var(--mc-border-3)', margin: '4px 0' }} />
          <button type="button" style={menuItem} onClick={() => { const n = window.prompt('Name for the new layout:', `${L.saved.name} copy`); if (n && n.trim()) { L.saveAs(n); setOpen(false); } }}>Save as…</button>
          <button type="button" style={menuItem} onClick={() => { const n = window.prompt('New name for this layout:', L.saved.name); if (n && n.trim()) { L.rename(n); setOpen(false); } }}>Rename…</button>
          {L.dirty && <button type="button" style={menuItem} onClick={() => { L.revert(); setOpen(false); }}>Undo unsaved changes</button>}
          <button type="button" style={{ ...menuItem, color: 'var(--mc-bearish, #DC2626)', opacity: L.store.layouts.length > 1 ? 1 : 0.5 }} disabled={L.store.layouts.length <= 1}
            onClick={() => { if (window.confirm(`Delete the layout “${L.saved.name}”? Drawings are not touched.`)) { L.remove(); setOpen(false); } }}>Delete layout</button>
        </div>
      )}
    </div>
  );
}

// ── Indicators panel ──────────────────────────────────────────────────────────
const input: React.CSSProperties = { width: 58, padding: '4px 6px', borderRadius: 6, border: '1px solid var(--mc-border-1)', background: 'var(--mc-bg-0)', color: 'var(--mc-text-0)', fontSize: 13 };
const linkBtn: React.CSSProperties = { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--mc-text-3)', fontSize: 12, padding: 0 };

/** zzz1000 (CW-05) — after an outside click closes a popover, the rest of that click is swallowed so it cannot place a point of
 *  an unfinished drawing or toggle anything underneath. Installed on the document, it outlives the panel's unmount. */
function swallowRestOfClick(doc: Document) {
  const stop = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  const types = ['mousedown', 'mouseup', 'click', 'touchend'] as const;
  const done = () => { for (const t of types) doc.removeEventListener(t, stop, true); doc.removeEventListener('click', end, true); clearTimeout(timer); };
  const end = () => setTimeout(done, 0);
  for (const t of types) doc.addEventListener(t, stop, true);
  doc.addEventListener('click', end, true);
  const timer = setTimeout(done, 800);
}

/** A non-modal anchored dialog: Escape closes it and puts focus back on the Indicators button; an outside click closes it
 *  without toggling anything. Closing never saves or discards the working layout (Save / Undo do that). */
export function IndicatorsPanel({ L, onClose, triggerRef }: { L: ReturnType<typeof useLayouts>; onClose: () => void; triggerRef?: React.RefObject<HTMLElement | null> }) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  const closeAndReturn = useCallback(() => { closeRef.current(); const t = triggerRef?.current; if (t) setTimeout(() => t.focus(), 0); }, [triggerRef]);
  useEffect(() => {
    const doc = panelRef.current?.ownerDocument || document;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // a native <select> list or colour picker open inside the panel handles its own Escape first
      e.stopPropagation(); e.preventDefault();
      closeAndReturn();
    };
    const onDown = (e: Event) => {
      const t = e.target as Node | null;
      if (!t || panelRef.current?.contains(t) || triggerRef?.current?.contains(t)) return;   // the trigger toggles by itself
      e.stopPropagation(); e.preventDefault();
      swallowRestOfClick(doc);
      closeRef.current();
    };
    doc.addEventListener('keydown', onKey, true);
    doc.addEventListener('pointerdown', onDown, true);
    return () => { doc.removeEventListener('keydown', onKey, true); doc.removeEventListener('pointerdown', onDown, true); };
  }, [closeAndReturn, triggerRef]);
  const w = L.working;
  const setW = (fn: (l: ChartLayout) => ChartLayout) => L.setWorking((cur) => cleanLayout(fn(cur)));
  const setLine = (id: string, patch: Partial<MaLine>) => setW((l) => ({ ...l, lines: l.lines.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const setExtra = (id: string, patch: Partial<Extra>) => setW((l) => ({ ...l, extras: l.extras.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const [adding, setAdding] = useState('');
  const add = (what: string) => {
    if (what === 'EMA' || what === 'SMA') setW((l) => ({ ...l, lines: [...l.lines, { id: newLayoutId('m'), kind: what, period: 200, color: '#607D8B', on: true }] }));
    else if (what) setW((l) => (addExtraBlockedReason(l, what as ExtraType) ? l : { ...l, extras: [...l.extras, newExtra(what as ExtraType)] }));
    setAdding('');
  };
  return (
    <div ref={panelRef} id="mc-indicators-panel" role="dialog" aria-modal="false" aria-labelledby="mc-indicators-title" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 40, width: 'min(340px, calc(100vw - 24px))', maxHeight: '75vh', overflowY: 'auto', padding: 14, borderRadius: 12, border: '1px solid var(--mc-border-1)', background: 'var(--mc-bg-0)', boxShadow: 'var(--ct-shadow, 0 8px 24px rgba(0,0,0,0.15))', fontSize: 13, color: 'var(--mc-text-1)', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontWeight: 700, color: 'var(--mc-text-0)' }}>
        <span id="mc-indicators-title">Indicators — {L.saved.name}{L.dirty ? ' ●' : ''}</span>
        <button type="button" onClick={closeAndReturn} aria-label="Close indicators" title="Close (Esc). Unsaved changes stay until Save or Undo." style={{ ...linkBtn, fontSize: 16 }}>×</button>
      </div>
      <div style={groupHead}>Moving averages</div>
      {w.lines.map((x) => (
        <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
          <input type="checkbox" checked={x.on} onChange={(e) => setLine(x.id, { on: e.target.checked })} aria-label={`Show ${x.kind} ${x.period}`} />
          <select value={x.kind} onChange={(e) => setLine(x.id, { kind: e.target.value === 'SMA' ? 'SMA' : 'EMA' })} style={{ ...input, width: 62 }} aria-label="Average type">
            <option value="EMA">EMA</option><option value="SMA">SMA</option>
          </select>
          <input type="number" min={1} max={500} value={x.period} onChange={(e) => setLine(x.id, { period: Number(e.target.value) || x.period })} style={input} aria-label="Length" />
          <input type="color" value={x.color} onChange={(e) => setLine(x.id, { color: e.target.value })} aria-label="Colour" style={{ width: 30, height: 24, border: 'none', background: 'transparent', padding: 0 }} />
          <button type="button" style={{ ...linkBtn, marginLeft: 'auto' }} onClick={() => setW((l) => ({ ...l, lines: l.lines.filter((y) => y.id !== x.id) }))} aria-label={`Remove ${x.kind} ${x.period}`}>remove</button>
        </div>
      ))}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '8px 0', paddingTop: 8, borderTop: '1px solid var(--mc-border-3)' }}>
        <input type="checkbox" checked={w.volume.on} onChange={(e) => setW((l) => ({ ...l, volume: { ...l.volume, on: e.target.checked } }))} aria-label="Show volume" />
        <span>Volume, average of</span>
        <input type="number" min={1} max={200} value={w.volume.avg} onChange={(e) => setW((l) => ({ ...l, volume: { ...l.volume, avg: Number(e.target.value) || l.volume.avg } }))} style={{ ...input, width: 50 }} aria-label="Volume average length" />
        <span>bars</span>
      </div>
      {/* zzz982 — chart-pattern detection, one line at the top of the chart (zzz1015: Auto = D / W / M together) */}
      <div style={{ margin: '8px 0', paddingTop: 8, borderTop: '1px solid var(--mc-border-3)' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={patternsOn(w)} onChange={(e) => setW((l) => withPatterns(l, e.target.checked))} aria-label="Automate chart patterns" />
          <b style={{ fontWeight: 600 }}>📐 Automate chart patterns</b>
        </label>
        <div style={{ paddingLeft: 22, marginTop: 2, fontSize: 12, color: 'var(--mc-text-3)' }}>
          Names the pattern the chart is forming (flat base, cup with handle, VCP, flags, double bottom, head &amp; shoulders …) in one line at the top of the chart, with its pivot, and draws it. Analysis Auto reads daily, weekly and monthly bars and leads with the most relevant current structure; D / W / M pick one.
        </div>
      </div>
      {/* zzz987 — Stage Analysis (TheWrap method): our own version from the published rules */}
      <div style={{ margin: '8px 0', paddingTop: 8, borderTop: '1px solid var(--mc-border-3)' }} title={STAGE_TOOLTIP}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={stageOn(w)} onChange={(e) => setW((l) => withStage(l, e.target.checked))} aria-label="Stage Analysis (TheWrap method)" />
          <b style={{ fontWeight: 600 }}>Stage Analysis (TheWrap method)</b>
        </label>
        <div style={{ paddingLeft: 22, marginTop: 2, fontSize: 12, color: 'var(--mc-text-3)' }}>
          Weekly stages 1–4 as coloured bands (blue basing, green advancing, blue topping, red declining), the SATA score out of 10 and a Mansfield RS pane against the S&amp;P 500 / Nifty 50. Our own version that follows the published rules — not the original script.
        </div>
      </div>
      {/* zzz1022 — Trader setups: our own version of the published rules (lib/setups) */}
      <div style={{ margin: '8px 0', paddingTop: 8, borderTop: '1px solid var(--mc-border-3)' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={setupsOn(w)} onChange={(e) => setW((l) => withSetups(l, e.target.checked))} aria-label="Trader setups" />
          <b style={{ fontWeight: 600 }}>Trader setups</b>
        </label>
        <div style={{ paddingLeft: 22, marginTop: 2, fontSize: 12, color: 'var(--mc-text-3)' }}>
          Tags on the candles where a well-known trader&apos;s setup fired (3 weeks tight, Darvas box, Donchian breakouts, TTM squeeze, episodic pivot, gap-ups, momentum burst, wedge pop, Holy Grail, spring …), the latest Darvas boxes and a status line; a squeeze pane on request. Read on the candles on screen (D / W / M). Our own version of the published rules.
        </div>
      </div>
      {/* zzz1025 — Auto trendlines & levels: lines with 3 or more touches (lib/auto-lines), on by default */}
      <div style={{ margin: '8px 0', paddingTop: 8, borderTop: '1px solid var(--mc-border-3)' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={autoLinesOn(w)} onChange={(e) => setW((l) => withAutoLines(l, e.target.checked))} aria-label="Auto trendlines & levels" />
          <b style={{ fontWeight: 600 }}>Auto trendlines &amp; levels</b>
        </label>
        <div style={{ paddingLeft: 22, marginTop: 2, fontSize: 12, color: 'var(--mc-text-3)' }}>
          Draws trendlines and horizontal support / resistance where price turned 3 or more times (2 touches are never shown), with a ring on every touch and the touch count on the right edge. Found separately on the daily, weekly and monthly candles on screen; broken lines turn grey.
        </div>
      </div>
      {/* zzz1046b — Volume & accumulation: the big players' footprint in price and volume (lib/accumulation), off by default */}
      <div style={{ margin: '8px 0', paddingTop: 8, borderTop: '1px solid var(--mc-border-3)' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={accOn(w)} onChange={(e) => setW((l) => withAcc(l, e.target.checked))} aria-label="Volume & accumulation (institutional footprint)" />
          <b style={{ fontWeight: 600 }}>Volume &amp; accumulation (institutional footprint)</b>
        </label>
        <div style={{ paddingLeft: 22, marginTop: 2, fontSize: 12, color: 'var(--mc-text-3)' }}>
          Small marks on the volume bars where big volume pushed price up and closed near the high (green ▲, a volume breakout ◆), pushed it down (red ▼) or stalled (amber ●), a money-flow pane (Chaikin Money Flow 21) and an A–E grade in a status chip. Read on the completed candles on screen (D / W / M). It shows heavy buying or selling, not who did it — our own version of the published O&apos;Neil / Wyckoff rules.
        </div>
      </div>
      {w.extras.some((x) => !SPECIAL_EXTRAS.has(x.type)) && <div style={{ ...groupHead, margin: '8px 0 4px', paddingTop: 8, borderTop: '1px solid var(--mc-border-3)' }}>Other indicators</div>}
      {w.extras.filter((x) => !SPECIAL_EXTRAS.has(x.type)).map((x) => {
        const info = EXTRA_INFO[x.type];
        return (
          <div key={x.id} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={x.on} onChange={(e) => setExtra(x.id, { on: e.target.checked })} aria-label={`Show ${info.label}`} />
              <b style={{ fontWeight: 600 }}>{info.label}</b>
              {x.type !== 'ST' && <input type="color" value={x.color} onChange={(e) => setExtra(x.id, { color: e.target.value })} aria-label={`${info.label} colour`} style={{ width: 30, height: 22, border: 'none', background: 'transparent', padding: 0 }} />}
              <button type="button" style={{ ...linkBtn, marginLeft: 'auto' }} onClick={() => setW((l) => ({ ...l, extras: l.extras.filter((y) => y.id !== x.id) }))} aria-label={`Remove ${info.label}`}>remove</button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4, paddingLeft: 22 }}>
              {info.names.map((n, i) => (
                <label key={n} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--mc-text-3)' }}>{n}
                  <input type="number" step={info.min[i] < 1 ? 0.1 : 1} min={info.min[i]} max={info.max[i]} value={x.params[i]} aria-label={`${info.label} ${n}`}
                    onChange={(e) => { const v = Number(e.target.value); if (!Number.isFinite(v)) return; const p = x.params.slice(); p[i] = v; setExtra(x.id, { params: p }); }} style={input} />
                </label>
              ))}
            </div>
          </div>
        );
      })}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--mc-border-3)' }}>
        <select aria-label="Add an indicator" value={adding} onChange={(e) => add(e.target.value)} style={{ ...input, width: 'auto', flex: 1 }}>
          <option value="">+ Add an indicator…</option>
          {w.lines.length < MAX_LINES && <option value="EMA">EMA line</option>}
          {w.lines.length < MAX_LINES && <option value="SMA">SMA line</option>}
          {/* zzz1044b (F06) — at the limit the indicators stay listed, greyed out with the reason (they used to vanish) */}
          {EXTRA_TYPES.filter((t) => !SPECIAL_EXTRAS.has(t)).map((t) => {
            const why = addExtraBlockedReason(w, t);
            return <option key={t} value={t} disabled={!!why} title={why || undefined}>{why ? `${EXTRA_INFO[t].label} — ${why}` : EXTRA_INFO[t].label}</option>;
          })}
        </select>
      </div>
      {regularExtraCount(w) >= MAX_EXTRAS && (
        <div role="note" style={{ marginTop: 6, fontSize: 12, color: 'var(--mc-text-3)' }}>
          Limit {MAX_EXTRAS} indicators reached — remove one to add another. The {SPECIAL_EXTRAS.size} analysis overlays above do not count toward it.
        </div>
      )}
      {droppedNote(w) && (
        <div role="status" style={{ marginTop: 6, padding: '6px 8px', borderRadius: 6, fontSize: 12, border: '1px solid var(--mc-warning, #F59E0B)', color: 'var(--mc-text-1)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          <span style={{ flex: 1 }}>{droppedNote(w)}</span>
          <button type="button" style={linkBtn} onClick={L.dismissDropped} aria-label="Dismiss the not-loaded note">ok</button>
        </div>
      )}
      <div style={{ marginTop: 8, color: 'var(--mc-text-3)', fontSize: 12 }}>
        Changes show at once; press <b>Save</b> next to the layout name to keep them in “{L.saved.name}”. A day-by-day VWAP needs bars inside the day, so it is not offered; the anchored IPO VWAP and Earnings VWAP (from the listing day / the latest results) work on daily bars and are in the list.
      </div>
    </div>
  );
}

// ── legend at the top-left of the chart ───────────────────────────────────────
const SR_ONLY: React.CSSProperties = { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 };
const LEGEND_BTN: React.CSSProperties = { display: 'inline-grid', placeItems: 'center', background: 'none', border: 'none', cursor: 'pointer', padding: '0 2px', color: 'var(--mc-text-3)', lineHeight: 1, pointerEvents: 'auto' };

export function IndicatorLegend({ rows, valueOf, onToggle, onRemove, decimals, decimalsOf, colorOf = (c: string) => c, textOf = (c: string) => c, top = 28, compact = false, onCompact, neededOf, has, stale = false }: {
  /** zzz1022 — px from the top of the chart (lower when a second status line sits above it) */
  top?: number;
  rows: LegendRow[]; valueOf: (row: LegendRow) => (number | null)[]; onToggle: (id: string) => void; decimals: number; decimalsOf?: (row: LegendRow) => number; colorOf?: (c: string) => string;
  /** zzz1019 — the × on a row: remove the line / indicator from the chart (as TradingView's legend "Remove") */
  onRemove?: (id: string) => void;
  /** zzz967 (UI-01) — readable text colour for a line colour (the swatch keeps the line colour itself) */
  textOf?: (c: string) => string;
  /** zzz1045c — one strip (names + latest values on one line, the rest behind "+N"); the full list stays for screen readers */
  compact?: boolean;
  /** zzz1045c — the viewer switched between the strip and the full legend (remembered by the page) */
  onCompact?: (compact: boolean) => void;
  /** zzz1045c — bars each value needs; with `has` (bars up to the bar shown) an empty value reads "— (needs 200 bars, has 120)" */
  neededOf?: (row: LegendRow) => (number | null)[];
  has?: number;
  /** zzz1045c — the values are from the chart shown before (a new symbol / timeframe is loading): dimmed */
  stale?: boolean;
}) {
  // zzz1035 — hidden lines fold into one "+N hidden" row (owner: messy chart); click it to list them with their eye / ×
  const [showHidden, setShowHidden] = useState(false);
  // zzz1045c — the strip: every visible row is measured in an invisible copy, then as many as fit on one line are shown
  const boxRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const [fit, setFit] = useState<{ shown: number; more: number }>({ shown: 99, more: 0 });
  const [tick, setTick] = useState(0);
  const hiddenN = rows.filter((r) => !r.on).length;
  // what the strip shows (names and the values on screen): measured again whenever it changes or the chart is resized
  const stripSig = compact ? rows.filter((r) => r.on).map((r) => `${r.label}=${valueOf(r).join(',')}`).join('|') : '';
  useLayoutEffect(() => {
    if (!compact) return;
    const box = boxRef.current, meas = measureRef.current;
    if (!box || !meas) return;
    const kids = Array.from(meas.children) as HTMLElement[];
    const moreEl = kids.pop();
    const next = stripFit(kids.map((k) => k.offsetWidth), Math.max(0, box.clientWidth - 26), moreEl?.offsetWidth || 34, 10, hiddenN);
    if (next.shown !== fit.shown || next.more !== fit.more) setFit(next);
  }, [compact, hiddenN, stripSig, tick, fit.shown, fit.more]);
  useEffect(() => {
    const box = boxRef.current;
    if (!compact || !box || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setTick((t) => t + 1));
    ro.observe(box);
    return () => ro.disconnect();
  }, [compact]);
  if (!rows.length) return null;
  const shownRows = showHidden ? rows : rows.filter((r) => r.on);
  const textOfValue = (r: LegendRow, v: number | null, i: number) => (v != null ? fmtPrice(v, decimalsOf ? decimalsOf(r) : decimals) : missingValueText(neededOf?.(r)?.[i] ?? null, has ?? Number.POSITIVE_INFINITY));
  const valueChips = (r: LegendRow, vals: (number | null)[]) => vals.map((v, i) => {
    const lineC = colorOf(r.series[i]?.color || (r.label.startsWith('MACD') && i === 1 ? '#FF6D00' : r.color));
    return (
      <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: textOf(lineC), fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
        <span aria-hidden style={{ width: 8, height: 8, borderRadius: 2, background: lineC, display: 'inline-block' }} />
        {v != null ? fmtPrice(v, decimalsOf ? decimalsOf(r) : decimals) : <span style={{ fontWeight: 500, color: 'var(--mc-text-3)' }}>{textOfValue(r, v, i)}</span>}
      </span>
    );
  });
  const dim: React.CSSProperties = stale ? { opacity: 0.35, filter: 'grayscale(1)', transition: 'opacity .12s' } : {};
  if (compact) {
    const visible = rows.filter((r) => r.on);
    const n = Math.min(fit.shown, visible.length);
    const folded = visible.slice(n).map((r) => r.label).concat(hiddenN ? [`${hiddenN} hidden`] : []);
    const item = (r: LegendRow, k?: string) => (
      <span key={k ?? r.id} className="mc-legend-item" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flex: '0 0 auto', whiteSpace: 'nowrap' }}>
        <span style={{ fontWeight: 650, color: 'var(--mc-text-0)' }}>{r.label}</span>
        {valueChips(r, valueOf(r))}
      </span>
    );
    return (
      <div ref={boxRef} className="mc-legend mc-legend-strip" data-testid="legend-strip" aria-busy={stale || undefined}
        style={{ position: 'absolute', left: 8, right: 92, top, zIndex: 5, display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, lineHeight: '18px', whiteSpace: 'nowrap', overflow: 'hidden', pointerEvents: 'none', color: 'var(--mc-text-1)', ...dim }}>
        {/* an invisible copy of every item, to measure what fits on one line */}
        <div ref={measureRef} aria-hidden style={{ position: 'absolute', visibility: 'hidden', left: 0, top: 0, display: 'flex', gap: 10, whiteSpace: 'nowrap' }}>
          {visible.map((r) => item(r, `m-${r.id}`))}
          <span style={{ fontSize: 11.5, padding: '0 4px' }}>+{visible.length + hiddenN}</span>
        </div>
        <div aria-hidden style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, overflow: 'hidden' }}>{visible.slice(0, n).map((r) => item(r))}</div>
        {fit.more > 0 && (
          <button type="button" data-testid="legend-strip-more" onClick={() => onCompact?.(false)} aria-label={`Show the full legend (${fit.more} more)`}
            title={`Show the full legend: ${folded.join(', ')}`} style={{ ...LEGEND_BTN, fontSize: 11.5, fontWeight: 650, padding: '0 4px', flex: '0 0 auto' }}>+{fit.more}</button>
        )}
        <button type="button" data-testid="legend-expand" onClick={() => onCompact?.(false)} aria-expanded={false} aria-label="Show the full legend" title="Show the full legend (one line per indicator, with its eye and ×)"
          style={{ ...LEGEND_BTN, flex: '0 0 auto' }}>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 6l4 4 4-4" /></svg>
        </button>
        {/* the full list for screen readers: every line with its value, hidden lines included */}
        <ul aria-label="Indicators on the chart" data-testid="legend-sr-list" style={SR_ONLY}>
          {rows.map((r) => <li key={`sr-${r.id}`}>{r.label}: {r.on ? valueOf(r).map((v, i) => textOfValue(r, v, i)).join(', ') || 'shown' : 'hidden'}</li>)}
        </ul>
      </div>
    );
  }
  return (
    <div className="mc-legend" data-testid="legend-full" aria-busy={stale || undefined} style={{ position: 'absolute', left: 8, top, zIndex: 5, display: 'flex', flexDirection: 'column', gap: 1, fontSize: 12, pointerEvents: 'none', ...dim }}>
      {shownRows.map((r) => {
        const vals = r.on ? valueOf(r) : [];
        return (
          <div key={r.id} className="mc-legend-row" style={{ display: 'flex', alignItems: 'center', gap: 6, pointerEvents: 'none', color: r.on ? 'var(--mc-text-1)' : 'var(--mc-text-4)', lineHeight: '18px' }}>
            <span style={{ fontWeight: 650, color: r.on ? 'var(--mc-text-0)' : undefined }}>{r.label}</span>
            {r.pane && r.on && <span style={{ color: 'var(--mc-text-3)' }}>(lower pane)</span>}
            {!r.pane && r.on && <span style={{ color: 'var(--mc-text-3)' }}>close</span>}
            {!r.on && <span>(hidden)</span>}
            {valueChips(r, vals)}
            {r.source !== 'volume' && <button type="button" onClick={() => onToggle(r.id)} aria-label={`${r.on ? 'Hide' : 'Show'} ${r.label}`} title={r.on ? 'Hide this line' : 'Show this line'}
              style={{ display: 'inline-grid', placeItems: 'center', background: 'none', border: 'none', cursor: 'pointer', padding: '0 2px', color: 'var(--mc-text-3)', lineHeight: 1, pointerEvents: 'auto' }}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.35} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                {r.on ? <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 10a2 2 0 100-4 2 2 0 000 4z" /> : <path d="M2 2l12 12M6.6 3.7A6.5 6.5 0 018 3.5c4 0 6.5 4.5 6.5 4.5a11 11 0 01-1.9 2.4M4 5.2A11 11 0 001.5 8S4 12.5 8 12.5a6.4 6.4 0 002.7-.6" />}
              </svg></button>}
            {onRemove && (
              <button type="button" className="mc-legend-x" onClick={() => onRemove(r.id)} aria-label={`Remove ${r.label}`} title={`Remove ${r.label} from the chart (Indicators ▾ adds it back; Save keeps the change in the layout)`}
                style={LEGEND_BTN}>
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden><path d="M4 4l8 8M12 4l-8 8" /></svg>
              </button>
            )}
          </div>
        );
      })}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {hiddenN ? (
          <button type="button" data-testid="legend-hidden-toggle" onClick={() => setShowHidden((v) => !v)} aria-expanded={showHidden}
            title={showHidden ? 'Fold the hidden lines away' : 'Show the hidden lines (to turn one back on or remove it)'}
            style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: '0 0', cursor: 'pointer', color: 'var(--mc-text-3)', fontSize: 11.5, lineHeight: '18px', pointerEvents: 'auto' }}>
            {showHidden ? '− fold hidden' : `+${hiddenN} hidden`}
          </button>
        ) : null}
        {onCompact && (
          <button type="button" data-testid="legend-collapse" onClick={() => onCompact(true)} aria-expanded aria-label="Fold the legend into one line" title="Fold the legend into one line (names and latest values)"
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--mc-text-3)', fontSize: 11.5, lineHeight: '18px', pointerEvents: 'auto' }}>▴ one line</button>
        )}
      </div>
    </div>
  );
}
export { toggleRow };
