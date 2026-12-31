'use client';
// zzz1369 — the Command Center chart's four anchored VWAPs (lib/cc-anchored-vwaps) for the company on screen. Asks the server only
// for what is switched on: the results date (/api/v1/vwap-anchor, via useVwapAnchors — so an Earnings VWAP anchor the owner moved on
// /charts is used here too), the filing feed for the catalyst (/api/v1/command-center/events, the same feed as the Events button),
// and, when the loaded history starts after the listing, the full history for the IPO VWAP. Works on daily / weekly / monthly bars
// (on weekly / monthly the line starts at the bar holding the anchor day).
import { useEffect, useMemo, useState } from 'react';
import type { Bar } from '@/lib/chart-math';
import { useVwapAnchors } from '@/components/charts/vwap-anchors';
import { reactionForChart, filingSession, barDate, type FeedEvent } from '@/lib/command-center/event-feed';
import { ipoAnchor } from '@/lib/anchored-vwap';
import { CC_VWAP_META, CC_VWAP_KEYS, pickCatalyst, barAtOrBefore, high52Index, vwapFrom, carryOnto, pctVs, type CcVwapKey } from '@/lib/cc-anchored-vwaps';

export interface CcVwapLine { key: CcVwapKey; label: string; color: string; values: (number | null)[]; from: string; note: string; last: number | null; pct: number | null }
export interface CcVwapState { lines: CcVwapLine[]; missing: { key: CcVwapKey; why: string }[] }

