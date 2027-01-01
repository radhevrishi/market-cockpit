// ═══════════════════════════════════════════════════════════════════════════
// GET /api/v1/earnings/calendar-us?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// The US equivalent of the India earnings calendar: which companies ANNOUNCED
// results on each date. Cheap by design — it touches the EDGAR full-text index
// plus one `submissions` lookup per 10-Q-only filer (cached 6h), never
// companyfacts or prices — so a two-month sweep is ~100–150 requests once, and
// every completed date is cached for a month afterwards.
//
// WHAT "ANNOUNCED" MEANS HERE
// ────────────────────────────
// The announcement is the 8-K Item 2.02 (the press release). A 10-Q or 10-K
// that lands later is the same result's detail, not a new event — an audit
// found HD, CSCO, KEYS, WMT, TGT and LOW all listed 1–3 weeks after they had
// actually reported, purely because their 10-Q fell in the range. So a 10-Q
// filer is re-dated to its 8-K when one exists in the prior 30 days; if that
// 8-K is before the range it is dropped from the range; only issuers with NO
// 8-K (small companies often skip it) keep the 10-Q date and are tagged so.
//
// EDGAR generates no index on weekends or market holidays, so a date with no
// filings is genuinely empty rather than missing. Weekends are marked
// explicitly so the UI can say "weekend" instead of the ambiguous "no filings".
// ═══════════════════════════════════════════════════════════════════════════

import { NextResponse } from 'next/server';
import { earningsFilersOn, earningsFilerExclusions, announcementDateFor, type EdgarFiling } from '@/lib/us-edgar';
import { pooled } from '@/lib/us-prices';
import { nasdaqEarningsOnDetailed, type ExpectedReporter } from '@/lib/us-nasdaq';
import {
  usEasternDate, snapshotFresh, normalizeUsTicker, afterHoursAnnouncementDate,
  countExclusion, mergeExclusions, formatExclusions, type ExclusionCounts,
} from '@/lib/us-earnings-dates';
import { snapshotEstimates, followCalendarEstimates } from '@/lib/us-estimate-snapshot';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const dayMs = 86_400_000;
const MAX_DAYS = 95;

interface DayTicker {
  ticker: string; company: string; form: '8-K' | '10-Q' | '10-K'; filing_url: string;
  /** EDGAR filing date when it differs from the day listed — an after-close
   *  release accepted after EDGAR's 17:30 ET cutoff is dated the next
   *  business day; it is listed on the day Nasdaq scheduled it after-hours. */
  redated_from?: string;
}
interface DayEntry {
  date: string;
  weekend: boolean;
  future: boolean;
  count: number;
  tickers: string[];             // kept for backwards compatibility
  entries: DayTicker[];          // ACTUAL filings (EDGAR)
  /** On a PAST day: how many of `expected` reported without an 8-K (foreign
   *  private issuers file a 6-K, which carries no XBRL and is never graded). */
  reported_elsewhere?: number;
  expected: ExpectedReporter[];  // SCHEDULED reporters (Nasdaq) — the whole list for future dates,
                                 // the not-yet-filed remainder for today, empty for the past
  /** PROJECTED reporters — see `projectedFor`. Nasdaq lists only dates a
   *  company has CONFIRMED, so a filer that reports on the same week every
   *  year but has not announced yet is missing from the schedule entirely
   *  (FedEx, Carnival and Jefferies were all absent from a three-week window
   *  that a commercial calendar filled). These come from the filer's OWN 8-K a
   *  year earlier and are labelled as projections, never as scheduled. */
  projected?: Array<{ ticker: string; company: string; last_year_date: string }>;
  eightK: number;
  periodic: number;
  /** Filers on this EDGAR date left out, counted by reason (never silent). */
  excluded?: ExclusionCounts;
  /** "N excluded: reason, …" — '' when nothing was excluded. */
  excluded_note?: string;
  /** A source that could NOT be read for this day. An unreadable day is not
   *  an empty day, and the UI must say so. */
  sources_failed?: Array<'edgar' | 'nasdaq'>;
}

/** Tickers scheduled to report on or after today — the ones whose consensus is
 *  still in the vendor feed and worth writing down before it vanishes. Largest
 *  first, so a capped run keeps the names anyone is likely to look at. */
