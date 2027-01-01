'use client';
// zzz1474 — the one daily action list on Home and in the Action Cockpit: buy, add, trim, sell or wait, each with its reasons.
// Worked out on the server (lib/action-list, /api/v1/portfolio/action-list); this file only shows it and keeps the "Decided" marks.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { currentIndiaBook, invalidateIndiaBook } from '@/lib/current-india-book';
import { seriesBase } from '@/lib/holding-twins';
import { normSymbol } from '@/lib/portfolio-symbols';
import { visibleUpdates } from '@/lib/visible-updates';
import NavLink from '@/components/NavLink';
import QuickActions from '@/components/QuickActions';
import ListRecord from '@/components/ListRecord';
import { ACT_ORDER, ACT_WORD, DECIDED_KEY, markDecided, sentence, splitRows, type Act, type ActionList as List, type ActionRow } from '@/lib/action-list';

type Scope = 'BOTH' | 'IN' | 'US';
export type ActionListRead = { list: List | null; state: 'loading' | 'ready' | 'failed'; again: () => void; decided: Record<string, string>; decide: (id: string, on: boolean) => void };
const readMarks = (): Record<string, string> => { try { const v = JSON.parse(localStorage.getItem(DECIDED_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const ask = (fresh: boolean, signal:AbortSignal): Promise<List | null> => fetch(`/api/v1/portfolio/action-list${fresh ? '?fresh=1' : ''}`, { cache: 'no-store', signal: AbortSignal.any([signal,AbortSignal.timeout(110_000)]) }).then((r) => (r.ok ? r.json() : null)).then((j) => (j?.ok ? j : null)).catch(() => null);

// Home, its badge and Cockpit all consume the same verified rows. The India
// portfolio may have changed while a slow calculation or a cached read was in flight.
const indiaSymbol = (s: string) => seriesBase(normSymbol(s));
function verifiedList(list: List, book: Awaited<ReturnType<typeof currentIndiaBook>>): List {
  const held = new Set(book?.filter(h => !('market' in h && h.market === 'US') && Number(h.quantity) > 0)
    .map(h => indiaSymbol(h.symbol)));
  // Main WAIT rows are holdings, watch WAIT rows are candidates. A null
  // valuation can mean a missing quote and says nothing about ownership.
  const matches = (r: ActionRow, candidate: boolean) => {
    if (r.m === 'US') return true;
    if (book === null) return false;
    const owned = held.has(indiaSymbol(r.t));
    return candidate ? !owned : owned;
  };
  const rows = list.rows.filter(r => matches(r, r.act === 'BUY'));
  const watch = list.watch.filter(r => matches(r, r.act === 'BUY' || r.act === 'WAIT'));
  if (book !== null && rows.length === list.rows.length && watch.length === list.watch.length) return list;

  const holdings = rows.filter(r => r.act !== 'BUY');
  const issue = book === null ? 'your India holdings' : 'actions that no longer match your India holdings';
  return { ...list, rows, watch, holdings: holdings.length,
    checked: holdings.filter(r => !r.missing.includes('sell rule')).length,
    failed: [...new Set([...list.failed, issue])] };
}

export function useActionList(): ActionListRead {
  const [list, setList] = useState<List | null>(null), [state, setState] = useState<ActionListRead['state']>('loading'), [decided, setDecided] = useState<Record<string, string>>({});
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    let stop = () => {};
    function start(fresh: boolean) {
      stop();
      setDecided(readMarks());
      stop = visibleUpdates(async signal => {
        const j = await ask(fresh, signal);
        fresh = false;
        if (signal.aborted) return false;
        const book = await currentIndiaBook();
        if (signal.aborted) return false;
        if (!j || !Array.isArray(j.rows) || !Array.isArray(j.watch) || !Array.isArray(j.failed) || !Number.isFinite(Date.parse(j.at))) {
          setList(last => last && verifiedList(last, book));
          setState('failed');
          return false;
        }
        const checked = verifiedList(j, book);
        setList(checked);
        setState('ready');
        return checked === j && !j.stale;
      }, 600_000);
    }
    function reload(fresh: boolean) {
      invalidateIndiaBook();
      setList(null);
      setState('loading');
      start(fresh);
    }
    // A book change invalidates the server cache by itself. Only a manual
    // rebuild should request fresh market data.
    const update = () => reload(false);
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === 'mc_portfolio_holdings') update();
      else if(e.key===DECIDED_KEY)setDecided(readMarks());
    };
    const restored=(e:Event)=>{
      const keys=(e as CustomEvent).detail?.keys;
      if(keys?.includes('mc_portfolio_holdings'))update();
      else if(keys?.includes(DECIDED_KEY))setDecided(readMarks());
    };
    window.addEventListener('mc:vault:restored', restored);
    refresh.current = () => reload(true);
    window.addEventListener('storage', storage);
    window.addEventListener('mc:portfolio:updated', update);
    start(false);
    return () => {
      stop();
      window.removeEventListener('storage', storage);
      window.removeEventListener('mc:vault:restored', restored);
      window.removeEventListener('mc:portfolio:updated', update);
    };
  }, []);
  const decide = useCallback((id: string, on: boolean) => { const next = markDecided(readMarks(), id, on, new Date().toISOString()); try { localStorage.setItem(DECIDED_KEY, JSON.stringify(next)); } catch { /* this visit only */ } setDecided(next); }, []);
  return { list, state, again: () => refresh.current(), decided, decide };
}
export const inScope = (rows: readonly ActionRow[], s: Scope) => rows.filter((r) => s === 'BOTH' || r.m === s);