// one answer per URL for 10 minutes in this tab (the four charts ask for the same company)
const memo = new Map<string, { at: number; p: Promise<any> }>();
function getJson(url: string): Promise<any> {
  const hit = memo.get(url);
  if (hit && Date.now() - hit.at < 600_000) return hit.p;
  const p = fetch(url, { signal: AbortSignal.timeout(45_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  memo.set(url, { at: Date.now(), p });
  if (memo.size > 120) memo.delete(memo.keys().next().value!);
  p.then((j) => { if (!j) memo.delete(url); });   // a failed read is asked again next time
  return p;
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const short = (d: string) => { const x = new Date(`${d}T00:00:00Z`); return Number.isFinite(x.getTime()) ? x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : d; };

export function useCcVwaps(o: { on: Record<CcVwapKey, boolean>; enabled: boolean; market: 'IN' | 'US'; ticker: string; exchange?: 'NSE' | 'BSE'; tf: 'D' | 'W' | 'M'; bars: Bar[]; firstTradeT: number | null }): CcVwapState {
  const { on, enabled, market, ticker, exchange, tf, bars } = o;
  const key = `${market}:${ticker}:${exchange || ''}`;
  // results date (and an owner-moved anchor) — the same hook as /charts
  const ern = useVwapAnchors({ market, ticker, bars, firstTradeT: o.firstTradeT, daily: tf === 'D', ipoOn: false, ernOn: enabled && on.res });

  // catalyst: the official filing feed (not for BSE-only listings: the feed reads NSE / SEC)
  const catOk = enabled && on.cat && exchange !== 'BSE';
  const [feed, setFeed] = useState<{ key: string; events: FeedEvent[] | null } | null>(null);
  useEffect(() => {
    if (!catOk || feed?.key === key) return;
    let off = false;
    getJson(`/api/v1/command-center/events?feed=1&market=${market}&ticker=${encodeURIComponent(ticker)}&days=730`)
      .then((j) => { if (!off) setFeed({ key, events: j?.ok && j.market===market && j.ticker===ticker && Array.isArray(j.events) ? j.events : null }); });
    return () => { off = true; };
  }, [catOk, key, market, ticker, feed?.key]);

  // IPO: the full history, only when the loaded bars start after the listing
  const firstBar = bars.length ? iso(bars[0].t) : null;
  const ipoA = useMemo(() => (firstBar ? ipoAnchor([firstBar], o.firstTradeT != null ? iso(o.firstTradeT) : null) : null), [firstBar, o.firstTradeT]);
  const needMax = enabled && on.ipo && !!bars.length && ipoA?.kind !== 'ipo';
  const interval = tf === 'D' ? '1d' : tf === 'W' ? '1wk' : '1mo';
  const maxUrl = `/api/v1/chart/${encodeURIComponent(ticker)}?market=${market}&interval=${interval}&range=max${market === 'IN' && exchange ? `&exchange=${exchange}` : ''}`;
  const [maxH, setMaxH] = useState<{ url: string; bars: { t: number; h: number; l: number; c: number; v: number }[] | null; firstTradeT: number | null } | null>(null);
  useEffect(() => {
    if (!needMax || maxH?.url === maxUrl) return;
    let off = false;
    getJson(maxUrl).then((j) => {
      if (off) return;
      const b = j?.bars;
      const list = b && Array.isArray(b.t) ? b.t.map((t: number, i: number) => ({ t, h: b.h[i], l: b.l[i], c: b.c[i], v: b.v[i] ?? 0 })) : null;
      setMaxH({ url: maxUrl, bars: list, firstTradeT: j?.firstTradeT ?? null });
    });
    return () => { off = true; };
  }, [needMax, maxUrl, maxH?.url]);

  return useMemo<CcVwapState>(() => {
    const out: CcVwapState = { lines: [], missing: [] };
    if (!enabled || !bars.length) return out;
    const ts = bars.map((b) => b.t);
    const vb = bars.map((b) => ({ t: b.t, h: b.h, l: b.l, c: b.c, v: b.v }));
    const px = bars[bars.length - 1].c;
    const add = (k: CcVwapKey, values: (number | null)[], from: string, note: string) => {
      let last: number | null = null;
      for (let i = values.length - 1; i >= 0; i--) if (values[i] != null) { last = values[i]; break; }
      if (last == null) { out.missing.push({ key: k, why: 'no volume traded since the anchor' }); return; }
      out.lines.push({ key: k, label: CC_VWAP_META[k].label, color: CC_VWAP_META[k].color, values, from, note, last, pct: pctVs(px, last) });
    };
    // the bar a calendar day falls in (daily: that session or the next one; weekly / monthly: the bar holding the day)
    const barOfDay = (d: string): number => {
      if (tf === 'D') { const ds = bars.map((b) => iso(b.t)); return ds.findIndex((x) => x >= d); }
      return barAtOrBefore(ts, Date.parse(`${d}T23:59:59Z`));
    };
    for (const k of CC_VWAP_KEYS) {
      if (!on[k]) continue;
      if (k === 'res') {
        const t = ern.times.EVW;
        if (t == null) { out.missing.push({ key: k, why: ern.ernText || 'results date not known' }); continue; }
        const i = tf === 'D' ? ts.indexOf(t) : barAtOrBefore(ts, t + 86_399_000);
        if (i < 0) { out.missing.push({ key: k, why: 'results day is before the loaded chart' }); continue; }
        add(k, vwapFrom(vb, i), iso(bars[i].t), ern.manual ? 'anchor set by you on /charts' : ern.ernText.replace(/^from \S+\s*/, '').replace(/^[—-]\s*/, ''));
      } else if (k === 'cat') {
        if (exchange === 'BSE') { out.missing.push({ key: k, why: 'catalyst feed reads NSE / SEC filings: open the NSE listing' }); continue; }
        if (feed?.key !== key) { out.missing.push({ key: k, why: 'reading the filing feed…' }); continue; }
        if (!feed.events) { out.missing.push({ key: k, why: 'filing feed unavailable right now' }); continue; }
        const today = barDate(bars[bars.length - 1].t, market);
        const e = pickCatalyst(feed.events, today);
        if (!e) { out.missing.push({ key: k, why: 'no order / deal / capacity / rating / guidance / fund-raise catalyst filed in the last 12 months' }); continue; }
        let i: number;
        if (tf === 'D') { const r = reactionForChart(e, bars.map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })), market); i = r.s ?? -1; }
        else {
          const session=filingSession(e,market)?.session;
          i=session && session<=today ? barOfDay(session) : -1;
        }
        if (i < 0) { out.missing.push({ key: k, why: `${e.title} (${short(e.date)}) has no matching session in the chart` }); continue; }
        add(k, vwapFrom(vb, i), iso(bars[i].t), `${e.title}, filed ${short(e.date)}`);
      } else if (k === 'hi') {
        const i = high52Index(bars);
        if (i < 0) { out.missing.push({ key: k, why: 'no bars' }); continue; }
        add(k, vwapFrom(vb, i), iso(bars[i].t), `52-week high ${bars[i].h.toLocaleString('en-US', { maximumFractionDigits: 2 })}`);
      } else {
        if (ipoA?.kind === 'ipo') { add(k, vwapFrom(vb, 0), iso(bars[0].t), 'listing day'); continue; }
        if (maxH?.url !== maxUrl) { out.missing.push({ key: k, why: 'reading the full history…' }); continue; }
        if (!maxH.bars?.length) { out.missing.push({ key: k, why: 'full history unavailable right now' }); continue; }
        const a = ipoAnchor([iso(maxH.bars[0].t)], (maxH.firstTradeT ?? o.firstTradeT) != null ? iso((maxH.firstTradeT ?? o.firstTradeT) as number) : null);
        const full = vwapFrom(maxH.bars, 0);
        add(k, carryOnto(maxH.bars.map((b) => b.t), full, ts), iso(maxH.bars[0].t),
          a?.kind === 'ipo' ? 'listing day' : `first day in the price data${a?.kind === 'before' && a.listed ? ` (listed ${short(a.listed)})` : ''} — not the true listing day`);
      }
    }
    return out;
  }, [enabled, bars, on, tf, ern, feed, key, exchange, market, ipoA, maxH, maxUrl, o.firstTradeT]);
}
