'use client';
// zzz1329 — Command Center EVENTS panel: the company's official event history (NSE / SEC + the app's archives) with the market's
// answer to each event (gap, day, 5 and 20 sessions, volume vs 50-day), a reaction summary per kind, big moves the filings do not
// explain, and the next results date. Click a row → the chart scrolls to that session.
import { useEffect, useMemo, useState } from 'react';
import { sharedFetchJson } from '@/lib/tab-shared-fetch';
import { lastCompletedSession, marketDate } from '@/lib/exchange-calendar';
import { KIND_META, markerLabel, reactionForChart, summarize, unexplainedMoves, nextResults, barDate, type FeedEvent, type EvKind, type ChartReaction, type RxBar } from '@/lib/command-center/event-feed';

export interface EventFeedState { key: string; events: FeedEvent[]; sources: Record<string, string>; error: string | null; loading: boolean; filingsFrom?: string | null }
type Bar = { timestamp: number; open: number; high: number; low: number; close: number; volume?: number };

export function useEventFeed(on: boolean, market: 'US' | 'IN', ticker: string, days = 730): EventFeedState | null {
  const key = `${market}:${ticker}:${days}`;
  const [st, setSt] = useState<EventFeedState | null>(null);
  useEffect(() => {
    if (!on || !ticker) return;
    const ctl = new AbortController();
    setSt((s) => (s?.key === key ? s : { key, events: [], sources: {}, error: null, loading: true }));
    sharedFetchJson<any>(`/api/v1/command-center/events?feed=1&market=${market}&ticker=${encodeURIComponent(ticker)}&days=${days}`, 600_000, ctl.signal)
      .then((j: any) => {
        if (ctl.signal.aborted) return;
        if (!j?.ok || j.market!==market || j.ticker!==ticker || !Array.isArray(j.events) ||
            !j.events.every((e:FeedEvent)=>e && Object.prototype.hasOwnProperty.call(KIND_META,e.kind) && typeof e.title==='string' && typeof e.date==='string'))
          throw Error('Mismatched feed');
        setSt({key,events:j.events,sources:j.sources||{},filingsFrom:typeof j.filingsFrom==='string'?j.filingsFrom:null,error:j.error||null,loading:false});
      })
      .catch(() => { if (!ctl.signal.aborted) setSt({ key, events: [], sources: {}, error: 'event feed unavailable', loading: false }); });
    return () => ctl.abort();
  }, [on, key, market, ticker, days]);
  return st?.key === key ? st : null;
}

export interface EventRow { e: FeedEvent; r: ChartReaction }
export function useEventRows(feed: EventFeedState | null, bars: readonly Bar[] | null | undefined, market: 'US' | 'IN', syntheticLast=false) {
  return useMemo(() => {
    if (!feed || !bars?.length) return null;
    const now=new Date(), completed=lastCompletedSession(market,now);
    const history=syntheticLast ? bars.slice(0,-1) : bars;
    const rx: RxBar[] = history.map((b) => ({ t: b.timestamp, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume ?? 0 }));
    const dates = rx.map((b) => barDate(b.t, market));
    while (dates.length && dates[dates.length-1]>completed) {dates.pop();rx.pop();}
    const rows: EventRow[] = feed.events.map((e) => ({ e, r: reactionForChart(e, rx, market, dates) }));
    const sess = new Set(rows.filter((x) => x.e.importance >= 1 && x.r.s != null).map((x) => x.r.s!));
    // zzz1368 — "no filing" only counts where the filings were really read: from the first official filing we hold (the India
    // day-by-day archive starts in Dec 2026), never before it, and not at all when the filing source failed
    const from = feed.filingsFrom || null;
    const fi = from ? dates.findIndex((d) => d >= from) : -1;
    const first = fi < 0 ? dates.length : fi;
    const today = marketDate(market,now);
    return { rows, summary: summarize(rows), unexplained: unexplainedMoves(rx, market, sess, first), coveredFrom: from && fi >= 0 ? from : null, next: nextResults(feed.events, today), bars: rx };
  }, [feed, bars, market, syntheticLast]);
}

