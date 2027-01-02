'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {AdrValue} from '@/components/AdrBadge';
import {useStageTwo, StageTwoControl, type StageGate} from '@/components/StageTwoFilter';
import { itemKey, copySymbolText, type WlItem } from '@/lib/chart-watchlist';
import type { ScanItem } from '@/lib/command-center/watchlist-scans';
import { useWatchlistScans } from '@/components/command-center/useWatchlistScans';
import { scanStyles } from './scan-watchlist-css';

type Market = 'IN' | 'US' | 'ALL';
type Sort = 'matches' | 'name' | 'change';
type Props = {
  stage?: StageGate; embedded?: boolean;
  onPick: (item: WlItem, rows: WlItem[], selection: string[]) => void;
  onClose: () => void;
  wide?: boolean;
  currentKey?: string;
  initial?: string;
  onAdd?: (item: WlItem) => void;
  isSaved?: (item: WlItem) => boolean;
  isSaving?: (item: WlItem) => boolean;
  canAdd?: boolean;
};
const firstSelection = (initial?: string) => {
  if (initial === 'all') return ['all'];
  const keys = new Set(initial?.split(',').filter(k => /^(IN|US):.+/.test(k)));
  return keys.size ? Array.from(keys) : ['favorites'];
};
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const byName = (a: ScanItem, b: ScanItem) => a.t.localeCompare(b.t) || itemKey(a).localeCompare(itemKey(b));
const price = (r: ScanItem) => finite(r.px) && r.px > 0
  ? (r.m === 'IN' ? '₹' : '$') + r.px.toLocaleString(r.m === 'IN' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: r.px < 1 ? 4 : 2 })
  : '—';
const pct = (n: number | null | undefined) => finite(n) ? (n > 0 ? '+' : '') + n.toFixed(2) + '%' : '—';
const controls = 'input,textarea,select,[contenteditable="true"],[role="textbox"],[role="menu"],[role="listbox"],[role="slider"],[role="combobox"]';
const modal = 'dialog[open],[aria-modal="true"],[role="dialog"]';
const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