function lastYearScheduleTickers(
  schedules: Array<{ d: string; list: ExpectedReporter[] } | undefined>, today: string,
): string[] {
  const rows: ExpectedReporter[] = [];
  for (const s of schedules) {
    if (!s || s.d < today) continue;
    for (const r of s.list) if (r?.ticker) rows.push(r);
  }
  rows.sort((a, b) => (b.market_cap_musd ?? 0) - (a.market_cap_musd ?? 0));
  return rows.map((r) => r.ticker);
}

const _cache = new Map<string, { at: number; data: any }>();

/** The US Eastern session date — see lib/us-earnings-dates.ts. */
function etToday(): string {
  return usEasternDate();
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const today = etToday();
  let to = (searchParams.get('to') || '').slice(0, 10);
  let from = (searchParams.get('from') || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) to = today;
  // Future dates are allowed now (Nasdaq schedule), up to 45 days ahead.
  const maxFuture = new Date(Date.parse(today + 'T00:00:00Z') + 45 * dayMs).toISOString().slice(0, 10);
  if (to > maxFuture) to = maxFuture;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    from = new Date(Date.parse(to + 'T00:00:00Z') - 29 * dayMs).toISOString().slice(0, 10);
  }
  if (from > to) [from, to] = [to, from];
  const span = Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / dayMs);
  if (span > MAX_DAYS) {
    from = new Date(Date.parse(to + 'T00:00:00Z') - MAX_DAYS * dayMs).toISOString().slice(0, 10);
  }

  const key = `v4|${from}|${to}`;
  const hit = _cache.get(key);
  // A range swept while its last day was still running is not reused once
  // that ET day is over (it lacks the after-close filers).
  if (hit && snapshotFresh(to, hit.at, Date.now(), 10 * 60_000, 24 * 3600_000) && searchParams.get('force') !== '1') {
    return NextResponse.json(hit.data, { headers: { 'x-mc-cache': 'hit' } });
  }

  try {
    const dates: string[] = [];
    for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += dayMs) {
      dates.push(new Date(t).toISOString().slice(0, 10));
    }
    const isWeekend = (iso: string) => {
      const d = new Date(iso + 'T00:00:00Z').getUTCDay();
      return d === 0 || d === 6;
    };
    const workDates = dates.filter((d) => !isWeekend(d));
    const pastDates = workDates.filter((d) => d <= today);
    // The Nasdaq schedule is fetched for EVERY session in the range, not just
    // today and ahead. A foreign private issuer (NIO, Grifols, Rezolve) reports
    // on a 6-K and files no 8-K at all, so EDGAR's earnings index never sees it
    // and the day would look like it was missing a name the market watched.
    // Nasdaq's schedule for that past day carries it.
    const scheduleDates = workDates;

    const [results, schedules] = await Promise.all([
      pooled(pastDates, 4, async (d) => {
        try { return { d, list: await earningsFilersOn(d), ok: true }; }
        catch { return { d, list: [] as EdgarFiling[], ok: false }; }
      }),
      pooled(scheduleDates, 4, async (d) => {
        try { const r = await nasdaqEarningsOnDetailed(d); return { d, list: r.rows, ok: r.ok }; }
        catch { return { d, list: [] as ExpectedReporter[], ok: false }; }
      }),
    ]);
    const failed = new Map<string, Set<'edgar' | 'nasdaq'>>();
    const markFailed = (d: string, src: 'edgar' | 'nasdaq') => {
      if (!failed.has(d)) failed.set(d, new Set());
      failed.get(d)!.add(src);
    };
    for (const r of results) if (r && !r.ok) markFailed(r.d, 'edgar');
    for (const s of schedules) if (s && !s.ok) markFailed(s.d, 'nasdaq');
    const excludedByDate = new Map<string, ExclusionCounts>();
    for (const r of results) {
      if (!r?.ok) continue;
      const ex = earningsFilerExclusions(r.d);
      if (ex) excludedByDate.set(r.d, mergeExclusions(ex));
    }
    const exclude = (d: string, reason: string) => {
      if (!excludedByDate.has(d)) excludedByDate.set(d, {});
      countExclusion(excludedByDate.get(d)!, reason);
    };
    const scheduleByDate = new Map<string, ExpectedReporter[]>();
    for (const s of schedules) if (s?.ok) scheduleByDate.set(s.d, s.list);

    // Collapse to one event per company: the 8-K wins; a 10-Q/10-K is
    // re-dated to its announcement or dropped if that was before the range.
    type Ev = { f: EdgarFiling; date: string; form: DayTicker['form']; redated_from?: string };
    const byCik = new Map<number, Ev>();
    const periodicOnly: EdgarFiling[] = [];
    for (const r of results) {
      if (!r) continue;
      for (const f of r.list) {
        if (!f.ticker) { exclude(r.d, 'no ticker resolved'); continue; }
        if (f.form === '8-K') {
          const prev = byCik.get(f.cikNum);
          if (!prev || prev.form !== '8-K' || f.filed > prev.date) byCik.set(f.cikNum, { f, date: f.filed, form: '8-K' });
        } else {
          periodicOnly.push(f);
        }
      }
    }
    const redated = await pooled(periodicOnly, 5, async (f) => ({ f, a: await announcementDateFor(f.cikNum, f.filed) }));
    for (const x of redated) {
      if (!x) continue;
      const { f, a } = x;
      if (byCik.has(f.cikNum) && byCik.get(f.cikNum)!.form === '8-K') continue;   // already have the release
      if (a.via === '8-K') {
        if (a.date < from) { exclude(f.filed, 'follow-up 10-Q/10-K for a result announced before this range'); continue; }
        byCik.set(f.cikNum, { f, date: a.date, form: '8-K' });
      } else {
        byCik.set(f.cikNum, { f, date: f.filed, form: f.form === '10-K' ? '10-K' : '10-Q' });
      }
    }

    // ── AFTER-CLOSE RELEASES DATED THE NEXT BUSINESS DAY ─────────────────
    // An 8-K accepted after EDGAR's 17:30 ET cutoff carries the NEXT business
    // day's filing date. When Nasdaq had the company scheduled AFTER-HOURS on
    // the previous weekday (and not on the filing day), list it on the day it
    // actually announced — flagged with the EDGAR date, never silently.
    byCik.forEach((ev) => {
      if (ev.form !== '8-K' || !ev.f.ticker) return;
      const prev = afterHoursAnnouncementDate(ev.f.ticker, ev.date, (d) => scheduleByDate.get(d));
      if (prev && prev >= from) { ev.redated_from = ev.date; ev.date = prev; }
    });

    // ── PROJECTED DATES ──────────────────────────────────────────────────
    //
    // Nasdaq's calendar is a CONFIRMED-dates calendar: a company appears once
    // it has announced. Most large filers announce two to four weeks ahead, so
    // a three-week forward window is mostly empty on the Nasdaq feed while a
    // commercial calendar shows it full — not because they know something, but
    // because they project from history.
    //
    // So do we, from the only history that cannot be wrong about a filer: its
    // own 8-K a year earlier. For each future session we read EDGAR's earnings
    // index for the same session one year back (364 days keeps the weekday) and
    // carry those filers forward, unless they are already confirmed or have
    // already filed somewhere in this window. Every one is labelled with the
    // date it is projected FROM, and the UI never calls it scheduled.
    const futureDates = workDates.filter((d) => d > today);
    const lastYear = await pooled(futureDates, 4, async (d) => {
      const y = new Date(Date.parse(d + 'T00:00:00Z') - 364 * dayMs).toISOString().slice(0, 10);
      try { return { d, y, list: await earningsFilersOn(y) }; }
      catch { return { d, y, list: [] as EdgarFiling[] }; }
    });

    // ── CAPTURE THE CONSENSUS WHILE IT STILL EXISTS ─────────────────────
    //
    // The vendor's revenue estimate for a quarter disappears the moment that
    // quarter is reported, which is why a graded card can only ever say "no
    // street estimate published for this line". Every scheduled reporter in
    // this window has one RIGHT NOW, so write it down. Fire-and-forget: the
    // calendar's own answer never waits on it, and a vendor failure costs a
    // snapshot rather than a response.
    {
      const soon = Array.from(new Set(
        lastYearScheduleTickers(schedules, today).slice(0, 300)));
      if (soon.length) void snapshotEstimates(soon).catch(() => {});
      const todays=lastYearScheduleTickers(schedules.filter(s=>s?.d===today),today);
      void followCalendarEstimates(today,todays).catch(()=>{});
    }

    const byDate = new Map<string, DayEntry>();
    for (const d of dates) {
      byDate.set(d, { date: d, weekend: isWeekend(d), future: d > today, count: 0, tickers: [], entries: [], expected: [], eightK: 0, periodic: 0, reported_elsewhere: 0 });
    }
    let total = 0;
    byCik.forEach((ev) => {
      const entry = byDate.get(ev.date);
      if (!entry) return;
      entry.entries.push({
        ticker: ev.f.ticker!, company: ev.f.company, form: ev.form, filing_url: ev.f.filing_url,
        ...(ev.redated_from ? { redated_from: ev.redated_from } : {}),
      });
    });
    // Schedule: whole list for future dates; for today only the ones that
    // have not filed yet (so the row empties as the day goes on).
    for (const s of schedules) {
      if (!s) continue;
      const entry = byDate.get(s.d);
      if (!entry) continue;
      // Matched on a normalised spelling: SEC writes BRK-B, Nasdaq BRK/B.
      const filed = new Set(entry.entries.map((e) => normalizeUsTicker(e.ticker)));
      const left = s.list.filter((r) => !filed.has(normalizeUsTicker(r.ticker)));
      entry.expected = left.sort((a, b) => (b.market_cap_musd ?? 0) - (a.market_cap_musd ?? 0));
      // On a day that has already happened, "expected but no 8-K" means the
      // company reported some other way — nearly always a 6-K from a foreign
      // private issuer. Mark it rather than leaving a silent gap.
      if (s.d < today) entry.reported_elsewhere = entry.expected.length;
    }
    // Projections last, so they can be measured against everything already
    // known: a company that has filed in this window, or that Nasdaq has
    // confirmed on ANY day of it, is not projected anywhere.
    {
      const known = new Set<string>();
      byDate.forEach((e) => {
        for (const x of e.entries) known.add(normalizeUsTicker(x.ticker));
        for (const x of e.expected) known.add(normalizeUsTicker(x.ticker));
      });
      const placed = new Set<string>();
      for (const ly of lastYear) {
        if (!ly) continue;
        const entry = byDate.get(ly.d);
        if (!entry) continue;
        const out: NonNullable<DayEntry['projected']> = [];
        for (const f of ly.list) {
          // An 8-K carries the announcement; a 10-Q-only filer a year ago says
          // nothing about when it will announce this year.
          if (f.form !== '8-K' || !f.ticker) continue;
          const k = normalizeUsTicker(f.ticker);
          if (known.has(k) || placed.has(k)) continue;
          placed.add(k);
          out.push({ ticker: f.ticker, company: f.company, last_year_date: ly.y });
        }
        entry.projected = out.sort((a, b) => a.ticker.localeCompare(b.ticker));
      }
    }

    byDate.forEach((entry) => {
      entry.entries.sort((a, b) => (a.form === '8-K' ? 0 : 1) - (b.form === '8-K' ? 0 : 1) || a.ticker.localeCompare(b.ticker));
      entry.tickers = entry.entries.map((e) => e.ticker);
      entry.eightK = entry.entries.filter((e) => e.form === '8-K').length;
      entry.periodic = entry.entries.length - entry.eightK;
      entry.count = entry.entries.length + entry.expected.length + (entry.projected?.length ?? 0);
      const ex = excludedByDate.get(entry.date);
      if (ex && Object.keys(ex).length) { entry.excluded = ex; entry.excluded_note = formatExclusions(ex); }
      const bad = failed.get(entry.date);
      if (bad && bad.size && !entry.weekend) entry.sources_failed = Array.from(bad);
      total += entry.count;
    });

    const payload = {
      from, to, total,
      days: Array.from(byDate.values()),
      generated_at: new Date().toISOString(),
    };
    if (_cache.size > 40) {
      const oldest = Array.from(_cache.entries()).sort((a, b) => a[1].at - b[1].at).slice(0, 10);
      for (const [k] of oldest) _cache.delete(k);
    }
    _cache.set(key, { at: Date.now(), data: payload });
    return NextResponse.json(payload, { headers: { 'x-mc-cache': 'miss' } });
  } catch (err: any) {
    return NextResponse.json(
      { from, to, total: 0, days: [], generated_at: new Date().toISOString(), error: String(err?.message || err) },
      { status: 502 });
  }
}