/** Chart marks: one per reaction session, coloured by its most important event (green / red when the filing itself is good / bad). */
export function eventMarks(rows: readonly EventRow[], bars: readonly RxBar[], showRoutine: boolean, kinds: ReadonlySet<EvKind> | null) {
  const by = new Map<number, EventRow[]>();
  for (const x of rows) {
    if (x.r.s == null || (!showRoutine && x.e.importance < 1) || (kinds && !kinds.has(x.e.kind))) continue;
    const a = by.get(x.r.s) || []; a.push(x); by.set(x.r.s, a);
  }
  return [...by].map(([s, xs]) => {
    const top = [...xs].sort((a, b) => b.e.importance - a.e.importance)[0].e;
    const labels = [...new Set(xs.sort((a,b)=>b.e.importance-a.e.importance).map(x=>markerLabel(x.e)+(x.r.timing==='date only'?'?':'')))].slice(0,3).join('·');
    const color = top.tone === 'neg' ? '#DC2626' : top.kind === 'RESULTS' && top.grade && /BLOCKBUSTER|STRONG/.test(top.grade) ? '#087E65' : top.tone === 'pos' && top.kind !== 'RESULTS' ? '#059669' : KIND_META[top.kind].color;
    return { timestamp: bars[s].t, value: bars[s].l, label: labels, color };
  });
}

const f1 = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
const tint = (v: number | null) => (v == null ? undefined : v > 0 ? '#059669' : v < 0 ? '#DC2626' : undefined);