// Separate from both saved watchlist stores. Even a very broad scan browses only
// the supplied snapshot. Opening a chart preserves the full filtered order.
export default function ScanWatchlist({ onPick, onClose, wide = false, currentKey, initial, onAdd, isSaved, isSaving, canAdd = true, stage:provided, embedded }: Props) {
  const localStage=useStageTwo('ALL',provided?'':'charts-watchlist');
  const stage=provided??localStage;
  const [copied,setCopied]=useState('');
  const [selection, select] = useState(() => firstSelection(initial));
  const [market, setMarket] = useState<Market>('ALL');
  const [draft, setDraft] = useState<string[] | null>(null);
  const [query, search] = useState('');
  const [sort, setSort] = useState<Sort>('matches');
  const [overlap, setOverlap] = useState(false);
  const [page, setPage] = useState(0);
  const { favorites, items, errors, asOf, loading, refresh } = useWatchlistScans(selection, market);
  const main = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef('');
  const size = wide ? 60 : 40;
  const combined = selection.length > 1;
  const individual = !combined && selection[0] !== 'all' && selection[0] !== 'favorites';
  const emptyFavorites = selection[0] === 'favorites' && !favorites.length;
  const active = individual ? favorites.find(f => f.key === selection[0]) : null;
  const draftKeys = draft?.filter(k => favorites.some(f => f.key === k)) || [];
  const matching = useMemo(() => {
    const term = query.trim().toLowerCase();
    return items.filter(it =>
      (market === 'ALL' || market === it.m) && stage.pass(it.t,it.m,it.x) &&
      (!overlap || it.screens.length > 1) &&
      (!term || [it.t, it.n, it.sec].some(x => x?.toLowerCase().includes(term)))
    ).sort((a, b) => {
      if (sort === 'matches') return b.screens.length - a.screens.length || byName(a, b);
      if (sort === 'change') {
        if (finite(a.chg) && finite(b.chg)) return b.chg - a.chg || byName(a, b);
        if (finite(a.chg) !== finite(b.chg)) return finite(a.chg) ? -1 : 1;
      }
      return byName(a, b);
    });
  }, [items, market, overlap, query, sort, stage]);
  const symbols=stage.enabled?matching.map(copySymbolText).join(','):'';
  const pages = Math.ceil(matching.length / size);
  const shown = Math.max(0, Math.min(page, pages - 1));
  const pageItems = matching.slice(shown * size, (shown + 1) * size);
  const pick = (it: WlItem) => onPick(it, matching, selection);
  const movePage = (next: number) => {
    setPage(next);
    if (body.current) body.current.scrollTop = 0;
  };
  function choose(keys: string[]) {
    select(keys);
    setDraft(null);
    search('');
    setOverlap(false);
    movePage(0);
    // An explicit cross-market selection should show all the chosen screens.
    if (keys[0] !== 'all' && keys[0] !== 'favorites' && market !== 'ALL' && keys.some(k => !k.startsWith(market + ':'))) setMarket('ALL');
  }
  const jump = (index: number) => {
    if (index < 0 || index >= matching.length) return;
    pendingFocus.current = itemKey(matching[index]);
    const next = Math.floor(index / size);
    if (next !== shown) setPage(next);
    else {
      body.current?.querySelectorAll<HTMLButtonElement>('[data-open-scan-key]')[index % size]?.focus();
      pendingFocus.current = '';
    }
  };
  const keyOnRow = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const target = e.key === 'Home' ? 0 : e.key === 'End' ? matching.length - 1 :
      e.key === 'ArrowDown' ? index + 1 : e.key === 'ArrowUp' ? index - 1 : null;
    if (target == null) return;
    e.preventDefault();
    e.stopPropagation();
    if (!matching[target]) return;
    jump(target);
    if (!wide) pick(matching[target]);
  };
  useEffect(() => {
    if (!pendingFocus.current) return;
    const destination = Array.from(body.current?.querySelectorAll<HTMLButtonElement>('[data-open-scan-key]') || [])
      .find(el => el.dataset.openScanKey === pendingFocus.current);
    destination?.focus();
    pendingFocus.current = '';
  }, [shown]);
  // Only react to a change in chart selection, not every paginated render.
  const currentIndex = currentKey ? matching.findIndex(it => itemKey(it) === currentKey) : -1;
  useEffect(() => {
    if (wide || currentIndex < 0) return;
    const frame = requestAnimationFrame(() => setPage(Math.floor(currentIndex / size)));
    return () => cancelAnimationFrame(frame);
  }, [currentKey, currentIndex, size, wide]);
  useEffect(() => {
    if (wide || currentIndex < 0) return;
    const el = body.current?.querySelector<HTMLElement>('[aria-current=true]');
    if (el && body.current) {
      const row = el.getBoundingClientRect(), viewport = body.current.getBoundingClientRect();
      if (row.top < viewport.top) body.current.scrollTop -= viewport.top - row.top;
      if (row.bottom > viewport.bottom) body.current.scrollTop += row.bottom - viewport.bottom;
    }
  }, [shown, currentIndex, wide]);
  useEffect(() => {
    if (wide || !matching.length || draft) return;
    function keyboard(e: KeyboardEvent) {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;
      const root = main.current;
      if (!root || document.hidden || !visible(root) || root.closest('[inert],[aria-hidden=true]')) return;
      const target = e.target instanceof Element ? e.target : document.activeElement;
      if (target?.closest(controls + ',button,a,summary') || (target instanceof HTMLElement && target.isContentEditable)) return;
      if (Array.from(document.querySelectorAll(modal)).some(el => !el.contains(root) && visible(el))) return;
      const next = currentIndex < 0 ? (e.key === 'ArrowDown' ? 0 : matching.length - 1) : currentIndex + (e.key === 'ArrowDown' ? 1 : -1);
      if (!matching[next]) return;
      e.preventDefault();
      onPick(matching[next], matching, selection);
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [wide, draft, currentIndex, matching, onPick, selection]);

  const filters = !!(stage.enabled || query || overlap || market !== 'ALL');
  return <section className={'wlscan' + (wide ? ' wlscan-wide' : ' wlscan-compact')} aria-label="Command Center watchlist" data-testid="scan-watchlist" ref={main}>
    <style>{scanStyles}</style>
    <div className="wlscan-tools">
      <div className="wlscan-title">
        <strong>Command Center</strong>
        <button type="button" className="wlscan-text" onClick={onClose}>Back to Watchlist</button>
      </div>
      <div className="wlscan-line">
        <select aria-label="Command Center screen" value={combined ? 'custom' : selection[0]} onChange={e => choose([e.target.value])}>
          <option value="favorites">★ All favourites ({favorites.length})</option>
          <option value="all">All Command Center screens</option>
          {combined && <option value="custom">{selection.length} chosen screens</option>}
          {individual && !active && <option value={selection[0]}>{selection[0]}</option>}
          {(['IN','US'] as const).map(m => {
            const group = favorites.filter(f => f.market === m);
            return group.length > 0 && <optgroup key={m} label={m === 'IN' ? 'India favourites' : 'US favourites'}>
              {group.map(f => <option key={f.key} value={f.key}>{m} · {f.name}</option>)}
            </optgroup>;
          })}
        </select>
        <button type="button" aria-expanded={!!draft} onClick={() => setDraft(draft ? null : combined || individual ? selection : [])}>Combine</button>
      </div>
      {draft && <div className="wlscan-combine" onKeyDown={e => { if(e.key==='Escape'){ e.stopPropagation();setDraft(null); } }}>
        {favorites.length ? <>
          <span>Show stocks matching any chosen screen.</span>
          <div className="wlscan-bulk">
            <button type="button" className="wlscan-text" onClick={() => setDraft(favorites.map(f => f.key))}>Select all</button>
            <button type="button" className="wlscan-text" onClick={() => setDraft([])}>Clear</button>
          </div>
          <div className="wlscan-choices">{favorites.map(f => <label key={f.key}>
            <input type="checkbox" aria-label={'Combine '+f.key} checked={draft.includes(f.key)} onChange={e => setDraft(e.target.checked ? [...draft,f.key] : draft.filter(k => k !== f.key))}/>
            <span>{f.market} · {f.name}</span>
          </label>)}</div>
          <div className="wlscan-line">
            <button type="button" className="wlscan-primary" disabled={!draftKeys.length} onClick={() => choose(draftKeys)}>Apply ({draftKeys.length})</button>
            <button type="button" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </> : <a href="/command-center">Star screens in Command Center ↗</a>}
      </div>}
      {combined && !draft && <div className="wlscan-selection">{selection.map(k => {
        const f = favorites.find(x => x.key === k);
        return f ? f.market+' '+f.name : k;
      }).join(' · ')}</div>}
      <div className="wlscan-line wlscan-markets">
        <div role="group" aria-label="Filter by market">{(['ALL','IN','US'] as const).map(m =>
          <button key={m} type="button" aria-pressed={market === m} disabled={!!active && m !== 'ALL' && m !== active.market} onClick={() => {setMarket(m);movePage(0);}}>{m === 'ALL' ? 'All' : m === 'IN' ? 'India' : 'US'}</button>
        )}</div>
        <label title="Only stocks matching at least two selected screens"><input type="checkbox" checked={overlap} disabled={individual} onChange={e => {setOverlap(e.target.checked);movePage(0);}}/>2+ screens</label>
      </div>
      {!embedded&&<StageTwoControl gate={stage}/>}
      <div className="wlscan-line wlscan-filters">
        <input type="search" aria-label="Search screened stocks" placeholder={wide ? 'Symbol, company or sector' : 'Find stocks'} value={query} onChange={e => {search(e.target.value);movePage(0);}}/>
        <select aria-label="Sort screened stocks" value={sort} onChange={e => {setSort(e.target.value as Sort);movePage(0);}}>
          <option value="matches">Most matches</option>
          <option value="change">Day gain</option>
          <option value="name">Symbol A–Z</option>
        </select>
      </div>
    </div>
    <div className="wlscan-info">
      <span role="status">{stage.loading?'Checking weekly stage…':loading ? (items.length ? 'Updating…' : 'Loading screens…') :
        <><b>{matching.length.toLocaleString()} {matching.length === 1 ? 'stock' : 'stocks'}</b>{errors.length > 0 && items.length > 0 && ' · partial results'}</>}</span>
      <button type="button" className="wlscan-text" disabled={loading} onClick={refresh}>{errors.length ? 'Retry' : 'Refresh'}</button>
      {symbols&&<button type="button" className="wlscan-text" onClick={async()=>{
        try{await navigator.clipboard.writeText(symbols);setCopied(symbols);}
        catch{window.prompt('Copy these symbols',symbols);}
      }}>{copied===symbols?'Copied':'Copy matches'}</button>}
      {wide && !!matching.length && <button type="button" className="wlscan-primary" data-testid="scan-open-charts" onClick={() => pick(matching[0])}>Browse in Charts</button>}
    </div>
    {!!asOf.length && <div className="wlscan-note">Snapshot · {asOf.join(' · ')}</div>}
    {!!errors.length && <div className="wlscan-alert" role="alert">
      {errors[0]}{errors.length > 1 && <details><summary>{errors.length - 1} more</summary>{errors.slice(1).map((text,i) => <div key={i}>{text}</div>)}</details>}
    </div>}
    {!loading && !stage.loading && !matching.length && <div className="wlscan-empty">
      {errors.length && !items.length ? 'Results unavailable. Retry or choose another screen.' :
        emptyFavorites ? <>Star a screen in <a href="/command-center">Command Center ↗</a> or choose <button type="button" className="wlscan-text" onClick={() => choose(['all'])}>All screens</button>.</> :
        filters ? <>No stocks match these filters. <button type="button" className="wlscan-text" onClick={() => {search('');setMarket('ALL');setOverlap(false);if(stage.enabled)stage.toggle();movePage(0);}}>Reset filters</button></> :
        'No stocks meet this screen in the latest snapshot.'}
    </div>}
    {wide && !!matching.length && <div className="wlscan-columns" aria-hidden="true">
      <span>Company <span>Price · day change · ADR</span></span><span>Matching screens</span><span>My Watchlist</span>
    </div>}
    <div ref={body} className="wlscan-body">
      {pageItems.map((it,i) => {
        const key = itemKey(it), saved = isSaved?.(it), saving = isSaving?.(it);
        return <div key={key} className="wlscan-row" data-scan-key={key} aria-current={key===currentKey || undefined}>
          <button type="button" data-open-scan-key={key} className="wlscan-open" onClick={() => pick(it)} onKeyDown={e => keyOnRow(e,shown*size+i)}
            aria-label={'Open '+it.t+' '+it.m+' in Charts'}>
            <span className="wlscan-name"><strong>{it.t}</strong><small>{it.x==='BSE' ? 'BSE' : it.m}</small>{it.n && it.n !== it.t && <span>{it.n}</span>}</span>
            <span className="wlscan-numbers"><b>{price(it)}</b><span data-direction={finite(it.chg) && it.chg !== 0 ? it.chg > 0 ? 'up' : 'down' : undefined}>{pct(it.chg)}</span><small style={{color:'var(--mc-text-2)'}}><AdrValue value={it.adr?.value} date={it.adr?.date} status={it.adr?.status} label/></small></span>
          </button>
          <div className="wlscan-sources">
            <ScreenSources screens={it.screens}/>
          </div>
          {onAdd && <button type="button" className="wlscan-add" disabled={saved || saving || !canAdd} aria-busy={saving} onClick={() => onAdd(it)}
            aria-label={saving ? 'Saving '+it.t : saved ? it.t+' already on My Watchlist' : 'Add '+it.t+' '+it.m+' to My Watchlist'}>{saving ? 'Saving…' : saved ? '✓ Saved' : '+ Watchlist'}</button>}
        </div>;
      })}
    </div>
    {pages > 1 && <div className="wlscan-pages">
      <button type="button" disabled={!shown} onClick={() => movePage(shown-1)} aria-label="Previous page">‹ Prev</button>
      <span>{shown*size+1}–{Math.min((shown+1)*size,matching.length)} / {matching.length}</span>
      <button type="button" disabled={shown+1>=pages} onClick={() => movePage(shown+1)} aria-label="Next page">Next ›</button>
    </div>}
  </section>;
}

// Broad scans can have dozens of matching labels per stock. Render the
// complete provenance only when opened, keeping navigation responsive.
function ScreenSources({screens}: { screens: ScanItem['screens'] }) {
  const [open, setOpen] = useState(false);
  if (screens.length < 2) return <>{screens[0]?.name}</>;
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{screens.length} screens · {screens[0].name}</summary>
    {(open || screens.length <= 8) && screens.slice(1).map(s => <span key={s.id}>{s.name}</span>)}
  </details>;
}