const COLOR: Record<Act, string> = { SELL: 'var(--mc-bearish)', TRIM: 'var(--mc-warn)', ADD: 'var(--mc-bullish)', BUY: 'var(--mc-bullish)', WAIT: 'var(--mc-text-3)' };
const eur = (v: number) => `€${Math.round(v).toLocaleString('en-GB')}`;
const btn: CSSProperties = { border: '1px solid var(--mc-border-2)', borderRadius: 999, background: 'transparent', color: 'var(--mc-text-2)', fontSize: 13.5, fontWeight: 700, padding: '5px 12px', minHeight: 32, cursor: 'pointer' };

function Row({ r, done, decide }: { r: ActionRow; done?: boolean; decide?: (id: string, on: boolean) => void }) {
  const [more, setMore] = useState(false);
  const [detail,setDetail]=useState(false);
  return (
    <div data-testid="action-row" data-act={r.act} style={{ borderTop: '1px solid var(--mc-border-1)', padding: '9px 0', minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', alignItems: 'baseline' }}>
        <span style={{ fontSize: 12.5, fontWeight: 900, color: COLOR[r.act], border: `1px solid ${COLOR[r.act]}`, borderRadius: 6, padding: '0 7px', minWidth: 42, textAlign: 'center' }}>{ACT_WORD[r.act]}</span>
        <NavLink href={r.href} style={{ textDecoration: 'none', color: 'var(--mc-text-1)', fontSize: 15.5, fontWeight: 800, overflowWrap: 'anywhere' }}>{r.m === 'IN' ? '🇮🇳' : '🇺🇸'} {r.t}</NavLink>
        {r.n && r.n !== r.t ? <span style={{ fontSize: 14, color: 'var(--mc-text-3)', overflowWrap: 'anywhere' }}>{r.n}</span> : null}
        {r.eur ? <span style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 700, color: 'var(--mc-text-3)', fontVariantNumeric: 'tabular-nums' }}>you hold {eur(r.eur)}{r.pct != null ? ` · ${r.pct.toFixed(1)}%` : ''}</span> : null}
      </div>
      <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--mc-text-1)', marginTop: 3, lineHeight: 1.4 }}>{r.todo}</div>
      {r.why.length ? <div style={{fontSize:14,marginTop:4}}><b>Why </b>{sentence(detail?r.why:r.why.slice(0,1))}</div> : null}
      {r.but.length ? <div style={{fontSize:14,marginTop:2,color:'var(--mc-warn)'}}><b>Risk </b>{sentence(detail?r.but:r.but.slice(0,1))}</div> : null}
      {r.missing.length ? <div style={{fontSize:13.5,color:'var(--mc-text-3)'}}>Missing · {r.missing.join(', ')}</div> : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {(r.why.length>1||r.but.length>1)&&<button type="button" aria-expanded={detail} onClick={()=>setDetail(v=>!v)} style={btn}>{detail?'Brief view':'All '+(r.why.length+r.but.length)+' facts'}</button>}
        {decide ? <button type="button" onClick={() => decide(r.id, !done)} title={done ? 'Put it back on the list' : 'Hides this row until one of its facts changes'} style={btn}>{done ? 'Put it back' : '✓ Decided'}</button> : null}
        <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} style={btn}>{more ? 'Close' : 'Alert, note, size…'}</button>
      </div>
      {more ? <QuickActions f={{ t: r.t, m: r.m, n: r.n ?? null, last: null, chg: null }} /> : null}
    </div>
  );
}
function Fold({ title, rows, done, decide, note }: { title: string; rows: ActionRow[]; done?: boolean; decide?: (id: string, on: boolean) => void; note?: string }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  return <div style={{ borderTop: '1px solid var(--mc-border-1)' }}>
    <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ border: 0, background: 'transparent', color: 'var(--mc-cyan)', fontWeight: 800, fontSize: 14.5, padding: '9px 0', minHeight: 36, cursor: 'pointer', textAlign: 'left' }}>{open ? '▾' : '▸'} {title}</button>
    {open ? <>{note ? <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', paddingBottom: 6, lineHeight: 1.45 }}>{note}</div> : null}{rows.map((r) => <Row key={r.id} r={r} done={done} decide={decide} />)}</> : null}
  </div>;
}

export default function ActionList({ read, scope, open = false }: { read: ActionListRead; scope: Scope; open?: boolean }) {
  const { list, state, decided, decide, again } = read, [act, setAct] = useState<Act | 'ALL'>('ALL'), [all, setAll] = useState(open);
  // Opening the action rows is independent of inspecting their track record.
  // Leave the records mounted after the first expansion so nested details
  // and a read already in flight survive closing and reopening the panel.
  const [recordsRequested, requestRecords] = useState(false);
  useEffect(() => { setAct('ALL'); setAll(open); }, [open,scope,list?.at]);
  const rows = useMemo(() => inScope(list?.rows || [], scope), [list, scope]), s = useMemo(() => splitRows(rows, decided), [rows, decided]);
  const box: CSSProperties = { border: '1px solid var(--mc-border-2)', borderRadius: 12, padding: '10px 14px', background: 'var(--mc-bg-2, transparent)', minWidth: 0 };
  if (!list) return <div data-testid="action-list" style={{ ...box, fontSize: 14.5, color: 'var(--mc-text-3)' }}>{state === 'loading' ? 'Working out today’s list from your holdings, results, guidance and danger scores…' : <>Today’s list could not be worked out. <button type="button" onClick={again} style={btn}>Try again</button></>}</div>;
  const count = (a: Act) => s.today.filter((r) => r.act === a).length, pick = act === 'ALL' || !count(act) ? s.today : s.today.filter((r) => r.act === act), shown = all ? pick : pick.slice(0, 5);
  const watch = inScope(list.watch, scope), mk = (['IN', 'US'] as const).filter((m) => scope === 'BOTH' || scope === m), at = new Date(list.at).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <section data-testid="action-list" aria-label="Daily action list" style={box}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'baseline' }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900, color: 'var(--mc-text-1)' }}>What to do today</h2>
        <span style={{ fontSize: 13.5, color: 'var(--mc-text-4)' }}>as of {at}{list.stale ? ', a newer one is being worked out' : ''}</span>
        <button type="button" onClick={again} disabled={state === 'loading'} style={{ ...btn, marginLeft: 'auto' }}>{state === 'loading' ? 'Working…' : 'Work out again'}</button>
      </div>
      <div className="mc-swipe-mobile" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0 6px' }}>
        <button type="button" aria-pressed={act==='ALL'||!count(act)} onClick={()=>setAct('ALL')}
          style={{...btn,fontWeight:800,whiteSpace:'nowrap',borderColor:act==='ALL'||!count(act)?'var(--mc-cyan)':'var(--mc-border-2)'}}>All {s.today.length}</button>
        {ACT_ORDER.map((a) => { const n = count(a), on = act === a && n > 0; return <button key={a} type="button" disabled={!n} aria-pressed={on} onClick={() => setAct(on ? 'ALL' : a)}
          style={{ ...btn, whiteSpace: 'nowrap', opacity: n ? 1 : 0.55, color: on ? '#000' : COLOR[a], borderColor: COLOR[a], background: on ? COLOR[a] : 'transparent' }}>{a === 'WAIT' ? 'Wait, but look' : ACT_WORD[a]} {n}</button>; })}
      </div>
      {state==='failed' && <p role="status">Refresh failed. Showing the last verified list while we retry.</p>}
      {list.failed.length ? <div role="alert" style={{ fontSize: 14, color: 'var(--mc-warn)', marginBottom: 6 }}>⚠ Not read, so the list may be incomplete: {list.failed.join(', ')}.</div> : null}
      {shown.length ? shown.map((r) => <Row key={r.id} r={r} decide={decide} />) : <div style={{ fontSize: 15, color: 'var(--mc-text-2)', padding: '6px 0' }}>{list.failed.length ? 'Nothing found to do, but not everything could be checked.' : `Nothing to do today. ${s.quiet.length} holding${s.quiet.length === 1 ? '' : 's'} can wait.`}</div>}
      {!open && pick.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} style={{ ...btn, color: 'var(--mc-cyan)', margin: '4px 0 8px' }}>{all ? 'Show the first 5' : `Show all ${pick.length}`}</button> : null}
      <Fold title={`${s.old.length} older sell signal${s.old.length === 1 ? '' : 's'} you still hold through`} rows={s.old} decide={decide} />
      <Fold title={`${watch.length} new name${watch.length === 1 ? '' : 's'} for later`} rows={watch} note="Rows marked Buy also qualify today but rank below the first five. For the others the row says what is missing." />
      <Fold title={`Wait: ${s.quiet.length} holding${s.quiet.length === 1 ? '' : 's'} with nothing to do`} rows={s.quiet} />
      <Fold title={`${s.done.length} decided`} rows={s.done} done decide={decide} note="They come back when one of their facts changes." />
      <details onToggle={e => { if (e.currentTarget.open) requestRecords(true); }} style={{ fontSize: 13.5, color: 'var(--mc-text-3)', lineHeight: 1.5, borderTop: '1px solid var(--mc-border-1)', paddingTop: 8 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>How this list decides</summary>
        <ul style={{ margin: '6px 0', paddingLeft: 20 }}>
          <li><b>Sell:</b> your sell rule says out, the reason you wrote yourself is broken, or three separate warnings come together.</li>
          <li><b>Trim:</b> over 10% of your holdings, or an ordinary fall costs far more than 0.5% of them, or two separate warnings, or the automatic reason to own it is broken. Half is a rule of thumb.</li>
          <li><b>Add or buy:</b> the price is at an entry after a good result or a raise, or a top grade rests on support in an uptrend. There must be no warning, room in your book, no result within two days and no market downtrend. Each amount stands alone: it is not worked out for buying all of them together, and your cash is not checked.</li>
          <li><b>Wait:</b> everything else.</li>
        </ul>
        Warnings counted: price under its sell line, a bad result or falling figures, cut guidance, a forensic score of 40 or less. The parts come from the other pages. The way they are combined is our choice and was not tested on later prices; the names are stored after each session so it can be judged.
        {recordsRequested && mk.map((m) => <ListRecord key={m} market={m} ids={['act:buy', 'act:sell']} />)}
      </details>
    </section>
  );
}