export function EventsPanel({ feed, view, kinds, setKinds, showRoutine, setShowRoutine, onPick, ticker, priceBasis }: {
  feed: EventFeedState | null; view: ReturnType<typeof useEventRows>; ticker: string; priceBasis?:string;
  kinds: Set<EvKind> | null; setKinds: (k: Set<EvKind> | null) => void; showRoutine: boolean; setShowRoutine: (v: boolean) => void;
  onPick: (timestamp: number) => void;
}) {
  const [tab, setTab] = useState<'list' | 'summary' | 'moves'>('list');
  const [open, setOpen] = useState(true);
  if (!feed) return null;
  const rows = (view?.rows || []).filter((x) => (showRoutine || x.e.importance >= 1) && (!kinds || kinds.has(x.e.kind))).slice().reverse();
  const counts = new Map<EvKind, number>();
  for (const x of view?.rows || []) if (showRoutine || x.e.importance >= 1) counts.set(x.e.kind, (counts.get(x.e.kind) || 0) + 1);
  const shown = (view?.rows || []).filter((x) => x.e.importance >= 1).length;
  const res = view?.summary.find((s) => s.kind === 'RESULTS');
  return (
    <div className="mc-evp" role="region" aria-label={`Events for ${ticker}`}>
      <button type="button" className="mc-evp-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <b>📅 Events · {ticker}</b>
        <span className="dim">{feed.loading ? ' reading filings…' : feed.error && !shown ? ' feed unavailable' : !view ? ' awaiting prices' : ` ${shown} filings · 2 years`}</span>
        {view?.next && <span className="mc-evp-next" title={view.next.basis}>Next results {view.next.estimated ? '~' : ''}{view.next.date}</span>}
        {res && res.withDay > 0 && <span className="mc-evp-chip" title="How the stock answered its results days">results: {res.up}/{res.withDay} up · avg {f1(res.avgDay)} · 20D {f1(res.avg20)}</span>}
        <span style={{ flex: 1 }} /><span>{open ? '▾' : '▸'}</span>
      </button>
      {open && <>
        {feed.error && <div className="mc-evp-warn">⚠ {feed.error}</div>}
        <div className="mc-evp-chips">
          <button type="button" aria-pressed={!kinds} onClick={() => setKinds(null)}>All</button>
          {[...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => (
            <button key={k} type="button" aria-pressed={!!kinds?.has(k)} style={{ borderColor: KIND_META[k].color }}
              onClick={() => { const s = new Set(kinds || []); s.has(k) ? s.delete(k) : s.add(k); setKinds(s.size ? s : null); }}>
              <span style={{ color: KIND_META[k].color, fontWeight: 700 }}>{KIND_META[k].label}</span> {KIND_META[k].name} {n}
            </button>))}
          <label className="dim"><input type="checkbox" checked={showRoutine} onChange={(e) => setShowRoutine(e.target.checked)} /> routine filings</label>
        </div>
        <div className="mc-evp-tabs">
          {(['list', 'summary', 'moves'] as const).map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t === 'list' ? 'Events + reaction' : t === 'summary' ? 'Reaction by type' : `Big moves, no filing (${view?.unexplained.length ?? 0})`}</button>)}
        </div>
        <div className="mc-evp-body">
          <div className="dim">Completed sessions · {priceBasis || 'price basis unavailable'}. Day compares consecutive closes, including any pre-filing move. Timing alone does not establish cause.</div>
          <div className="dim">? Time missing · marker on the next full session. Rev = revision. Exec = reported commissioning or production start. Check the original filing.</div>
          {!view && !feed.loading && <div className="dim">Price history not loaded yet.</div>}
          {view && tab === 'list' && (rows.length ? <table><thead><tr><th>Filed</th><th>Session</th><th>Type</th><th>What</th><th title="Open vs the close before">Gap</th><th title="Reaction session close vs the close before">Day</th><th>5D</th><th>20D</th><th title="Volume vs 50-day average">Vol×</th></tr></thead>
            <tbody>{rows.slice(0, 200).map(({ e, r }) => (
              <tr key={e.id} onClick={() => r.s != null && view.bars[r.s] && onPick(view.bars[r.s].t)} style={{ cursor: r.s != null ? 'pointer' : undefined }} title={[e.detail, r.timing, `source: ${e.source}`].filter(Boolean).join('\n')}>
                <td>{e.date}<div className="dim">{e.source} · {r.timing}</div></td>
                <td>{r.s!=null ? <button type="button" className="mc-evp-jump" aria-label={'Center chart on '+r.sessionDate}
                  onClick={ev=>{ev.stopPropagation();if(r.s!=null)onPick(view.bars[r.s].t);}}>{r.sessionDate}{r.timing==='date only'?'?':''}</button>
                  : <span className="dim">{r.expected} · no closed bar</span>}</td>
                <td><span className="mc-evp-k" style={{ background: KIND_META[e.kind].color }}>{markerLabel(e)}</span></td>
                <td style={{ color: e.tone === 'neg' ? '#DC2626' : e.tone === 'pos' ? '#059669' : undefined }}>
                  {e.url && /^https?:\/\//i.test(e.url) ? <a href={e.url} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()}>{e.title}</a> : e.title}{e.grade ? <b> · {e.grade}</b> : null}
                  {e.detail && e.importance >= 1 && e.detail !== e.title && <div className="dim" style={{ fontSize: 11, marginTop: 1 }}>{e.detail.length > 150 ? `${e.detail.slice(0, 147)}…` : e.detail}</div>}
                </td>
                <td style={{ color: tint(r.gap) }}>{f1(r.gap)}</td><td style={{ color: tint(r.day), fontWeight: 700 }}>{f1(r.day)}</td>
                <td style={{ color: tint(r.d5) }}>{f1(r.d5)}</td><td style={{ color: tint(r.d20) }}>{f1(r.d20)}</td>
                <td style={{ fontWeight: r.volX != null && r.volX >= 2 ? 700 : undefined }}>{r.volX == null ? '—' : `${r.volX}×`}</td>
              </tr>))}</tbody></table> : <div className="dim">{feed.loading ? 'Reading…' : feed.error ? 'Coverage unavailable.' : 'No filings of this type in two years.'}</div>)}
          {view && tab === 'summary' && <table><thead><tr><th>Type</th><th>Events</th><th>Up on the day</th><th>Avg day</th><th>Median</th><th>Avg 5D</th><th>Avg 20D</th><th>Best / worst</th></tr></thead>
            <tbody>{view.summary.map((s) => <tr key={s.kind}><td><span className="mc-evp-k" style={{ background: KIND_META[s.kind].color }}>{KIND_META[s.kind].label}</span> {KIND_META[s.kind].name}</td><td>{s.n}</td>
              <td>{s.withDay ? `${s.up}/${s.withDay}` : '—'}</td><td style={{ color: tint(s.avgDay) }}>{f1(s.avgDay)}</td><td>{f1(s.medDay)}</td><td style={{ color: tint(s.avg5) }}>{f1(s.avg5)}</td><td style={{ color: tint(s.avg20) }}>{f1(s.avg20)}</td><td>{f1(s.best)} / {f1(s.worst)}</td></tr>)}</tbody>
          </table>}
          {view && tab === 'summary' && <div className="dim" style={{ marginTop: 4 }}>One reaction per trading session. A past pattern (e.g. results days usually rallied) is context, not a forecast.</div>}
          {view && tab === 'moves' && (view.unexplained.length ? <table><thead><tr><th>Date</th><th>Move</th><th>Vol×</th><th /></tr></thead>
            <tbody>{view.unexplained.map((m) => <tr key={m.s} onClick={() => onPick(view.bars[m.s].t)} style={{ cursor: 'pointer' }}><td>{m.date}</td><td style={{ color: tint(m.day), fontWeight: 700 }}>{f1(m.day)}</td><td>{m.volX ?? '—'}×</td>
              <td><a href={`/news?search=${encodeURIComponent(ticker)}`} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()}>news</a></td></tr>)}</tbody></table>
            : <div className="dim">{view.coveredFrom ? `Every big move since ${view.coveredFrom} lines up with a filing.` : 'Filings for this company could not be read, so moves are not checked against them.'}</div>)}
          {view && tab === 'moves' && <div className="dim" style={{ marginTop: 4 }}>{view.coveredFrom ? `Checked from ${view.coveredFrom}, the first filing we hold for this company (earlier moves are not judged). ` : ''}Sessions moving 5%+ (and 3× the usual daily move) on heavy volume with no filing that day or the day either side: news, a block deal, the sector, or something not yet public.</div>}
        </div>
        <div className="mc-evp-src">{Object.entries(feed.sources).map(([k, v]) => <span key={k}>{k}: {v}</span>)} · After-close and holiday filings use the next regular session.</div>
      </>}
    </div>
  );
}

export const EVENTS_CSS = `
.mc-evp{position:absolute;right:8px;bottom:8px;width:min(640px,94%);max-height:min(95%,max(300px,62%));display:flex;flex-direction:column;z-index:12;background:var(--mc-bg-0);color:var(--mc-text-0);border:1px solid var(--mc-border-2);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.18);font-size:12px}
.mc-evp-jump{cursor:pointer;background:transparent;border:0;text-decoration:underline;color:inherit;padding:5px 0;white-space:nowrap}
.mc-evp-head{font:inherit;color:inherit;background:transparent;border:0;display:flex;align-items:center;gap:8px;padding:6px 8px;cursor:pointer;border-bottom:1px solid var(--mc-border-1);flex-wrap:wrap}
.mc-evp-next{background:#EFF6FF;color:#1D4ED8;border-radius:4px;padding:1px 6px;font-weight:600}
.mc-evp-chip{background:var(--mc-bg-1);border-radius:4px;padding:1px 6px}
.mc-evp-warn{color:#B45309;padding:4px 8px}
.mc-evp-chips,.mc-evp-tabs{display:flex;overflow-x:auto;flex-shrink:0;white-space:nowrap;gap:4px;padding:4px 8px;align-items:center}
.mc-evp-chips button,.mc-evp-tabs button{font-size:11px;border:1px solid var(--mc-border-1);background:var(--mc-bg-0);color:var(--mc-text-0);border-radius:12px;padding:1px 8px;cursor:pointer}
.mc-evp-chips button[aria-pressed="true"],.mc-evp-tabs button[aria-pressed="true"]{background:var(--mc-bg-2,#E5E7EB);font-weight:700}
.mc-evp-body{overflow:auto;padding:0 8px 6px;min-height:30px}
.mc-evp-body table{width:100%;border-collapse:collapse;font:inherit}
.mc-evp-body th{position:sticky;top:0;background:var(--mc-bg-0);text-align:left;font-weight:600;color:var(--mc-text-2);padding:3px 4px;border-bottom:1px solid var(--mc-border-1)}
.mc-evp-body td{padding:3px 4px;border-bottom:1px solid var(--mc-border-1);vertical-align:top}
.mc-evp-body tr:hover td{background:var(--mc-bg-1)}
.mc-evp-k{display:inline-block;min-width:16px;text-align:center;color:#fff;border-radius:3px;font-weight:700;font-size:10px;padding:0 2px}
.mc-evp-src{color:var(--mc-text-3);font-size:10.5px;padding:4px 8px;border-top:1px solid var(--mc-border-1);display:flex;flex-wrap:wrap;gap:8px}
`;
