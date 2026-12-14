// ═══════════════════════════════════════════════════════════════════════════
// THE US EARNINGS CARD — one shared component, two pages.
//
// This file is the card grammar the owner signed off on: five metric tiles
// (REVENUE / EPS·GAAP / EPS·ADJ / OPM / CFO-NI), the secondary tiles, the chips
// (R40, ROCE, SETUP, guidance, EPS beat), the collapsed card that ENDS AT THE
// NARRATIVE, and the expand panel with guidance, the four-period results and
// margin tables, the balance-sheet context and the setup scorecard.
//
// WHY IT LIVES HERE RATHER THAN INSIDE /us-earnings-opportunities/page.tsx
// ────────────────────────────────────────────────────────────────────────
// It used to live inside that page, and US Conviction Beats grew its own,
// smaller card. The two then drifted: the Opportunities card learned about
// `series`, `tile_refs`, `vs_guide` and the yellow IN-LINE rule, and the bench
// card never did — so the same company read differently on two tabs of the same
// app. One component, imported by both, is the only arrangement in which that
// cannot happen again. A field added here appears on both pages at once.
//
// THE PAYLOAD CONTRACT IS src/lib/us-expand-contract.md. Every field is
// optional on every row. Nothing here interpolates, back-fills or rescales: a
// figure the filer did not tag renders as nothing at all.
// ═══════════════════════════════════════════════════════════════════════════

'use client';

import { useDebtEquityOf } from '@/lib/use-debt-equity';   // zzz1077
import { deCell, TONE_COLOR } from '@/lib/cb-metric-view';   // zzz1077
import { UsEstimateRevisionChip } from './us-estimate-revision-chip';   // zzz890
import { BenchExcerpts } from './BenchExcerpts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Sparkles, FileText, Download } from 'lucide-react';
import { scoreReleaseCommentary, type CommentaryScore } from '@/lib/earnings/commentary-score';
import { useCardBadges } from './card-badges';
import { classifyGradedRow, ABFG_META } from '@/lib/earnings/pattern-abfg';
import {
  fmtUsd, fmtPx, fmtPct, SWING_LABEL, SWING_GOOD,
  type UsGradedRow, type EarningsTier, type SwingKind,
} from '@/lib/us-earnings-core';
import { fmtGuideRange, GUIDE_METRIC_LABEL, type GuidanceFigure } from '@/lib/us-guidance-figures';
import { fyLike, ownGuideMove, ownGuideVerdict } from '@/lib/us-guide-verdict';
import { guideLine, GUIDE_LINE_GLYPH, type GuideLine } from '@/lib/us-guide-line';
import { QUADRANT_META, type EarningsQuadrant } from '@/lib/earnings-grade-shared';
import { fmtKeyMetric, KEY_METRIC_LABEL, type KeyMetric, type KeyMetricId } from '@/lib/us-key-metrics';
import UsValuationPanel from './us-valuation-panel';
import UsProcessPanel from './us-process-panel';

/** The neutral third state, used everywhere a comparison can land between two
 *  verdicts. A guided range that BRACKETS the estimate is IN LINE and reads
 *  yellow — never red. */
export const IN_LINE_COLOR = '#FACC15';

export const TIER_META: Record<EarningsTier, { label: string; color: string; icon: string; tagline: string }> = {
  BLOCKBUSTER: { label: 'BLOCKBUSTER', color: '#F59E0B', icon: '🔥', tagline: 'Explosive growth, clean quality, market confirming' },
  STRONG: { label: 'STRONG', color: '#10B981', icon: '✅', tagline: 'Solid beat with at least one methodology passing' },
  MIXED: { label: 'MIXED', color: '#FACC15', icon: '⚠️', tagline: 'Growth present but with caveats — needs a second look' },
  AVOID: { label: 'AVOID', color: '#EF4444', icon: '⛔', tagline: 'Fails the bar on growth, quality or trend' },
};

// ═══════════════════════════════════════════════════════════════════════════
// THE SECOND AXIS — QUALITY × INFLECTION
//
// "Absolute quality and rate of change are not the same thing." The tier is one
// number and it has to average the two, which is how a company that grew 52%,
// expanded operating margin 31.9pp, doubled backlog and raised guidance — while
// burning cash on a negative return on capital — came out MIXED and was buried.
// The quadrant sits BESIDE the tier and never replaces it: the tier says how
// good the print was, the quadrant says what KIND of company printed it.
//
// WHY THESE COLOURS AND NOT A TRAFFIC LIGHT
// ─────────────────────────────────────────
// The owner's complaint about the old tables, twice: they looked "too dull red
// or green traffic light type". A red/green pair also says the wrong thing
// here, because TURNAROUND ACCELERATOR is neither good nor bad — it is the
// highest-variance quadrant in the market, where both the biggest asymmetric
// wins and most of the permanent losses live. So the four take the card's
// EXISTING chip vocabulary — the same amber the BLOCKBUSTER tier uses, the same
// violet the MULTIBAGGER chip uses, the same cyan the panel's accent rule uses —
// and REJECT is the quiet grey of a row with nothing to say rather than an
// alarm. Two of the owner's suggested glyphs are changed for the same reason:
// 🟢 is literally a traffic light, and a red ⛔ would make the least interesting
// quadrant the loudest thing on the page.
// ═══════════════════════════════════════════════════════════════════════════

// The four quadrants' icon, colour and one-line meaning live in
// `earnings-grade-shared.ts` alongside the scoring, NOT here — that module
// exists precisely because the India and US graders kept drifting apart, and a
// badge that says COMPOUNDER on one tab and something else on the other is the
// same class of drift. Re-exported so this file stays the card's single import.
export { QUADRANT_META };

/** The two axes as one sentence, for the badge tooltip. Stated in words because
 *  "Q 25 · I 88" means nothing to a reader who has not been told what it is. */
export function quadrantTitle(q: EarningsQuadrant, quality: number | null, inflection: number | null): string {
  const m = QUADRANT_META[q];
  const scores = (quality != null && inflection != null)
    ? `Quality (returns, cash, margin level, whether it makes money) · `
      + `Inflection (growth, the CHANGE in margin, the direction of the guide) — the bars show how much of each was earned. `
    : '';
  return `${scores}${m.tagline} Open the card for the component-by-component breakdown.`;
}

/** A 2px meter. The score pair is the point of the badge, and two bars say
 *  "these are two different axes" in a way that two numbers side by side do
 *  not — it is the same bar the setup scorecard already uses, at chip scale. */
function AxisBar({ v, color }: { v: number; color: string }) {
  return (
    <span aria-hidden style={{
      display: 'block', width: 22, height: 2.5, borderRadius: 2,
      backgroundColor: 'color-mix(in srgb, currentColor 25%, transparent)', overflow: 'hidden',
    }}>
      <span style={{
        display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, v))}%`,
        backgroundColor: color,
      }} />
    </span>
  );
}

/**
 * The quadrant badge: icon, name, and the two scores as a compact pair with a
 * meter behind each. Rendered in the chip row beside the tier, never instead of
 * it. A row whose payload has no quadrant renders nothing at all.
 */
export function QuadrantBadge({ r }: { r: UsGradedRow }) {
  const q = (r as any).quadrant as EarningsQuadrant | undefined;
  if (!q || !QUADRANT_META[q]) return null;
  const m = QUADRANT_META[q];
  const ql = num((r as any).quality_score);
  const inf = num((r as any).inflection_score);
  return (
    <span title={quadrantTitle(q, ql, inf)} style={{
      display: 'inline-flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap',
      fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, cursor: 'help',
      border: `1px solid ${m.color}`, color: m.color,
      backgroundColor: `color-mix(in srgb, ${m.color} 12%, transparent)`,
    }}>
      <span>{m.icon} {q}</span>
      {(ql != null || inf != null) && (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 5, paddingLeft: 7,
          borderLeft: `1px solid color-mix(in srgb, ${m.color} 45%, transparent)`,
          fontVariantNumeric: 'tabular-nums',
        }}>
          {ql != null && (
            <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
              <span>Q</span><AxisBar v={ql} color={m.color} />
            </span>
          )}
          {ql != null && inf != null && <span style={{ opacity: 0.5 }}>·</span>}
          {inf != null && (
            <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
              <span>I</span><AxisBar v={inf} color={m.color} />
            </span>
          )}
        </span>
      )}
    </span>
  );
}

// ═══ TILE SIZE FOLLOWS SIGNIFICANCE  (zzz609) ══════════════════════════════
//
// Every tile used to be drawn at exactly the same size, which means the card
// asserts that a +48% revenue line and a 55.6% adjusted gross margin deserve
// the same share of your attention. They do not, and the cost is real: eight
// identical boxes have to be READ, one at a time, before the quarter can be
// judged. A card that is scanned in half a second instead of five is a
// different instrument.
//
// So a tile is drawn at one of three weights, and which one it gets is decided
// per card by how much the figure actually moved — not by a fixed ranking.
// The ORDER never changes (revenue, EPS, adjusted EPS, margin, cash), so the
// eye still knows where to look when comparing one card with the next; only
// the emphasis moves. Big type is earned by magnitude, and — just as
// important — a figure that is quietly WRONG earns it too: a cash-conversion
// ratio under 0.5 or free cash flow that has turned negative is exactly the
// number that must not be buried in ten-point grey.
type TileSize = 'lead' | 'normal' | 'compact';
const TILE_SCALE: Record<TileSize, { pad: string; val: number; lab: number; sub: number }> = {
  lead:    { pad: '11px 13px', val: 25, lab: 10.5, sub: 10.5 },
  normal:  { pad: '7px 9px',   val: 15, lab: 10,   sub: 10 },
  compact: { pad: '6px 8px',   val: 13, lab: 9.5, sub: 9.5 },
};

function Tile({ label, value, sub, color, size = 'normal' }: {
  label: string; value: string; sub?: React.ReactNode; color?: string; size?: TileSize;
}) {
  const s = TILE_SCALE[size];
  const lead = size === 'lead';
  return (
    <div style={{
      backgroundColor: lead ? 'var(--mc-bg-2)' : 'var(--mc-bg-1)',
      border: '1px solid var(--mc-bg-4)',
      // The accent bar is the cheapest possible "start here": it costs no
      // vertical space and it is the colour the figure is already carrying.
      borderLeft: lead ? `3px solid ${color || 'var(--mc-text-1)'}` : '1px solid var(--mc-bg-4)',
      borderRadius: 6, padding: s.pad, minWidth: 0,
    }}>
      {/* zzz1162 (owner: "messy, text truncated — institution level") — label and value never cut; the note wraps to two lines */}
      <div style={{ fontSize: s.lab, color: lead ? 'var(--mc-text-2)' : 'var(--mc-text-3)', fontWeight: 700, letterSpacing: 0.3, lineHeight: 1.25 }} title={label}>{label}</div>
      <div style={{ fontSize: s.val, fontWeight: lead ? 900 : 800, color: color || 'var(--mc-text-0)', lineHeight: 1.2, letterSpacing: lead ? -0.5 : 0, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub && <div title={typeof sub === 'string' ? sub : undefined} style={{ fontSize: s.sub, color: 'var(--mc-text-4)', lineHeight: 1.3, marginTop: 2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>{sub}</div>}
    </div>
  );
}

/**
 * Turn a list of per-tile importance weights into sizes.
 *
 * At most two tiles lead — three "most important" things is none. A lead slot
 * must be EARNED (`LEAD_FLOOR`): on a quarter where nothing moved much, no
 * tile is blown up to shout "+1%", and the row simply reads evenly, which is
 * itself the honest signal. Anything genuinely dull is shrunk so the eye skips
 * it without having to stop.
 */
const LEAD_FLOOR = 28;
const COMPACT_CEIL = 12;
function sizesFor(weights: number[], maxLead = 2): TileSize[] {
  const idx = weights.map((w, i) => [w, i] as const).sort((a, b) => b[0] - a[0]);
  const out: TileSize[] = weights.map((w) => (w <= COMPACT_CEIL ? 'compact' : 'normal'));
  let led = 0;
  for (const [w, i] of idx) {
    if (led >= maxLead || w < LEAD_FLOOR) break;
    out[i] = 'lead'; led++;
  }
  return out;
}
/** Magnitude of a percentage move, damped so a low-base 4,000% does not
 *  permanently own the card: past 100% the extra is worth progressively less. */
function moveWeight(pct: number | null | undefined, swing?: SwingKind): number {
  if (swing) return 55;                       // loss → profit is always a headline
  const p = num(pct);
  if (p == null) return 0;
  const a = Math.abs(p);
  return a <= 100 ? a : 100 + Math.min(20, (a - 100) / 25);
}

/** A percentage surprise off a near-zero estimate is noise dressed as signal —
 *  Domo beat a $0.00 consensus by two cents and the arithmetic reads +5,888%.
 *  Below a dime of estimate, state the beat in cents instead. */
export function surpriseText(r: any): string {
  const est = r.eps_estimate as number | null;
  const act = (r.eps_adj ?? r.eps_curr) as number | null;
  const pct = r.eps_surprise_pct as number | null;
  // A NEGATIVE ESTIMATE NEEDS THE CENTS TOO, NOT JUST A NEAR-ZERO ONE.
  //
  // The engine only publishes `eps_surprise_pct` off a base of $0.10 or more —
  // a percentage of a LOSS estimate says the opposite of what it looks like —
  // so for a company the street expected to lose money there is no percentage
  // and this used to fall through and return an empty string. Titan Machinery's
  // −$0.57 consensus left the card with no surprise at all. The condition is
  // therefore the engine's own: no positive base of at least a dime, state the
  // surprise in cents. `act - est` is signed, so guiding or delivering a
  // SMALLER loss is a beat, exactly as it should be.
  if (est != null && act != null && !(est >= 0.1)) {
    const d = act - est;
    return `${d >= 0 ? 'beat by' : 'missed by'} $${Math.abs(d).toFixed(2)}`;
  }
  if (pct == null) return '';
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%`;
}
export function surpriseChip(r: any): string {
  const t = surpriseText(r);
  return /%$/.test(t) ? `vs est ${t}` : t;
}

export const growthColor = (v: number | null | undefined) =>
  v == null ? 'var(--mc-text-3)' : v >= 25 ? 'var(--mc-bullish)' : v >= 0 ? 'var(--mc-text-0)' : 'var(--mc-bearish)';

/**
 * The value+colour for a growth tile, in one place.
 *
 * A percentage is refused when the prior-year base was zero or negative — a
 * loss of $0.31 turning into $1.59 of profit is not "+613%". That refusal used
 * to leave a bare dash on the card, which threw away the most important fact
 * about the quarter (Semtech's Q2 FY27 read "—" on exactly this). So when the
 * engine names a swing, the swing is printed instead of the percentage: they
 * are mutually exclusive by construction and neither is ever invented.
 *
 * `fallback` is the value shown when there is neither a percentage nor a swing
 * but the level itself is worth showing (the adjusted-EPS tile in a company's
 * first year of coverage prints "$0.71" rather than a dash).
 */
export function swingTile(pct: number | null | undefined, swing: SwingKind, fallback?: string):
  { value: string; color?: string } {
  const p = num(pct);
  if (p != null) return { value: fmtPct(p), color: growthColor(p) };
  if (swing) return { value: SWING_LABEL[swing], color: SWING_GOOD[swing] ? 'var(--mc-bullish)' : 'var(--mc-bearish)' };
  if (fallback) return { value: fallback, color: 'var(--mc-text-0)' };
  return { value: '—', color: 'var(--mc-text-3)' };
}

/**
 * SLOTS — how /us-conviction-beats decorates this card without forking it.
 *
 * The bench has three things to say that a graded tier list does not: its own
 * BUY/WATCH verdict, how the name has drifted since the print, and a way to
 * take it off the bench. Rather than let the bench keep a second, smaller card
 * (which is how the two pages drifted apart in the first place), those arrive
 * as optional slots and everything else on the card stays identical on both
 * tabs by construction.
 */
export function UsEarningsCard({ r, open, onToggle, panelId: pid, extraChips, topRight, footer }: {
  r: UsGradedRow; open: boolean; onToggle: () => void; panelId: string;
  /** Chips prepended to the chip row — the bench's tier, verdict, drift state
   *  and tradeability. They go in the CHIP ROW and not below the narrative on
   *  purpose: the collapsed card ends at the narrative, on both tabs. */
  extraChips?: React.ReactNode;
  /** Absolutely positioned in the card's top-right — the bench's remove ×. */
  topRight?: React.ReactNode;
  /** zzz1041 — one line above the expand strip: the bench's Bought · Watchlist · Rejected mark. */
  footer?: React.ReactNode;
}) {
  const meta = TIER_META[r.tier];
  // zzz696 — badge chips are opt-in; the tier, PRELIM and the numbers are not.
  const [showBadges] = useCardBadges();
  const opmD = (r.opm_pct != null && r.opm_prev_pct != null) ? r.opm_pct - r.opm_prev_pct : null;
  // GAAP EPS growth only — never the grading axis, which may be the adjusted
  // basis (see `eps_gaap_yoy_pct` in us-earnings-core).
  const gaapEpsY = (r as any).eps_gaap_yoy_pct !== undefined
    ? ((r as any).eps_gaap_yoy_pct as number | null)
    : (r.eps_prev != null && r.eps_prev > 0 && r.eps_curr != null
        ? ((r.eps_curr - r.eps_prev) / r.eps_prev) * 100 : null);
  const adjEpsCur = num((r as any).eps_adj_curr ?? (r as any).eps_adj);
  const adjEpsPrev = num((r as any).eps_adj_prev);
  const epsEst = num((r as any).eps_estimate);
  const surp = num((r as any).eps_surprise_pct);
  const hasAdjEps = adjEpsCur != null;
  return (
    <div style={{
      backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-bg-4)',
      borderRadius: 'var(--mc-radius)', padding: 12, borderTop: `3px solid ${meta.color}`,
      // A grid item defaults to min-width:auto, which lets a wide child (the
      // panel's tables) push the whole column out. Zero here is what makes the
      // tables scroll inside themselves instead of scrolling the page.
      minWidth: 0, position: 'relative',
    }}>
      {topRight && <div style={{ position: 'absolute', top: 6, right: 6, zIndex: 2 }}>{topRight}</div>}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', paddingRight: topRight ? 18 : 0 }}>
        <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--mc-text-0)' }}>{r.ticker}</span>
        {/* THE TIER TRAVELS WITH THE TICKER. On the Opportunities tab the tier is
            a section heading, so once you have scrolled a few cards down there is
            nothing on screen saying which section you are in — the owner's words:
            "when i scrol down with many comoany names i need to go page uptto
            check which set strong lkike taht". A compact tier tag on every card
            header answers that without scrolling, and it costs one line. */}
        <span
          title={`${meta.label} — ${meta.tagline}`}
          style={{
            fontSize: 9, fontWeight: 800, letterSpacing: 0.4, lineHeight: 1,
            padding: '3px 5px', borderRadius: 3, whiteSpace: 'nowrap',
            // zzz818 — mixed with the theme text colour so a yellow MIXED
            // stays readable on the light theme and in print.
            color: `color-mix(in srgb, ${meta.color} 60%, var(--mc-text-1))`, border: `1px solid ${meta.color}`,
            background: `${meta.color}14`, alignSelf: 'center',
          }}
        >
          {meta.icon} {meta.label}
        </span>
        {/* THE NAME, AND THE NAME THE READER KNOWS IT BY.
            Ticker P is "Everpure, Inc." — Pure Storage since January 2026 —
            and a card headed with a name nobody recognises beside a ticker
            everybody does reads as a ticker/company mismatch. SEC publishes
            the former name for two years after a rename; it is shown here for
            exactly as long as SEC carries it, and never invented. */}
        <span style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {r.company}
          {(r as any).former_name && (
            <span style={{ color: 'var(--mc-text-4)' }}> · formerly {(r as any).former_name}</span>
          )}
        </span>
        {/* zzz804 — the 0–100 composite used to sit here ("83", "86") and read as
            a score out of 100 beside the verdict. The owner's rule is no visible
            0–100 scores: the verdict is the word in the tier tag. The number is
            kept on the row for ranking only. */}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0 9px' }}>
        {extraChips}
        {/* BESIDE the tier, never instead of it. On the Opportunities tab the
            tier is the section heading above the card; on the bench it is the
            first of `extraChips`. Either way this lands immediately after it. */}
        {/* zzz696 — PRELIM stays whatever the badge switch says. It is not a
            label, it is a warning that these figures are provisional and the
            cash flow has not arrived yet; hiding a caveat to reduce clutter is
            how a reader ends up trusting a number the engine already doubted.
            `extraChips` above carries the TIER on the bench, and stays too. */}
        {(r as any).prelim && <Chip text="PRELIM · GAAP pending" color="#8B5CF6" />}
        {/* zzz703 — the A/B/F/G pattern is a VERDICT about what kind of
            quarter this is, not a badge, so it stays visible when badges are
            switched off. It never affects the tier. */}
        {(() => {
          const ab = classifyGradedRow(r);
          if (!ab) return null;
          const m = ABFG_META[ab.pattern];
          return <Chip text={`${m.icon} ${ab.pattern} · ${m.name}`} color={m.color}
            title={`${ab.because}\n\nThe bet: ${m.bet}\n\nWhat ends it: ${ab.exitCondition}`} />;
        })()}
        {showBadges && <>
        <QuadrantBadge r={r} />
        <Chip text={r.quarter} />
        {r.sector && <Chip text={r.sector} />}
        {r.market_cap_musd != null && <Chip text={fmtUsd(r.market_cap_musd)} />}
        {/* zzz890 — did the street carry this print into its estimates? */}
        <UsEstimateRevisionChip ticker={r.ticker} filingDate={(r as any).filing_date || (r as any).session_day || null} />
        {/* "EPS beat −10%" IS NOT A SENTENCE. The word was fixed while the
            number was signed, so a miss came out labelled a beat and the reader
            had to notice the minus to know which it was. The noun now follows
            the sign, and the sign is no longer printed twice. */}
        {(r as any).eps_surprise_pct != null && (() => {
          const p = (r as any).eps_surprise_pct as number;
          const noun = Math.abs(p) < 0.5 ? 'EPS in line' : p > 0 ? 'EPS beat' : 'EPS miss';
          const mag = surpriseChip(r).replace(/^vs est\s*/, '').replace(/^[+−-]/, '');
          return (
            <Chip text={Math.abs(p) < 0.5 ? noun : `${noun} ${mag}`}
              color={p >= 5 ? '#10B981' : p <= -5 ? '#EF4444' : undefined} />
          );
        })()}
        {/* TWO CHIPS, BECAUSE THERE ARE TWO QUESTIONS.
            "Guidance raised" compares the new outlook to the company's OWN
            previous one; whether the outlook clears CONSENSUS is a separate
            fact that can point the other way — SentinelOne's Q2 FY27 release
            raised its own FY27 outlook and guided adjusted EPS below the
            street, and one green chip stated only the flattering half. The
            first chip now says whose expectation it is measured against, and
            the second states the street's side, naming the metrics it covers
            so it cannot be read as an all-clear on the ones it does not. */}
        {/* THE CHIP AND THE BLOCK BELOW IT NOW SHARE ONE VERDICT.
            This chip used to print the release's PROSE label while the
            guidance block twelve lines down printed the arithmetic on the two
            releases' stated ranges. SentinelOne's Q2 FY27 card said
            "📣 Own outlook raised" over a block that said "FY27 GUIDE · MIXED
            VS OWN PRIOR GUIDE", and the block was right: revenue and operating
            income up, adjusted EPS cut 11.4%. Salesforce and Autodesk sat in
            the same state; HP Inc. sat in it on a quarter guide. Both now call
            `ownGuideVerdict` on the same figures and the same changes, so the
            top of the card cannot say something the middle contradicts. */}
        {(() => {
          const gv = ownGuideVerdict((r as any).guidance_figures, (r as any).guide_change, (r as any).guidance);
          if (!gv) return null;
          const word = gv.verdict === 'RAISED' ? 'raised' : gv.verdict === 'LOWERED' ? 'cut'
            : gv.verdict === 'MIXED' ? 'mixed' : 'reiterated';
          const color = gv.verdict === 'RAISED' ? '#10B981' : gv.verdict === 'LOWERED' ? '#EF4444' : '#FACC15';
          return (
            <Chip text={`📣 Own outlook ${word}`} color={color}
              title={`Versus the company's own previous guidance — not versus consensus. ${
                gv.computed
                  ? 'Computed from the two releases’ own stated ranges, line by line; a revision that raised some lines and cut others reads "mixed".'
                  : 'Read from the release’s own wording — there was no prior stated range to measure it against.'}`} />
          );
        })()}
        {(() => {
          // ── THE CHIP AND THE CAVEAT NOW AGREE.                    (zzz709)
          //
          // These were computed independently and could contradict each other
          // on the same card: a grey "Guide in line w/ street (FY only)"
          // sitting beside a caveat reading "guides Q3 FY27 adj. EPS below
          // this quarter". Both statements were true — the first about the
          // YEAR against consensus, the second about the QUARTER against the
          // company's own last print — and together they were incoherent.
          //
          // The guide-down is the more actionable of the two and it wins the
          // chip, because a reader who takes "in line" at face value and
          // scrolls past is exactly who Braze and ServiceTitan caught out.
          // The FY comparison is not thrown away; it moves into the tooltip.
          const sc = streetChip((r as any).guidance_figures);
          const gd = ((r as any).caveat_tags || [])
            .find((t: string) => /^guides .* below this quarter$/.test(t));
          if (gd) {
            const detail = String(gd).replace(/^guides /, '').replace(/ below this quarter$/, '');
            return (
              <Chip text={`🎯 Guides ${detail} BELOW this quarter`} color="var(--mc-bearish)"
                title={`Measured against the company's OWN just-reported quarter, not consensus — no quarterly consensus exists for this filer.${
                  sc ? `\n\nAgainst the street, separately: ${sc.text.replace(/^🎯 /, '')}` : ''}`} />
            );
          }
          return sc ? <Chip text={sc.text} color={sc.color} title={sc.title} /> : null;
        })()}
        {r.is_elite && <Chip text="⭐ ELITE" color="#F59E0B" />}
        {r.multibagger_setup && <Chip text="💎 MULTIBAGGER" color="#8B5CF6" />}
        {num((r as any).rule40?.score) != null && <Rule40Chip r40={(r as any).rule40 as Rule40Like} />}
        {num((r as any).roce?.pct) != null && (
          <Chip text={`ROCE ${(r as any).roce.pct.toFixed(0)}%`}
            color={(r as any).roce.pct >= 20 ? 'var(--mc-bullish)' : (r as any).roce.pct < 8 ? 'var(--mc-bearish)' : undefined} />
        )}
        {num((r as any).setup?.score) != null && (
          <Chip text={`ENTRY · ${(r as any).setup.verdict}`}
            title="Price and valuation context around the print (breakout, volume, P/E vs peers). It never changes the grade above."
            color={SETUP_VERDICT_COLOR[(r as any).setup.verdict] || undefined} />
        )}
        {(r.pead_score ?? 0) >= 70 && <Chip text="🔥 PEAD drift likely" color="#EF4444" title="Post-earnings drift proxy — price context, not part of the grade." />}
        </>}
      </div>

      <GuideOneLiner r={r} />

      <TileRow r={r} gaapEpsY={gaapEpsY} opmD={opmD}
        adjEpsCur={adjEpsCur} adjEpsPrev={adjEpsPrev} epsEst={epsEst} surp={surp} hasAdjEps={hasAdjEps} />

      <SecondaryTiles r={r} />

      {(r as any).eps_adj != null && (
        <div style={{
          marginTop: 7, padding: '5px 8px', borderRadius: 6, backgroundColor: 'var(--mc-bg-1)',
          border: '1px solid var(--mc-bg-4)', fontSize: 11, color: 'var(--mc-text-2)',
          display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline',
        }}>
          <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--mc-text-3)', letterSpacing: 0.3 }}>STREET BASIS</span>
          <span>adj. EPS <b style={{ color: 'var(--mc-text-0)' }}>${Number((r as any).eps_adj).toFixed(2)}</b></span>
          {/* THE ONE-OFF THE COMPANY PUT INSIDE ITS OWN ADJUSTED NUMBER.
              Burlington's "$2.96 including an approximate $0.60 benefit
              related to tariff refunds" — the ex-item figure is what the
              surprise beside it is measured on, and the reader sees both. */}
          {(r as any).eps_adj_ex_oneoff != null && (r as any).one_off_total_per_share != null && (
            <span style={{ color: 'var(--mc-caution, #F59E0B)' }} title={((r as any).one_offs || []).map((o: any) => o.quote).join('\n')}>
              → core <b>${Number((r as any).eps_adj_ex_oneoff).toFixed(2)}</b> ex {Number((r as any).one_off_total_per_share) > 0 ? '+' : '−'}${Math.abs(Number((r as any).one_off_total_per_share)).toFixed(2)} {((r as any).one_offs || []).find((o: any) => o.included)?.label ?? 'one-off'}
            </span>
          )}
          {/* THE ONE-OFF THE RELEASE PRICED ONLY IN DOLLARS.
              Kohl's stated $150m of tariff refunds received in the quarter and
              never put a per-share figure on it, so there is no core EPS to
              show — only the item, its size and the sentence it came from. No
              cents figure is derived from it here or anywhere else. */}
          {(r as any).eps_adj_ex_oneoff == null
            && Array.isArray((r as any).abs_one_offs)
            && (r as any).abs_one_offs.some((o: any) => o.amount_usd > 0) && (() => {
              const o = (r as any).abs_one_offs.filter((x: any) => x.amount_usd > 0)
                .sort((a: any, b: any) => b.amount_usd - a.amount_usd)[0];
              return (
                <span style={{ color: 'var(--mc-caution, #F59E0B)' }} title={o.quote}>
                  → includes ≈${(o.amount_usd / 1e6).toFixed(0)}m of {o.label} · per-share effect not stated
                </span>
              );
            })()}
          {/* A REFUSED ESTIMATE IS NOT PRINTED AT ALL — not even without a
              surprise beside it.
              The engine already declines to compute a surprise when the
              consensus on file and the actual are struck on different bases
              (`eps_basis_note`), but this line went on printing "vs est
              $-0.23" immediately to the right of a +$0.08 actual. Two numbers
              set side by side on one line ARE a comparison, whatever the
              footnote underneath says: the owner read SentinelOne's card,
              subtracted them himself and reported the bug as unfixed. A figure
              the engine has just declared unusable may not appear where it
              will be used. The line now states the absence and the note below
              states the reason. */}
          {(r as any).eps_estimate != null && !(r as any).eps_basis_note && (
            <span>vs est ${Number((r as any).eps_estimate).toFixed(2)}</span>
          )}
          {(r as any).eps_basis_note && (
            <span style={{ color: 'var(--mc-text-4)' }}>· no comparable street estimate</span>
          )}
          {/* The surprise is rendered only when the engine published one. It
              refuses to publish one when the estimate is not on this actual's
              basis, and the note below says so IN PLACE of the beat — two
              figures side by side with nothing between them is an invitation to
              subtract, which is the mistake this whole guard exists to stop. */}
          {!(r as any).eps_basis_note && (r as any).eps_surprise_pct != null && (
            <b style={{ color: (r as any).eps_surprise_pct >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>
              {surpriseText(r)}
            </b>
          )}
          {(r as any).eps_basis_note
            ? <span style={{ color: 'var(--mc-caution, #F59E0B)' }}>· {(r as any).eps_basis_note}</span>
            : (r as any).eps_adj_ex_oneoff != null
            ? <span style={{ color: 'var(--mc-text-4)' }}>· surprise measured on the core figure; the release states the adjusted figure includes the item</span>
            : <span style={{ color: 'var(--mc-text-4)' }}>· adjusted figures exclude one-offs, so they differ from the GAAP tile</span>}
        </div>
      )}

      <SignalRow signals={(r as any).signals} />

      <AiSummary docs={(r as any).filing_docs} ticker={r.ticker} releaseUrl={(r as any).release_url ?? null} filingDate={r.filing_date}
        company={(r as any).company ?? null} quarter={(r as any).quarter ?? null} tier={(r as any).tier ?? null} eps={epsFactsOf(r)} />

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', margin: '9px 0 0', fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)' }}>
        <span>Reaction <b style={{ color: r.d1_pct == null ? 'var(--mc-text-3)' : r.d1_pct >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{fmtPct(r.d1_pct, 1)}</b></span>
        <span>Since <b style={{ color: r.move_pct == null ? 'var(--mc-text-3)' : r.move_pct >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{fmtPct(r.move_pct, 1)}</b></span>
        <span>RS <b style={{ color: 'var(--mc-text-0)' }}>{r.rs_rating ?? '—'}</b></span>
        <span>Stage <b style={{ color: r.stage === 4 ? 'var(--mc-bearish)' : r.stage === 2 ? 'var(--mc-bullish)' : 'var(--mc-text-0)' }}>{r.stage ?? '—'}</b></span>
        {/* zzz690 — DISTANCE FROM THE 52-WEEK HIGH, which was the strongest
            single raw number on the card and the only one not shown.
            Measured across the 506-name bench, by how far below the high a
            name sat when it reported:
                within 5%     +8.0% since print, 80% of them up
                5-12% below   −0.1%,             34% up
                12-25% below  −5.6%,             22% up
                over 25%      −9.7%,             20% up
            An 18-point spread, monotone — wider than any fundamental field
            measured (revenue growth spanned 4.6, EPS growth 1.9). Meanwhile
            PEAD, which runs BACKWARDS in the same sample, was on this row
            wearing a flame. The number that mattered most was the one the card
            never printed, so it is printed now.
            Colour follows the buckets, not a gradient, so the eye reads the
            bucket rather than interpolating a shade. */}
        {typeof r.pct_from_52w_high === 'number' && (
          <span title="How far below its 52-week high the stock sat at this print. Across the bench: within 5% ran +8.0% since print (80% of them up); more than 25% below ran −9.7% (20% up). The widest spread of any single number on this card — and note that two of the strongest predictors here are price, not fundamentals, so read the ordering rather than the magnitude.">
            52w high{' '}
            <b style={{
              color: r.pct_from_52w_high >= -5 ? 'var(--mc-bullish)'
                : r.pct_from_52w_high >= -12 ? 'var(--mc-text-0)'
                : r.pct_from_52w_high >= -25 ? 'var(--mc-warn, #F59E0B)'
                : 'var(--mc-bearish)',
            }}>{r.pct_from_52w_high >= 0 ? 'at high' : `${r.pct_from_52w_high.toFixed(0)}%`}</b>
          </span>
        )}
        <span>{fmtPx(r.price)}{r.pe ? ` · P/E ${r.pe}` : ''}</span>
        {/* zzz804 — everything on this line is PRICE CONTEXT. It is shown so
            the reader sees what the market did, and it never moves the grade. */}
        <span style={{ color: 'var(--mc-text-4)', fontStyle: 'italic' }} title="Reaction, distance from the high, stage, RS, P/E and liquidity are market context. None of them raises or lowers the grade.">
          price context · not graded
        </span>
      </div>

      <div style={{ fontSize: 'var(--mc-text-xs)', color: 'var(--mc-text-2)', marginTop: 9, lineHeight: 1.5 }}>
        {r.narrative}
      </div>
      {/* ── THE COLLAPSED CARD ENDS AT THE NARRATIVE ──────────────────────
          Everything that used to sit here — the guided ranges, the press-release
          guidance quotes, the methodology/caveat chips, the PRELIM note and the
          filing links — now lives in the expand panel below. The card was long
          enough that a screen held two of them; the point of a tier list is to
          scan twenty. Nothing was dropped: the panel already rendered the guide
          ranges (GUIDE VS. EXPECTATIONS), the quotes (GUIDANCE LANGUAGE) and the
          filing links (its footer), so those collapsed copies were duplicates and
          are simply gone; the chips and the PRELIM note had no copy there and were
          moved into the panel's METHODOLOGY & CAVEATS section. ─────────────── */}

      {footer && <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px dashed var(--mc-bg-4)' }}>{footer}</div>}
      {/* ── the expand strip · every card gets one, however sparse the row ── */}
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={pid} style={moreStrip(open)}>
        {open
          ? <><ChevronUp className="w-3 h-3" /> LESS</>
          : <><ChevronDown className="w-3 h-3" /> MORE · guidance, trend, context</>}
      </button>
      {open && (
        <div id={pid}>
          <DetailPanel r={r as UsRowX} />
          {/* WHAT IT IS WORTH — price = EPS × multiple, made explicit  (zzz628).
              The card has always said whether the business is good and whether
              it is inflecting; it has never said what that is worth, which is
              the question the reader is actually holding. Computed entirely
              from the filed quarters already on this row, so it costs no
              fetch and contains no estimate anyone else made. */}
          <UsValuationPanel e={r as any} />
          {/* THE PROCESS — which kind of quarter this is, whether management
              does what it says, and what is holding the demand up (zzz630). */}
          <UsProcessPanel e={r as any} />
          <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={pid} style={moreStrip(true)}>
            <ChevronUp className="w-3 h-3" /> LESS
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * zzz971 — ONE THIN LINE: did management raise, keep or lower its guidance? Always shown (not a badge). The server sets
 * `guide_line` from the release, the earnings-call write-ups and, when allowed, an AI web check; a row read before that
 * runs gets the same verdict from its own release figures here.
 */
export function GuideOneLiner({ r }: { r: UsGradedRow }) {
  const gl: GuideLine = ((r as any).guide_line && typeof (r as any).guide_line.text === 'string') ? (r as any).guide_line : guideLine(r);
  const color = gl.direction === 'raised' ? 'var(--mc-bullish)'
    : gl.direction === 'lowered' || gl.direction === 'withdrawn' ? 'var(--mc-bearish)'
    : gl.direction === 'mixed' || gl.direction === 'cautious' ? 'var(--mc-caution, #F59E0B)'
    : 'var(--mc-text-3)';
  const moved = (r as any).tier_before_guide_check;
  return (
    <div title={[gl.title, gl.source ? `Source: ${gl.source}` : ''].filter(Boolean).join('\n')}
      style={{ fontSize: 11, lineHeight: 1.35, color: 'var(--mc-text-2)', margin: '-3px 0 8px', display: 'flex', gap: 5, alignItems: 'baseline', minWidth: 0 }}>
      <span aria-hidden style={{ flexShrink: 0 }}>{GUIDE_LINE_GLYPH[gl.direction]}</span>
      {/* zzz1162 — the guidance figures are the point of the line: up to three lines, never cut mid-number */}
      <span style={{ minWidth: 0, flex: 1, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        <b style={{ color }}>{gl.text.split(' — ')[0]}</b>
        {gl.text.includes(' — ') && <span> — {gl.text.split(' — ').slice(1).join(' — ')}</span>}
        {moved && <span style={{ color: 'var(--mc-text-4)' }}> · moved from {moved} to MIXED</span>}
        {gl.source && gl.source !== 'the release' && <span style={{ color: 'var(--mc-text-4)' }}> · {gl.source}</span>}
      </span>
      {gl.url && /^https?:\/\//.test(gl.url) && (
        <a href={gl.url} target="_blank" rel="noopener noreferrer" style={{ flexShrink: 0, color: 'var(--mc-text-4)' }} aria-label="Open the source">
          <ExternalLink className="w-3 h-3" />
        </a>
      )}
    </div>
  );
}

export function moreStrip(open: boolean): React.CSSProperties {
  return {
    width: '100%', marginTop: 9, padding: '6px 8px', borderRadius: 6,
    border: `1px solid ${open ? 'var(--mc-cyan)' : 'var(--mc-bg-4)'}`,
    backgroundColor: open ? 'color-mix(in srgb, var(--mc-cyan) 10%, transparent)' : 'var(--mc-bg-1)',
    color: 'var(--mc-cyan)', fontSize: 'var(--mc-text-xs)', fontWeight: 800, letterSpacing: 0.3,
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// THE MAIN TILE ROW — AND THE RULE THAT A TILE WITH NOTHING TO SAY IS NOT DRAWN
//
// The payload contract (src/lib/us-expand-contract.md) says the UI must render
// what is present and silently omit the rest, "never a placeholder row of
// dashes". The tile row did not honour it: every card drew all five tiles
// whatever the row carried, which produced rows that state nothing at all —
//
//   BKE   REVENUE  —   — → —      an 8-K print whose 10-Q is not on EDGAR yet,
//                                 so the announced quarter has no XBRL revenue
//   BXBL  REVENUE  —   — → —      a filer that tags NO revenue concept at all
//         EPS·GAAP —   EPS not tagged
//   NEXM  REVENUE  —   — → —      pre-revenue explorer: nothing to report
//
// A tile is now drawn only when the row has a current value or a prior value
// for it. Nothing else changes: a tile with a current value and no prior still
// renders (that is information), and no tile is ever invented.
//
// AND $0 IS NOT THE SAME FACT AS "ABSENT".
// T3 Defense reported $4.0M against a prior-year quarter of exactly zero and
// the card read "REVENUE — $0K → $4.0M": a dash because `yoyPct` correctly
// refuses to divide by a zero base, and "$0K" because the money formatter has
// no case for an exact zero. A first dollar of revenue is one of the most
// important things a card can say, so a zero prior is now printed as "$0" and
// the growth cell says "First revenue" instead of refusing to speak. PHGE
// (BiomX), whose prior year is genuinely ABSENT rather than zero, gets the
// level and "no prior base" — a different sentence for a different fact.
// ═══════════════════════════════════════════════════════════════════════════

/** `fmtUsd` renders 0 as "$0K", which reads like a rounding artefact. An exact
 *  zero is a fact and is printed as one. */
function fmtUsdLevel(musd: number | null | undefined): string {
  return musd === 0 ? '$0' : fmtUsd(musd);
}

function TileRow({ r, gaapEpsY, opmD, adjEpsCur, adjEpsPrev, epsEst, surp, hasAdjEps }: {
  r: UsGradedRow; gaapEpsY: number | null; opmD: number | null;
  adjEpsCur: number | null; adjEpsPrev: number | null; epsEst: number | null;
  surp: number | null; hasAdjEps: boolean;
}) {
  // Each tile is pushed with an importance weight; `sizesFor` turns the set
  // into sizes once every tile is known, so emphasis is decided by the whole
  // quarter rather than by each figure in isolation.
  const parts: Array<{ node: (size: TileSize) => React.ReactNode; w: number }> = [];
  const deV = useDebtEquityOf((r as any).ticker);   // zzz1077

  // ── REVENUE ────────────────────────────────────────────────────────────
  const revNow = num(r.revenue_curr_musd);
  const revPrev = num(r.revenue_prev_musd);
  if (revNow != null || revPrev != null) {
    let value: string, color: string | undefined, sub: string;
    if (r.sales_yoy_pct != null) {
      ({ value, color } = swingTile(r.sales_yoy_pct, null));
      sub = `${fmtUsdLevel(revPrev)} → ${fmtUsdLevel(revNow)}`;
    } else if (revPrev === 0 && revNow != null && revNow > 0) {
      // A real zero base. There is no percentage off zero, but there is a fact.
      value = 'First revenue'; color = 'var(--mc-bullish)';
      sub = `$0 → ${fmtUsdLevel(revNow)}`;
    } else if (revNow != null && revPrev == null) {
      value = fmtUsdLevel(revNow); color = 'var(--mc-text-0)';
      sub = 'no prior base';
    } else if (revNow == null && revPrev != null) {
      value = 'Not tagged'; color = 'var(--mc-text-3)';
      sub = `prior ${fmtUsdLevel(revPrev)}`;
    } else {
      ({ value, color } = swingTile(null, null));
      sub = `${fmtUsdLevel(revPrev)} → ${fmtUsdLevel(revNow)}`;
    }
    parts.push({
      node: (size) => <Tile key="rev" label="REVENUE" value={value} color={color} sub={sub} size={size} />,
      // Revenue carries a floor: it is the line every other figure is a
      // consequence of, so it is never the tile the eye is taught to skip.
      w: Math.max(14, moveWeight(r.sales_yoy_pct)),
    });
  } else {
    // zzz1160 (owner: "some fields are critical and should always be there") — revenue is never silently absent: the tile says why
    const isFin = !!(r as any).is_financial;
    const bR = num((r as any).bank_revenue_curr_musd), bRP = num((r as any).bank_revenue_prev_musd), bRY = num((r as any).bank_revenue_yoy_pct);
    if (isFin && bR != null) {
      // zzz1161 — a lender's top line: net interest income + non-interest (fee) income
      parts.push({ w: Math.max(14, moveWeight(bRY)), node: (size) => (
        <Tile key="rev" label="TOTAL REVENUE (BANK)" size={size} {...swingTile(bRY, null)}
          sub={`${fmtUsdLevel(bRP)} → ${fmtUsdLevel(bR)} · interest + fee income`} />
      ) });
    } else if (!isFin || (num((r as any).nii_curr_musd) == null && num((r as any).nii_prev_musd) == null))   // zzz1161b — a lender's top line is the NET INTEREST INCOME tile below; no "n/a" revenue tile beside it
    parts.push({
      node: (size) => <Tile key="rev" label="REVENUE" size={size} value="Not read yet" color="var(--mc-text-3)"
        sub={isFin ? 'a lender reports net interest income, not revenue' : (r as any).prelim ? 'not found in the release; follows with the 10-Q' : 'not in the filing data'} />,
      w: 10,
    });
  }

  // zzz1161 (owner: "lenders report net interest income, not revenue — are you showing the correct metrics?") — a lender is judged
  // on NET INTEREST INCOME growth and on what its credit risk cost (provision for credit losses). Shown in addition to the rest.
  // zzz1163 — only for a LENDER: a REIT or land company is "financial" by its industry code but earns rent, not interest; the tile
  // shows when a net-interest figure exists for either year (a lender always has last year's in its filings)
  if ((r as any).is_financial && (num((r as any).nii_curr_musd) != null || num((r as any).nii_prev_musd) != null)) {
    const nii = num((r as any).nii_curr_musd), niiP = num((r as any).nii_prev_musd), niiY = num((r as any).nii_yoy_pct);
    parts.push({ w: nii != null ? Math.max(14, moveWeight(niiY)) : 10, node: (size) => nii != null
      ? <Tile key="nii" label="NET INTEREST INCOME" size={size} {...swingTile(niiY, null)} sub={`${fmtUsdLevel(niiP)} → ${fmtUsdLevel(nii)}`} />
      : <Tile key="nii" label="NET INTEREST INCOME" size={size} value="Not read yet" color="var(--mc-text-3)"
          sub={(r as any).prelim ? 'not found in the release; follows with the 10-Q' : 'not in the filing data'} /> });
    const pv = num((r as any).provision_curr_musd), pvP = num((r as any).provision_prev_musd);
    if (pv != null) {
      // a LOWER provision is the good direction
      const up = pvP != null ? pv > pvP : null;
      parts.push({ w: 8, node: (size) => (
        <Tile key="prov" label="CREDIT-LOSS PROVISION" size={size} value={fmtUsdLevel(pv)}
          color={up == null ? undefined : up ? 'var(--mc-bearish)' : 'var(--mc-bullish)'}
          sub={pvP != null ? `year ago ${fmtUsdLevel(pvP)} · ${up ? 'higher (worse)' : 'lower (better)'}` : 'no year-ago figure'} />
      ) });
    }
  }

  // ── EPS · GAAP ─────────────────────────────────────────────────────────
  // GAAP EPS growth ONLY — `eps_yoy_pct` is the grading axis and falls back to
  // the adjusted basis when the GAAP base was a loss; printing that here would
  // label an adjusted number "GAAP". When the base was a loss there is no
  // percentage, so the swing is named instead.
  // A REFUSAL IS NOT AN ABSENCE. When the year-ago quarter and this one sit on
  // different share counts — a split, usually a reverse split, whose factor the
  // filer's own record does not establish — the engine publishes no prior EPS
  // and no growth rate at all. Saying "no prior base" there would be a lie: the
  // prior base exists, it is just not on this quarter's shares. The dollar
  // tiles beside this one are unaffected, which is why they still show.
  const psBlocked = !!(r as any).eps_compare_blocked;
  if (r.eps_curr != null || r.eps_prev != null) {
    parts.push({ w: Math.max(14, moveWeight(gaapEpsY, r.eps_swing)), node: (size) => (
      <Tile key="eps" label="EPS · GAAP" size={size} {...swingTile(gaapEpsY, r.eps_swing)}
        sub={psBlocked
          ? (r.eps_curr != null
              ? `${r.eps_derived ? '≈' : ''}$${r.eps_curr.toFixed(2)} · share count changed, no comparable prior`
              : 'share count changed · no comparable prior')
          : r.eps_prev != null && r.eps_curr != null
          ? `$${r.eps_prev.toFixed(2)} → ${r.eps_derived ? '≈' : ''}$${r.eps_curr.toFixed(2)}`
          : r.eps_curr != null ? `${r.eps_derived ? '≈' : ''}$${r.eps_curr.toFixed(2)} · no prior base`
          : `prior $${r.eps_prev!.toFixed(2)} · not tagged this quarter`} />
    ) });
  }

  // ── EPS · ADJ. ─────────────────────────────────────────────────────────
  // The basis the market actually trades. Its own tile so a company whose GAAP
  // line swung out of a loss still has a growth number, and so the two are
  // never confused.
  if (hasAdjEps) {
    // THE TILE SHOWS THE PAIR THE GROWTH RATE WAS STRUCK FROM.
    //
    // Where the release states a one-off inside its adjusted figure, the grade
    // measures the core number against the company's own comparable prior year
    // (Burlington: $1.72 → $2.37, +38%). The tile was still printing the
    // headline $2.96 beside that +38%, so the two numbers on one tile did not
    // produce the percentage between them. The headline stays visible on the
    // STREET BASIS line, where the one-off is named.
    const coreCur = num((r as any).eps_adj_ex_oneoff);
    const tileCur = coreCur ?? adjEpsCur;
    parts.push({ w: Math.max(14, moveWeight(r.eps_adj_yoy_pct ?? null, r.eps_adj_swing ?? null)), node: (size) => (
      <Tile key="epsadj" size={size} label={coreCur != null ? 'EPS · ADJ. CORE' : 'EPS · ADJ.'}
        {...swingTile(r.eps_adj_yoy_pct ?? null, r.eps_adj_swing ?? null,
        tileCur != null ? `$${tileCur.toFixed(2)}` : '—')}
        // The same suppression as the STREET BASIS line below the tiles: when
        // `eps_basis_note` is set the estimate is on a different basis from
        // this actual, and printing it under the actual is the comparison the
        // engine just refused to make.
        sub={adjEpsPrev != null && tileCur != null
          ? `$${adjEpsPrev.toFixed(2)} → $${tileCur.toFixed(2)}${coreCur != null ? ' core' : ''}`
          : (r as any).eps_basis_note
          ? 'no comparable street estimate'
          : epsEst != null && adjEpsCur != null
          ? `vs est $${epsEst.toFixed(2)}${surp != null ? ` · ${surp >= 0 ? '+' : ''}${surp.toFixed(0)}%` : ''}`
          : 'no prior base'} />
    ) });
  }

  // ── OPM ────────────────────────────────────────────────────────────────
  if (r.opm_pct != null || r.opm_prev_pct != null) {
    // A margin moves in percentage POINTS, and a point is a much bigger event
    // than a point of growth — six points of operating margin is the whole
    // story of a quarter. Scaled accordingly rather than compared raw.
    parts.push({ w: opmD == null ? 6 : Math.min(70, Math.abs(opmD) * 7), node: (size) => (
      <Tile key="opm" label="OPM" size={size} value={r.opm_pct != null ? `${r.opm_pct.toFixed(1)}%` : 'Not tagged'}
        color={r.opm_pct == null ? 'var(--mc-text-3)' : opmD == null ? undefined : opmD >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)'}
        sub={opmD != null ? `${opmD >= 0 ? '+' : ''}${opmD.toFixed(1)}pp YoY`
          : r.opm_prev_pct != null ? `prior ${r.opm_prev_pct.toFixed(1)}%` : 'no prior margin'} />
    ) });
  }

  // zzz1210 — gross margin as its own tile (it was only a chip under Methodology & Caveats, hidden on the summary view):
  // NVT Q3 FY26 37.4% → 35.8% while OPM rose. Same-quarter-a-year-earlier, from the filing's own quarterly series.
  const gmv = (r as any).gross_margin as { now: number; prev: number; delta: number; end: string; prevEnd: string; offset?: string } | undefined;
  if (gmv && Number.isFinite(gmv.now) && Number.isFinite(gmv.delta)) {
    parts.push({ w: Math.min(70, Math.abs(gmv.delta) * 7 + (gmv.delta <= -1.5 ? 20 : 0)), node: (size) => (
      <Tile key="gm" label={gmv.delta <= -1.5 ? 'GROSS MARGIN ⚠' : 'GROSS MARGIN'} size={size} value={`${gmv.now.toFixed(1)}%`}
        color={gmv.delta >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)'}
        sub={`${gmv.delta >= 0 ? '+' : ''}${gmv.delta.toFixed(1)}pp YoY · was ${gmv.prev.toFixed(1)}%${gmv.offset ? ` · ${gmv.offset}` : gmv.delta <= -1.5 ? ' · not offset — caps the grade' : ''}`} />
    ) });
  }

  // zzz1160 — a margin is a critical field: with no operating line (GM, banks), the NET margin from the same figures, labelled as such
  if (r.opm_pct == null && r.opm_prev_pct == null) {
    const ni = num((r as any).net_income_curr_musd), niP = num((r as any).net_income_prev_musd);
    // zzz1161b — a bank with no revenue tag: net income ÷ (net interest income + fee income)
    const rN = revNow ?? num((r as any).bank_revenue_curr_musd), rP = revPrev ?? num((r as any).bank_revenue_prev_musd);
    const nm = ni != null && rN != null && rN > 0 ? (ni / rN) * 100 : null;
    const nmP = niP != null && rP != null && rP > 0 ? (niP / rP) * 100 : null;
    if (nm != null) {
      const d = nmP != null ? nm - nmP : null;
      parts.push({ w: d == null ? 6 : Math.min(60, Math.abs(d) * 6), node: (size) => (
        <Tile key="nm" label="NET MARGIN" size={size} value={`${nm.toFixed(1)}%`}
          color={d == null ? undefined : d >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)'}
          sub={d != null ? `${d >= 0 ? '+' : ''}${d.toFixed(1)}pp YoY · no operating line` : 'no operating line reported'} />
      ) });
    }
  }

  // ── CFO / NI ───────────────────────────────────────────────────────────
  if (r.cfo_to_pat_ratio != null || r.cfo_curr_musd != null) {
    // CASH CONVERSION IS ONLY INTERESTING WHEN IT IS WRONG. A ratio near 1 is
    // what a healthy business does and deserves no emphasis; one below 0.5 says
    // the profit did not arrive as cash, and that is the single figure most
    // worth catching before anything else on the card is believed.
    const cr = r.cfo_to_pat_ratio;
    const cfoW = cr == null ? 5 : cr < 0.5 ? 60 : cr < 0.8 ? 26 : cr >= 2.5 ? 22 : 7;
    parts.push({ w: cfoW, node: (size) => (
      <Tile key="cfo" label="CFO/NI" size={size} value={r.cfo_to_pat_ratio != null ? r.cfo_to_pat_ratio.toFixed(2) : '—'}
        color={r.cfo_to_pat_ratio == null ? undefined : r.cfo_to_pat_ratio >= 1 ? 'var(--mc-bullish)' : r.cfo_to_pat_ratio >= 0.5 ? undefined : 'var(--mc-bearish)'}
        sub={r.cfo_curr_musd != null
          ? `CFO ${fmtUsdLevel(r.cfo_curr_musd)}${(() => {
              const m = /\bQ([1-4])\b/.exec(String((r as any).fiscal_label || ''));
              // The filing states cash flow from the year's start, so every
              // quarter but the first is a subtraction this engine performed.
              return m && m[1] !== '1' ? ' · derived' : '';
            })()}`
          : 'net income not comparable'} />
    ) });
  } else if ((r as any).cash_annual && !(r as any).is_financial) {
    // zzz1068 — the 8-K has no cash-flow statement yet: the last 10-K's same-year CFO ÷ net income,
    // labelled with its year so it is never read as this quarter's figure.
    const ac = (r as any).cash_annual as { cfo_musd: number; ni_musd: number; ratio: number | null; basis: string };
    parts.push({ w: ac.ratio != null && ac.ratio < 0.5 ? 26 : 5, node: (size) => (
      <Tile key="cfo" label="CFO/NI" size={size} value={ac.ratio != null ? ac.ratio.toFixed(2) : ac.ni_musd < 0 ? 'loss yr' : '—'}
        color={ac.ratio == null ? undefined : ac.ratio >= 1 ? 'var(--mc-bullish)' : ac.ratio >= 0.5 ? undefined : 'var(--mc-bearish)'}
        sub={`CFO ${fmtUsdLevel(ac.cfo_musd)} · ${ac.basis} — quarter cash flow not filed yet`} />
    ) });
  }

  // ── DEBT / EQUITY (zzz1077) ─────────────────────────────────────────────
  // A balance-sheet figure, not a quarter's growth: normal size unless debt is heavy (above 1×), when it is worth the eye.
  if (parts.length) {
    const lender = !!(r as any).is_financial;
    const dc = deCell(deV?.de, deV?.basis, lender);
    // zzz1161b — a lender: debt/equity means nothing, so its capital cushion instead (equity ÷ total assets); no tile when unknown
    const ea = num((r as any).equity_assets_pct);
    if (lender) {
      if (ea != null) parts.push({ w: 6, node: (size) => (
        <Tile key="de" label="EQUITY / ASSETS" size={size} value={`${ea.toFixed(1)}%`}
          color={ea >= 9 ? 'var(--mc-bullish)' : ea >= 7 ? undefined : 'var(--mc-bearish)'}
          sub={`capital cushion · balance sheet ${String((r as any).equity_assets_asof || '')}`} />
      ) });
    } else
    parts.push({ w: deV && deV.de > 1 && !lender ? 26 : 5, node: (size) => (
      <Tile key="de" label="DEBT / EQUITY" size={size} value={dc.text} color={TONE_COLOR[dc.tone]}
        sub={<span title={dc.title}>{lender ? 'not meaningful for lenders' : deV ? deV.basis : 'not in source yet'}</span>} />
    ) });
  }

  if (!parts.length) return null;
  // The column count follows what actually rendered, so a card with three
  // tiles shows three full-width tiles rather than three tiles and two holes;
  // the WIDTHS follow the same weights as the type sizes, so the tile that
  // matters is both louder and larger.
  const sizes = sizesFor(parts.map((p) => p.w));
  return (
    // zzz1162 — tiles WRAP onto a second row instead of squeezing seven into one (labels and figures were being cut); a lead tile
    // takes two columns, so the figure that matters stays the largest.
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(112px, 100%), 1fr))', gridAutoFlow: 'row dense', gap: 6, alignItems: 'stretch' }}>
      {parts.map((p, i) => (
        <div key={i} style={{ gridColumn: sizes[i] === 'lead' ? 'span 2' : undefined, display: 'grid', minWidth: 0 }}>{p.node(sizes[i])}</div>
      ))}
    </div>
  );
}

/**
 * The second row of tiles: the numbers that decide a print for the kind of
 * company being graded, in the same grammar as revenue/EPS/OPM/CFO above.
 *
 * Free cash flow is computed from the filing itself (CFO − capex, both from the
 * cash-flow statement). The rest — ARR, RPO/cRPO, net revenue retention,
 * backlog, adjusted EBITDA — exist only in the press release, so they appear
 * for the companies that report them and are simply absent for the rest; a tile
 * is never invented. At most four are shown, most decision-relevant first.
 */

/**
 * What the number was expected to be, printed under the tile that shows it.
 *
 * An earnings feed writes "Adj Gross Margin: 75.0% (Est. 75%)". That estimate is
 * bought from a consensus vendor; no free source carries a consensus gross
 * margin, EBITDA or free cash flow, and even revenue and EPS are dropped as soon
 * as the feed rolls to the next quarter. What we always have instead, for every
 * metric a company chose to guide, is the range the company itself put its name
 * to a quarter ago — the number management was actually measured against. So
 * the tile shows whichever exists and says which of the two it is.
 *
 * The colour is the same three-state rule as everywhere else: inside the range
 * is IN LINE and reads yellow, not red.
 */
export interface TileRef {
  low: number | null; high: number | null; unit: string;
  basis: 'gaap' | 'adjusted' | null;
  source: 'guide' | 'estimate';
  verdict: 'above' | 'below' | 'in-line' | null;
  actual: number | null;
}
const REF_COLOR: Record<string, string> = {
  above: 'var(--mc-bullish)', below: 'var(--mc-bearish)', 'in-line': IN_LINE_COLOR,
};
const REF_GLYPH: Record<string, string> = { above: '\u25B2', below: '\u25BC', 'in-line': '\u2248' };

export function refFor(r: UsGradedRow, ...keys: string[]): TileRef | null {
  const refs = (r as any).tile_refs as Record<string, TileRef> | undefined;
  if (!refs) return null;
  for (const k of keys) {
    const v = refs[k];
    if (v && (v.low != null || v.high != null)) return v;
  }
  return null;
}

/** "(Est. $92.2B) \u25B2" / "(Guide 74.9\u201375.1%) \u2248" — or nothing. */
export function RefSub({ ref: rf }: { ref: TileRef | null }) {
  if (!rf) return null;
  const one = (v: number): string => {
    if (rf.unit === 'pct') return `${Math.round(v * 10) / 10}%`;
    if (rf.unit === 'usd_share') return `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
    const a = Math.abs(v);
    const body = a >= 1e9 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(0)}M` : `$${Math.round(a).toLocaleString()}`;
    return v < 0 ? `-${body}` : body;
  };
  const lo = rf.low, hi = rf.high;
  // Same rule as `fmtGuideRange`: an en-dash between two signed numbers is
  // unreadable ("-$1.75\u2013-$1.25"), so a range with a sign on either end is
  // joined with the word instead.
  const pair = (a: number, b: number): string => {
    const l = one(a), h = one(b);
    return (/^[-+\u2212]/.test(l) || /^[-+\u2212]/.test(h)) ? `${l} to ${h}` : `${l}\u2013${h}`;
  };
  const body = lo == null ? one(hi as number) : hi == null || hi === lo ? one(lo) : pair(lo, hi);
  const word = rf.source === 'estimate' ? 'Est.' : 'Guide';
  const c = rf.verdict ? REF_COLOR[rf.verdict] : 'var(--mc-text-4)';
  return (
    <span style={{ color: 'var(--mc-text-4)' }}>
      {' \u00b7 '}{word} {body}
      {rf.verdict && <b style={{ color: c }}>{' '}{REF_GLYPH[rf.verdict]}</b>}
    </span>
  );
}

export function SecondaryTiles({ r }: { r: UsGradedRow }) {
  const metrics: KeyMetric[] = ((r as any).key_metrics || []) as KeyMetric[];
  const by = new Map<KeyMetricId, KeyMetric>();
  // A metric whose value is not a finite number is not a metric. Without this
  // guard `fmtKeyMetric` renders the literal string "NaN" into a tile, which
  // reads as a figure rather than as the absence of one.
  for (const m of metrics) if (m && Number.isFinite(m.value) && !by.has(m.id)) by.set(m.id, m);

  // The second row is SUPPORTING evidence and is drawn quietly by default —
  // an adjusted gross margin of 55.6% is context, not news. A figure earns
  // normal weight only when it is decisive: free cash flow that has gone
  // negative or swung sign, or a supporting metric that moved hard.
  const parts: Array<{ node: (size: TileSize) => React.ReactNode; w: number }> = [];
  const fcf = (r as any).fcf_curr_musd as number | null | undefined;
  const fcfPrev = (r as any).fcf_prev_musd as number | null | undefined;
  const fcfY = (r as any).fcf_yoy_pct as number | null | undefined;
  // The COMPANY's own free-cash-flow figure wins when it published one: many
  // filers deduct capitalised software or finance-lease payments as well as
  // property capex, so our CFO − capex can differ from the number the market
  // saw. Ours is the fallback, and it says which one is on screen.
  const relFcf = by.get('free_cash_flow');
  if (relFcf) {
    // Cash that is not there is the most important thing on this row.
    parts.push({ w: relFcf.value < 0 ? 58 : Math.min(45, moveWeight(relFcf.yoy_pct) * 0.5), node: (size) => (
      <Tile key="fcf" label="FREE CASH FLOW" size={size} value={fmtKeyMetric(relFcf)}
        color={relFcf.value >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)'}
        sub={<>{relFcf.yoy_pct != null ? `${fmtPct(relFcf.yoy_pct)} YoY · ` : ''}{(relFcf as any).period === 'quarter' ? 'as reported · this quarter' : (relFcf as any).period === 'unconfirmed' ? 'as reported · period not confirmed' : 'as reported'}
          <RefSub ref={refFor(r, 'free_cash_flow:adjusted', 'free_cash_flow')} /></>} />
    ) });
  } else if (fcf != null) {
    const flipped = fcfPrev != null && (fcfPrev >= 0) !== (fcf >= 0);
    parts.push({ w: fcf < 0 ? 58 : flipped ? 50 : Math.min(45, moveWeight(fcfY) * 0.5), node: (size) => (
      <Tile key="fcf" label="FREE CASH FLOW" size={size} value={fmtUsd(fcf)}
        color={fcf >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)'}
        sub={<>{fcfY != null
            // A four-figure percentage says only that last year's base was
            // near zero — Dollar Tree's "+4,228%" is $15.6M going to $675M.
            // The two figures say it better than the ratio does.
            ? (Math.abs(fcfY) >= 300 && fcfPrev != null
                ? `${fmtUsd(fcfPrev)} → ${fmtUsd(fcf as number)} · low base`
                : `${fmtPct(fcfY)} YoY · CFO − capex`)
            : fcfPrev != null ? `was ${fmtUsd(fcfPrev)}` : 'CFO − capex'}
          <RefSub ref={refFor(r, 'free_cash_flow:adjusted', 'free_cash_flow')} /></>} />
    ) });
  }

  const order: Array<[KeyMetricId, string]> = [
    ['arr', 'ARR'], ['rpo', 'RPO'], ['crpo', 'cRPO'], ['nrr', 'NET RETENTION'],
    ['backlog', 'BACKLOG'], ['adj_ebitda', 'ADJ. EBITDA'], ['comparable_sales', 'COMP SALES'],
    ['net_new_arr', 'NET NEW ARR'], ['subscription_revenue', 'SUBSCRIPTION REV'],
    ['operating_margin_adj', 'ADJ. OPM'], ['gross_margin_adj', 'ADJ. GROSS MARGIN'],
    ['customers_100k', 'CUSTOMERS >$100K'],
  ];
  // Which guided line, if any, each reported metric should be measured against.
  // Only pairings that are the SAME measure on the SAME basis — an adjusted
  // gross margin against an adjusted gross-margin guide, never against a GAAP
  // one and never against a different line.
  const REF_KEYS: Partial<Record<KeyMetricId, string[]>> = {
    adj_ebitda: ['ebitda:adjusted'],
    operating_margin_adj: ['operating_margin:adjusted'],
    gross_margin_adj: ['gross_margin:adjusted'],
    comparable_sales: ['comparable_sales'],
    subscription_revenue: ['subscription_revenue'],
  };
  for (const [id, label] of order) {
    if (parts.length >= 4) break;
    const m = by.get(id);
    if (!m) continue;
    const rf = refFor(r, ...(REF_KEYS[id] || []));
    // A level with no year-ago comparison ("reported") is reference material:
    // it cannot have moved, so it never competes for attention.
    parts.push({ w: m.yoy_pct == null ? 3 : Math.min(45, moveWeight(m.yoy_pct) * 0.5), node: (size) => (
      <Tile key={id} label={label} size={size} value={fmtKeyMetric(m)}
        color={m.yoy_pct == null ? undefined : m.yoy_pct >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)'}
        sub={<>{m.yoy_pct != null ? `${fmtPct(m.yoy_pct)} YoY` : 'reported'}<RefSub ref={rf} /></>} />
    ) });
  }
  if (!parts.length) return null;
  // One lead at most on this row, and only for something decisive — the
  // headline belongs to the row above.
  const sizes = sizesFor(parts.map((p) => p.w), 1);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(112px, 100%), 1fr))', gap: 6, marginTop: 6 }}>
      {parts.map((p, i) => p.node(sizes[i]))}
    </div>
  );
}



// ── guide vs. the street: a bracketing range is NOT a miss ─────────────────
/** The neutral third state. Same yellow the MIXED tier and the setup bar use. */

interface GuideStance {
  stance: 'above' | 'in-line' | 'below';
  glyph: '▲' | '≈' | '▼';
  color: string;
  /** Mid-sentence phrase: "…the guide is in line with the street." */
  word: string;
}

/**
 * How a guided RANGE stands against the street's point estimate.
 *
 * This used to compare the estimate with the range's MIDPOINT alone, which
 * turned every guide whose midpoint sat a hair under consensus into a red ▼ —
 * Nutanix guiding revenue to $3.18B–$3.23B against a $3.22B estimate was
 * printed as a miss even though the street's number is INSIDE the range the
 * company gave. A company that brackets consensus has guided in line; it has
 * not guided below.
 *
 *   estimate inside [low, high]  → in line          · yellow ≈
 *   estimate below low           → guide above the street · green ▲
 *   estimate above high          → guide below the street · red ▼
 *
 * A point guide (low === high) has no width to sit inside, so it keeps a 0.5%
 * tolerance — the same band `compareToGuide` in us-prior-guidance.ts uses when
 * it measures an actual against a point guide.
 *
 * NEGATIVES ARE ORDERED, NOT SIZED. Every comparison here is a signed one on the
 * number line, never on magnitude, because for an EPS-like metric higher is
 * better whatever the sign: Titan Machinery guided adjusted EPS to −$1.75 to
 * −$1.25 against a −$0.57 estimate, and the estimate sits ABOVE the top of the
 * range, so the guide is below the street (▼) — a deeper loss than the street
 * carried. Comparing magnitudes would have called the same guide ▲, because
 * 1.75 > 0.57. The one place `Math.abs` is used is the point-guide tolerance,
 * which is a width and is correctly unsigned.
 *
 * Returns null whenever either side is missing: nothing is coloured on a
 * comparison that was never made.
 */
export function guideVsStreet(
  low: number | null | undefined,
  high: number | null | undefined,
  est: number | null | undefined,
): GuideStance | null {
  const e = num(est);
  const a0 = num(low);
  const b0 = num(high);
  if (e == null) return null;
  // A one-sided guide ("at least $3.2B") is treated as the point it states.
  const lo = a0 != null && b0 != null ? Math.min(a0, b0) : (a0 ?? b0);
  const hi = a0 != null && b0 != null ? Math.max(a0, b0) : (b0 ?? a0);
  if (lo == null || hi == null) return null;
  const tol = lo === hi ? Math.abs(lo) * 0.005 : 0;
  if (e >= lo - tol && e <= hi + tol) {
    return { stance: 'in-line', glyph: '≈', color: IN_LINE_COLOR, word: 'in line with the street' };
  }
  if (e < lo) return { stance: 'above', glyph: '▲', color: 'var(--mc-bullish)', word: 'above the street' };
  return { stance: 'below', glyph: '▼', color: 'var(--mc-bearish)', word: 'below the street' };
}

/**
 * The guided numbers, grouped by period the way an earnings feed prints them:
 *
 *   Raises FY26 guide   Revenue $5.63B–$5.71B (Est. $5.54B) ▲   from $5.40B–$5.48B
 *                       Adj. EPS $9.83–$10.31 (Est. $9.25) ▲    from $8.65–$9.05
 *
 * Everything except "(Est. …)" is read from the company's own press release;
 * the estimate is the street's consensus for that period.
 */
/** A guided figure as the route publishes it: the company's own range, plus the
 *  street's number for that period when one could be matched, plus the reason
 *  when one could not. See `withEstimates` in the graded-us route. */
export type GuideFig = GuidanceFigure & {
  est?: number | null;
  est_absent?: string | null;
};

/** Said in words on hover, so "no street est." is never mistaken for an
 *  oversight. Every one of these is a refusal, and each is correct. */
export const EST_ABSENT_NOTE: Record<string, string> = {
  'metric-not-covered': 'No consensus is published for this metric in the estimate feed this engine uses (it carries revenue and EPS only), so no street verdict can be drawn.',
  'basis-mismatch': 'A published EPS consensus is a non-GAAP number; this guide is stated on a GAAP basis, and the two may not be compared.',
  'period-unmatched': 'No consensus estimate lands on the end date of the period this figure guides.',
  'ambiguous-feed': 'The estimate feed carries two materially different numbers for this period, so neither can be used.',
  'implausible': 'The only candidate estimate is not the same quantity as this guide — a different basis or a different scale — so it is refused rather than shown.',
};

// ═══════════════════════════════════════════════════════════════════════════
// AI SUMMARY, TRANSCRIPT AND REPORTS
//
// The summary is written from the company's own press release and nothing
// else, on demand and cached with the filing, so it costs one call per quarter
// however many times the card is opened. It is fetched only when the reader
// asks: a page of sixty cards must never fire sixty model calls.
//
// The documents beside it are the filing's OWN table from EDGAR — the release,
// the slide deck, the shareholder letter, and a transcript where the filer
// attached one. Most US issuers do not file transcripts with the SEC, and when
// none is there this says so rather than linking somewhere it is not.
// ═══════════════════════════════════════════════════════════════════════════

interface FilingDocs { cik: number; accession: string; index_url: string }

// ── "OPEN EVERY SUMMARY", WITHOUT FIRING SEVENTY MODEL CALLS AT ONCE ───────
//
// One card at a time is the right default — a page of sixty cards must never
// fire sixty calls because it rendered. But reading a whole window means
// clicking sixty buttons, so the page gets one control that opens them all.
//
// It cannot simply let every card fetch: seventy simultaneous requests would
// hit the model API's rate limit and most of them would come back as errors
// that look like broken summaries. So the cards share ONE queue with a small
// concurrency, and the button reports what is left. A filed quarter's summary
// is cached for a year, so the second pass over the same window is free and
// nearly instant — the queue only ever pays for the quarters never read.
const AI_ALL_EVENT = 'mc:us-ai-summary-all';
const AI_CONCURRENCY = 3;
const aiQueue: Array<() => Promise<void>> = [];
let aiRunning = 0;
let aiPendingCount = 0;
const aiProgress = new Set<(left: number) => void>();
function aiEmitProgress() { aiProgress.forEach((f) => f(aiPendingCount)); }
function aiPump() {
  while (aiRunning < AI_CONCURRENCY && aiQueue.length) {
    const job = aiQueue.shift()!;
    aiRunning++;
    void job().catch(() => {}).finally(() => {
      aiRunning--; aiPendingCount = Math.max(0, aiPendingCount - 1);
      aiEmitProgress(); aiPump();
    });
  }
  if (!aiQueue.length && !aiRunning && aiPendingCount !== 0) { aiPendingCount = 0; aiEmitProgress(); }
}
function aiEnqueue(job: () => Promise<void>) {
  aiQueue.push(job); aiPendingCount++; aiEmitProgress(); aiPump();
}
/** How many summaries are still queued or in flight. The page's button reads
 *  this so "Summarise all" can say how far along it is. */
export function useAiSummaryQueue(): number {
  const [left, setLeft] = useState(aiPendingCount);
  useEffect(() => {
    const f = (n: number) => setLeft(n);
    aiProgress.add(f);
    return () => { aiProgress.delete(f); };
  }, []);
  return left;
}
/** Open (or close) every AI summary on the page. Opening queues the ones that
 *  have not been read yet; closing cancels nothing already in flight — the
 *  answer is kept, so re-opening is instant. */
export function setAllAiSummaries(open: boolean) {
  if (typeof window === 'undefined') return;
  if (!open) { aiQueue.length = 0; aiPendingCount = aiRunning; aiEmitProgress(); }
  window.dispatchEvent(new CustomEvent(AI_ALL_EVENT, { detail: { open } }));
}

function AiSummary({ docs, ticker, releaseUrl, filingDate, company, quarter, tier, eps }: {
  docs: FilingDocs | null | undefined; ticker: string; releaseUrl: string | null; filingDate?: string | null;
  company?: string | null; quarter?: string | null; tier?: string | null; eps?: EpsFacts | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const stateRef = useRef<'idle' | 'loading' | 'done' | 'error'>('idle');
  useEffect(() => { stateRef.current = state; }, [state]);
  const [text, setText] = useState<string>('');
  // zzz679 — the structured reading. Null for a cached prose answer, which the
  // renderer still handles, so an old cache entry degrades instead of breaking.
  const [struct, setStruct] = useState<any>(null);
  const [err, setErr] = useState<string>('');
  const [files, setFiles] = useState<Array<{ name: string; url: string; type: string; description: string }>>([]);
  // zzz693 — provenance, so the PDF can be audited back to EDGAR.
  const [prov, setProv] = useState<{ source_url: string | null; model: string | null }>({ source_url: null, model: null });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState<string>('');

  // zzz693 — the commentary score. Computed from the VERIFIED structured
  // object, so it inherits the route's figure check: a field dropped for
  // carrying an unsupported number cannot contribute points. Deterministic,
  // no model call, no network — the same summary always scores the same.
  const commentary: CommentaryScore | null = useMemo(
    () => (struct ? scoreReleaseCommentary(struct) : null),
    [struct],
  );

  const downloadPdf = useCallback(async () => {
    if (!struct) return;
    setPdfBusy(true); setPdfErr('');
    try {
      const { exportUsSummaryPdf } = await import('@/lib/earnings/us-summary-pdf');
      await exportUsSummaryPdf({
        ticker, company, quarter, tier, filingDate,
        sourceUrl: prov.source_url, model: prov.model,
        d: struct, commentary,
      });
    } catch (e: any) {
      setPdfErr(`The PDF could not be written (${String(e?.message || e)}).`);
    } finally {
      setPdfBusy(false);
    }
  }, [struct, ticker, company, quarter, tier, filingDate, prov, commentary]);

  const load = useCallback(async () => {
    // ── ASK BEFORE REFUSING  (zzz612) ─────────────────────────────────────
    //
    // This used to give up here whenever the row had no filing index — and a
    // row graded from a 10-Q has none, because a 10-Q carries no press-release
    // exhibit. The card therefore said the company had no filing to read when
    // what it meant was that THIS filing had none; Matador files its earnings
    // release as an 8-K Item 2.02 in the same week, and nobody had looked.
    // The server can find it from the ticker and the filing date, so the
    // client's job is to ask, not to decide.
    if (!ticker && !docs?.accession) {
      setState('error'); setErr('This row carries neither a ticker nor a filing, so there is nothing to look up.'); return;
    }
    setState('loading');
    try {
      const q = new URLSearchParams({ ticker });
      if (docs?.cik) q.set('cik', String(docs.cik));
      if (docs?.accession) q.set('accession', docs.accession);
      if (docs?.index_url) q.set('filing_url', docs.index_url);
      if (filingDate) q.set('filing_date', String(filingDate).slice(0, 10));
      const res = await fetch(`/api/v1/us/ai-summary?${q}`, { cache: 'no-store' });
      const j = await res.json();
      if (j?.ok && (j.structured || j.summary)) {
        setText(j.summary || ''); setStruct(j.structured || null);
        setFiles(j.documents || []);
        setProv({ source_url: j.source_url || null, model: j.model || null });
        setState('done');
      } else {
        setErr(j?.error || 'No summary is available for this filing.'); setState('error');
      }
    } catch (e: any) {
      setErr(`The summary could not be fetched (${String(e?.message || e)}).`); setState('error');
    }
  }, [docs, ticker, filingDate]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && state === 'idle') void load();
  };

  // The page's "Summarise all" control. A card that has already been read just
  // opens; one that has not joins the shared queue, so the window fills in a
  // few at a time instead of all at once.
  useEffect(() => {
    const onAll = (ev: Event) => {
      const want = !!(ev as CustomEvent).detail?.open;
      setOpen(want);
      // Only a card that has never been read joins the queue. Enqueuing from a
      // ref rather than from inside a state updater keeps the side effect out
      // of render, where React may run it twice.
      if (want && stateRef.current === 'idle') {
        stateRef.current = 'loading';
        setState('loading');
        aiEnqueue(load);
      }
    };
    window.addEventListener(AI_ALL_EVENT, onAll as EventListener);
    return () => window.removeEventListener(AI_ALL_EVENT, onAll as EventListener);
  }, [load]);

  const idxUrl = docs?.index_url || null;
  const transcript = files.find((f) => /transcript|prepared remarks/i.test(`${f.description} ${f.name}`));

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <button onClick={toggle} aria-expanded={open}
          title="A summary of this quarter written from the company's own press release — positives, negatives and what it leaves open. Nothing outside the release is used."
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer',
            fontSize: 11, fontWeight: 700, padding: '4px 11px', borderRadius: 999,
            border: '1px solid color-mix(in srgb, var(--mc-cyan) 45%, transparent)',
            backgroundColor: open ? 'color-mix(in srgb, var(--mc-cyan) 16%, transparent)' : 'var(--mc-bg-1)',
            color: 'var(--mc-cyan)',
          }}>
          <Sparkles className="w-3 h-3" />
          {state === 'loading' ? 'Reading the release…' : 'AI Summary'}
        </button>
        {releaseUrl && (
          <a href={releaseUrl} target="_blank" rel="noreferrer" style={docChip()}>
            <FileText className="w-3 h-3" /> Press release
          </a>
        )}
        {idxUrl && (
          <a href={idxUrl} target="_blank" rel="noreferrer" style={docChip()}>
            <FileText className="w-3 h-3" /> All reports
          </a>
        )}
        {transcript && (
          <a href={transcript.url} target="_blank" rel="noreferrer" style={docChip()}>
            <FileText className="w-3 h-3" /> Transcript
          </a>
        )}
        {/* zzz693 — the summary as a page you can keep. Only offered once
            there is a verified structured reading to write: a PDF of a prose
            fallback would be a page without the sections that make it worth
            keeping, and a disabled button explains itself better than a
            download that produces something thin. */}
        {state === 'done' && struct && (
          <button onClick={downloadPdf} disabled={pdfBusy}
            title="Download this summary as a one-page A4 PDF on white, with the guidance, the commentary score, and the source accession in the footer."
            style={{ ...docChip(), cursor: pdfBusy ? 'progress' : 'pointer', opacity: pdfBusy ? 0.6 : 1 }}>
            <Download className="w-3 h-3" /> {pdfBusy ? 'Writing PDF…' : 'Download PDF'}
          </button>
        )}
      </div>
      {pdfErr && (
        <div style={{ marginTop: 5, fontSize: 10.5, color: 'var(--mc-caution, #F59E0B)' }}>{pdfErr}</div>
      )}

      {open && (
        <div style={{
          marginTop: 7, padding: '10px 12px', borderRadius: 8,
          backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-bg-4)',
          borderLeft: '3px solid var(--mc-cyan)',
        }}>
          {state === 'loading' && (
            <div style={{ fontSize: 11, color: 'var(--mc-text-3)' }}>
              Reading {ticker}&rsquo;s press release…
            </div>
          )}
          {state === 'error' && (
            <div style={{ fontSize: 11, color: 'var(--mc-caution, #F59E0B)' }}>{err}</div>
          )}
          {state === 'done' && commentary && (
            <CommentaryScoreBlock c={commentary} hasTranscript={!!transcript} />
          )}
          {state === 'done' && (struct ? <SummaryView d={struct} eps={eps} /> : <SummaryText text={text} />)}
          {state === 'done' && files.length > 0 && (
            <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--mc-bg-4)' }}>
              <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.3, color: 'var(--mc-text-3)', marginBottom: 5 }}>
                FILED WITH THIS RESULT
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {files.map((f) => (
                  <a key={f.url} href={f.url} target="_blank" rel="noreferrer" style={docChip()}
                    title={`${f.type} · ${f.name}`}>
                    <FileText className="w-3 h-3" />
                    {f.description && f.description.length > 2 ? f.description : f.type}
                  </a>
                ))}
              </div>
              {!files.some((f) => /transcript|prepared remarks/i.test(`${f.description} ${f.name}`)) && (
                <div style={{ marginTop: 6, fontSize: 10, color: 'var(--mc-text-4)' }}>
                  No call transcript was filed with the SEC for this quarter — most US issuers never file one, and
                  nothing here links to a transcript it cannot show you.
                </div>
              )}
            </div>
          )}
          {state === 'done' && (
            <div style={{ marginTop: 8, fontSize: 9.5, color: 'var(--mc-text-4)', lineHeight: 1.5 }}>
              Written from the company&rsquo;s own press release only — no news, no estimates, no market reaction. Every
              figure is checked against the release before it is shown, and any line carrying a figure the release does
              not print is dropped. Empty sections mean the release is silent on them, not that something failed.
              Educational, not investment advice.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function docChip(): React.CSSProperties {
  return {
    display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none',
    fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 999,
    border: '1px solid var(--mc-bg-4)', backgroundColor: 'var(--mc-bg-1)',
    color: 'var(--mc-text-2)',
  };
}

/** The model answers in the fixed Positives / Negatives / Overall shape; this
 *  renders that shape and nothing else, so a malformed answer degrades to plain
 *  lines rather than to broken markup. */
// ═══════════════════════════════════════════════════════════════════════════
// THE STRUCTURED READING, RENDERED.                                  (zzz679)
//
// The old card printed whatever prose came back: two grey headings, grey
// bullets, a grey paragraph. Everything looked equally important because
// nothing was marked as more important than anything else, and the sections
// that decide a quarter — guidance, mix, capital, people — were not asked for
// and so were never there to render.
//
// This renders the typed object instead, and the design does one job: put the
// forward-looking evidence where the eye lands first. Reading order is
// deliberately NOT the order of the filing.
//
//   1. the verdict line — one sentence
//   2. GUIDANCE — colour-carrying, because raised and lowered are the two most
//      price-relevant words in any release and they should be legible at a
//      glance across a page of cards
//   3. positives and negatives, side by side, each on its own coloured edge
//   4. segments, with direction arrows — where a blended "+20%" comes apart
//   5. mix, management, new business — the things that produce NEXT quarter
//   6. capital allocation — what management is doing rather than saying
//   7. what decides the next few quarters
//   8. what the release did NOT disclose, last and muted: real, but it is an
//      absence, and an absence should never shout louder than a fact
//
// Every block renders only when it has content. A release that breaks out no
// segments shows no segment section rather than an empty heading — the card
// should never make the reader wonder whether something failed to load.
// ═══════════════════════════════════════════════════════════════════════════

const GUIDE_STYLE: Record<string, { bg: string; fg: string; label: string }> = {
  raised:      { bg: 'var(--mc-bullish)', fg: 'var(--mc-bullish)', label: 'GUIDANCE RAISED' },
  initiated:   { bg: 'var(--mc-cyan)',    fg: 'var(--mc-cyan)',    label: 'GUIDANCE INITIATED' },
  maintained:  { bg: '#F59E0B',           fg: '#F59E0B',           label: 'GUIDANCE MAINTAINED' },
  lowered:     { bg: 'var(--mc-bearish)', fg: 'var(--mc-bearish)', label: 'GUIDANCE LOWERED' },
  withdrawn:   { bg: 'var(--mc-bearish)', fg: 'var(--mc-bearish)', label: 'GUIDANCE WITHDRAWN' },
};

function SectionLabel({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <div style={{
      fontSize: 9, fontWeight: 800, letterSpacing: 0.4, marginBottom: 5,
      color: color || 'var(--mc-text-3)',
    }}>{children}</div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// THE COMMENTARY SCORE, RENDERED.                                    (zzz693)
//
// The India tab has had a Concall Score for a year. The US tab was asked for
// one, and the honest answer had to come first: MOST US ISSUERS FILE NO
// TRANSCRIPT WITH THE SEC, so for the great majority of these names there is
// no call to score. This card already says that in its own words at the foot
// of the documents list.
//
// So the number is not labelled as a call score, and it is not presented as
// one. It is the management commentary in the release — which does exist for
// every 8-K Item 2.02 — scored on four axes, and the sub-label names the
// source in the same breath as the figure. Where a transcript IS filed (a
// small minority do), the sub-label says so instead, because then the reading
// really does include the call.
//
// The bars are the point. A bare 61/100 is a number the reader has to trust;
// four bars with the reason next to each is a number the reader can check and
// disagree with. Every component carries its own plain-English `because`,
// so "Guidance 18/30" reads as "guidance maintained - a commitment, but not a
// new one" rather than as an unexplained deduction.
//
// AND IT IS NOT A VERDICT ON THE QUARTER. A superb print described in two
// sentences scores badly here; a mediocre print explained in full with
// guidance attached scores well. The header says so, because a reader who
// mistakes this for a result grade will read every high-tier, low-score name
// exactly backwards. That combination is in fact the useful signal: a good
// result the company declined to stand behind with any forward statement.
// ═══════════════════════════════════════════════════════════════════════════


// ═══════════════════════════════════════════════════════════════════════════
// v6 RENDERERS — the catalyst and margin blocks.                    (zzz699)
//
// Each renders only when the release actually gave something. A US earnings
// release usually discloses no utilisation and no capex schedule, so those
// blocks are absent far more often than present — which is correct, and is
// why none of them print a heading over an empty body.
// ═══════════════════════════════════════════════════════════════════════════


// ── "NOT STATED" IS AN ABSENCE, NOT A VALUE.                        (zzz702)
//
// The schema asks the model to write "not stated" when a field is absent,
// which is right for the model and wrong for the card: the renderer checked
// for a non-empty string and duly printed it. Forgent's card carried
// "not stated · not stated · completes Substantially complete as of June 30,
// 2026" and an order-book row reading "Executes over not stated |
// Concentration not stated" — the engine reporting its own silence as though
// it were a finding, which is exactly what every empty section in this card
// is designed to avoid.
const PLACEHOLDER_RE = /^(not\s+(stated|disclosed|quantified|available|applicable|given|provided)|n\/?a|none|unknown|—|-)$/i;
/** A string that carries real content — not an empty field and not the
 *  model's way of saying the document was silent. */
function said(v: unknown): boolean {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length > 0 && !PLACEHOLDER_RE.test(s);
}

const NATURE_STYLE: Record<string, { c: string; word: string }> = {
  structural: { c: 'var(--mc-bullish)', word: 'structural — repeats' },
  cyclical:   { c: '#F59E0B',           word: 'cyclical — will not repeat' },
  one_off:    { c: 'var(--mc-bearish)', word: 'one-off' },
};
const VERDICT_STYLE: Record<string, { c: string; t: string }> = {
  predominantly_structural: { c: 'var(--mc-bullish)', t: 'MOSTLY STRUCTURAL' },
  predominantly_cyclical:   { c: '#F59E0B',           t: 'MOSTLY CYCLICAL' },
  mixed:                    { c: 'var(--mc-cyan)',    t: 'MIXED' },
  not_explained:            { c: 'var(--mc-text-4)',  t: 'NOT EXPLAINED' },
};
const PNL_LABEL: Record<string, string> = {
  gross_profit: 'gross profit', ebitda: 'EBITDA', operating_income: 'operating income',
  other_income: 'other income', finance_cost: 'finance cost', tax: 'tax',
  exceptional: 'an exceptional item', no_divergence: 'no line — growth tracks revenue',
  not_determinable: 'not determinable',
};

function MarginBridge({ d }: { d: any }) {
  const mb = d?.margin_bridge;
  const drivers: any[] = Array.isArray(mb?.drivers) ? mb.drivers : [];
  const hasChange = typeof mb?.opm_change_pp === 'string' && mb.opm_change_pp.trim().length > 0;
  if (!mb || (!drivers.length && !hasChange)) return null;
  const v = VERDICT_STYLE[mb.verdict] || VERDICT_STYLE.not_explained;
  const pnl = PNL_LABEL[mb.where_in_pnl] || '';
  return (
    <div style={{ marginTop: 10 }}>
      <SectionLabel>WHY THE MARGIN MOVED</SectionLabel>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 5 }}>
        {hasChange && (
          <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--mc-text-0)' }}>{mb.opm_change_pp}</span>
        )}
        <span style={{
          fontSize: 10, fontWeight: 800, letterSpacing: 0.3, color: v.c,
          border: `1px solid color-mix(in srgb, ${v.c} 45%, transparent)`,
          backgroundColor: `color-mix(in srgb, ${v.c} 12%, transparent)`,
          padding: '2px 7px', borderRadius: 999,
        }}>{v.t}</span>
      </div>
      {drivers.map((dr, i) => {
        const ns = NATURE_STYLE[dr?.nature] || NATURE_STYLE.one_off;
        return (
          <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 4, fontSize: 11.5, lineHeight: 1.5 }}>
            <span style={{ color: ns.c, fontWeight: 700, flexShrink: 0 }}>›</span>
            <span style={{ color: 'var(--mc-text-2)' }}>
              {dr?.detail}
              <span style={{ color: ns.c, fontSize: 10, fontWeight: 700 }}> · {ns.word}</span>
            </span>
          </div>
        );
      })}
      {pnl && mb.where_in_pnl !== 'not_determinable' && (
        <div style={{ marginTop: 3, fontSize: 10, color: 'var(--mc-text-4)' }}>
          Growth first diverges from revenue at <b style={{ color: 'var(--mc-text-3)' }}>{pnl}</b>.
        </div>
      )}
    </div>
  );
}

const CAT_ICON: Record<string, string> = {
  capacity: '🏭', order_or_contract: '📜', new_customer: '🤝', product: '🧪',
  pricing_or_margin: '💹', industry_structural: '🌐', market_share: '📈',
  international: '✈️', balance_sheet: '🏦', turnaround: '🔄', management: '👤',
  m_and_a: '🧩', technology: '⚙️', other: '•',
};
const STATUS_TONE: Record<string, string> = {
  commercial_production: 'var(--mc-bullish)', at_full_run_rate: 'var(--mc-bullish)',
  ramping: 'var(--mc-bullish)', commissioned: 'var(--mc-cyan)',
  under_construction: 'var(--mc-cyan)', announced: 'var(--mc-text-3)',
  delayed: 'var(--mc-bearish)', not_stated: 'var(--mc-text-4)',
};

function Catalysts({ d }: { d: any }) {
  const cats: any[] = Array.isArray(d?.catalysts) ? d.catalysts : [];
  const capex: any[] = Array.isArray(d?.capex_projects) ? d.capex_projects : [];
  const ob = d?.order_book || {};
  const ut = d?.utilisation || {};
  const oneOffs: any[] = Array.isArray(d?.one_offs) ? d.one_offs : [];
  const olev = said(d?.operating_leverage_evidence) ? String(d.operating_leverage_evidence).trim() : '';
  const obRows = (['closing_value', 'growth', 'order_inflow', 'book_to_bill', 'execution_period', 'concentration'] as const)
    .map((k) => ({ k, v: ob[k] })).filter((r) => said(r.v));
  const utRows = (['current', 'prior', 'expected', 'expected_by', 'basis'] as const)
    .map((k) => ({ k, v: ut[k] })).filter((r) => said(r.v));
  if (!cats.length && !capex.length && !obRows.length && !utRows.length && !oneOffs.length && !olev) return null;
  const LBL: Record<string, string> = {
    closing_value: 'Order book', growth: 'Growth', order_inflow: 'Inflow',
    book_to_bill: 'Book-to-bill', execution_period: 'Executes over', concentration: 'Concentration',
    current: 'Now', prior: 'Was', expected: 'Expected', expected_by: 'By', basis: 'Basis',
  };
  return (
    <>
      {cats.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <SectionLabel color="var(--mc-cyan)">CATALYSTS</SectionLabel>
          {cats.map((c, i) => (
            <div key={i} style={{ marginBottom: 6, fontSize: 11.5, lineHeight: 1.5 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span style={{ flexShrink: 0 }}>{CAT_ICON[c?.category] || '•'}</span>
                <b style={{ color: 'var(--mc-text-0)' }}>{c?.title}</b>
                {c?.status && c.status !== 'not_stated' && (
                  <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: 0.3, color: STATUS_TONE[c.status] || 'var(--mc-text-4)' }}>
                    {String(c.status).replace(/_/g, ' ').toUpperCase()}
                  </span>
                )}
              </div>
              <div style={{ color: 'var(--mc-text-3)', fontSize: 10.5, marginLeft: 18 }}>
                {[said(c?.size_vs_company) ? c.size_vs_company : '',
                  said(c?.expected_impact_period) ? `impact from ${c.expected_impact_period}` : '']
                  .filter(Boolean).join(' · ')}
              </div>
            </div>
          ))}
        </div>
      )}
      {capex.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <SectionLabel>CAPACITY &amp; CAPEX</SectionLabel>
          {capex.map((c, i) => (
            <div key={i} style={{ marginBottom: 5, fontSize: 11.5, lineHeight: 1.5 }}>
              <b style={{ color: 'var(--mc-text-0)' }}>{c?.name}</b>
              {c?.status && c.status !== 'not_stated' && (
                <span style={{ fontSize: 9.5, fontWeight: 800, marginLeft: 6, color: STATUS_TONE[c.status] || 'var(--mc-text-4)' }}>
                  {String(c.status).replace(/_/g, ' ').toUpperCase()}
                </span>
              )}
              <div style={{ color: 'var(--mc-text-3)', fontSize: 10.5 }}>
                {[said(c?.amount) ? c.amount : '',
                  said(c?.capacity_added) ? c.capacity_added : '',
                  // A completion field is sometimes a date ("Q4 FY2027") and
                  // sometimes a sentence ("Substantially complete as of June
                  // 30, 2026"). "completes" reads correctly before the first
                  // and absurdly before the second, so it is only prefixed
                  // when the value is short enough to be a period.
                  said(c?.completion_period)
                    ? (String(c.completion_period).length <= 18 ? `completes ${c.completion_period}` : c.completion_period) : '',
                  said(c?.revenue_from) ? `earns from ${c.revenue_from}` : '']
                  .filter(Boolean).join(' · ')}
              </div>
            </div>
          ))}
        </div>
      )}
      {utRows.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <SectionLabel>UTILISATION</SectionLabel>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11.5 }}>
            {utRows.map((r) => (
              <span key={r.k} style={{ color: 'var(--mc-text-2)' }}>
                <span style={{ color: 'var(--mc-text-4)', fontSize: 10 }}>{LBL[r.k]} </span>
                <b style={{ color: 'var(--mc-text-0)' }}>{r.v}</b>
              </span>
            ))}
          </div>
        </div>
      )}
      {obRows.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <SectionLabel>ORDER BOOK</SectionLabel>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11.5 }}>
            {obRows.map((r) => (
              <span key={r.k} style={{ color: 'var(--mc-text-2)' }}>
                <span style={{ color: 'var(--mc-text-4)', fontSize: 10 }}>{LBL[r.k]} </span>
                <b style={{ color: 'var(--mc-text-0)' }}>{r.v}</b>
              </span>
            ))}
          </div>
        </div>
      )}
      {olev && (
        <div style={{ marginTop: 10 }}>
          <SectionLabel color="var(--mc-bullish)">OPERATING LEVERAGE</SectionLabel>
          <div style={{ fontSize: 11.5, lineHeight: 1.55, color: 'var(--mc-text-2)' }}>{olev}</div>
        </div>
      )}
      {oneOffs.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <SectionLabel color="var(--mc-bearish)">ONE-OFFS — what will not repeat</SectionLabel>
          {oneOffs.map((o, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 4, fontSize: 11.5, lineHeight: 1.5 }}>
              <span style={{ color: o?.direction === 'gain' ? '#F59E0B' : 'var(--mc-bearish)', fontWeight: 700 }}>
                {o?.direction === 'gain' ? '+' : '−'}
              </span>
              <span style={{ color: 'var(--mc-text-2)' }}>
                {o?.item}{said(o?.amount) ? ` — ${o.amount}` : ''}
                {o?.recurring === 'will_not_recur' && (
                  <span style={{ color: 'var(--mc-text-4)', fontSize: 10 }}> · will not recur</span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function CommentaryScoreBlock({ c, hasTranscript }: { c: CommentaryScore; hasTranscript: boolean }) {
  const [open, setOpen] = useState(false);
  // Colour the headline by band. Deliberately the same bands as the grade
  // ladder, so the colour and the letter can never disagree.
  const col = c.score >= 75 ? 'var(--mc-bullish)'
    : c.score >= 53 ? 'var(--mc-cyan)'
    : c.score >= 38 ? '#F59E0B'
    : 'var(--mc-bearish)';

  return (
    <div style={{
      marginBottom: 10, paddingBottom: 9, borderBottom: '1px solid var(--mc-bg-4)',
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <SectionLabel>COMMENTARY SCORE</SectionLabel>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, flexWrap: 'wrap' }}>
        <span style={{
          fontSize: 11, fontWeight: 800, color: col, padding: '2px 7px', borderRadius: 999,
          border: `1px solid color-mix(in srgb, ${col} 45%, transparent)`,
          backgroundColor: `color-mix(in srgb, ${col} 12%, transparent)`,
        }}>{c.grade}</span>
        {/* Tone sits BESIDE the score, never inside it. The count is useful,
            but positives-minus-negatives is result quality, and the tier
            already grades that — folding it in was the defect this axis had
            on its first pass. */}
        <span style={{ fontSize: 10, color: 'var(--mc-text-4)' }}>{c.toneNote}</span>
        <button onClick={() => setOpen((o) => !o)}
          style={{
            marginLeft: 'auto', cursor: 'pointer', fontSize: 10, fontWeight: 700,
            padding: '3px 9px', borderRadius: 999, border: '1px solid var(--mc-bg-4)',
            backgroundColor: 'var(--mc-bg-1)', color: 'var(--mc-text-2)',
          }}>
          {open ? 'Hide working' : 'Show working'}
        </button>
      </div>

      <div style={{ marginTop: 5, fontSize: 10, color: 'var(--mc-text-4)', lineHeight: 1.5 }}>
        How much management <b style={{ color: 'var(--mc-text-3)' }}>disclosed</b> — not how good the quarter was.
        {' '}
        {hasTranscript
          ? 'Read from the release and the transcript filed with it.'
          : 'Read from the management commentary in this earnings release; no call transcript was filed with the SEC.'}
        {' '}
        A high tier with a low score here is a good print the company did not stand behind with any forward statement.
      </div>

      {open && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
          {c.components.map((comp) => {
            const neg = comp.points < 0;
            // `gaps` carries a negative max (its floor), so the bar is drawn
            // from the magnitude either way.
            const pct = Math.min(100, Math.abs(comp.max) > 0
              ? (Math.abs(comp.points) / Math.abs(comp.max)) * 100 : 0);
            const bar = neg ? 'var(--mc-bearish)'
              : pct >= 70 ? 'var(--mc-bullish)'
              : pct >= 40 ? 'var(--mc-cyan)'
              : '#F59E0B';
            return (
              <div key={comp.key} style={{ display: 'grid', gridTemplateColumns: '74px 54px 1fr', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--mc-text-1)' }}>{comp.label}</span>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: neg ? 'var(--mc-bearish)' : 'var(--mc-text-2)', fontVariantNumeric: 'tabular-nums' }}>
                  {comp.points} / {comp.max}
                </span>
                <div>
                  <div style={{ height: 4, borderRadius: 999, backgroundColor: 'var(--mc-bg-3)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${pct}%`, backgroundColor: bar, borderRadius: 999 }} />
                  </div>
                  <div style={{ marginTop: 2, fontSize: 9.5, color: 'var(--mc-text-4)', lineHeight: 1.45 }}>
                    {comp.because}
                  </div>
                </div>
              </div>
            );
          })}
          <div style={{ marginTop: 3, fontSize: 9.5, color: 'var(--mc-text-4)', lineHeight: 1.5 }}>
            Computed from the verified summary above, so a line dropped for carrying a figure the release does not
            print cannot earn points here. The same release always scores the same — nothing is asked of a model.
            The grade ladder is the one the India Concall Score uses, so a B&minus; means the same standard on both tabs.
          </div>
        </div>
      )}
    </div>
  );
}

/** zzz700 — exported so the India card renders the IDENTICAL blocks. The
 *  reading is market-agnostic: it is the shared tool schema's output, and a
 *  second renderer would drift from this one exactly as a second prompt would. */
// zzz1205 — THE EPS PART OF THE SUMMARY. The model is told not to repeat the headline numbers, so the summary said nothing about
// EPS (NVT: GAAP $1.23 vs $0.74, adjusted $1.52 above the street, full-year EPS outlook raised). These lines come from the
// graded row — figures already checked against the filing — never from the model.
export interface EpsFacts { gaap: number | null; gaapPrev: number | null; gaapYoy: number | null; adj: number | null; adjLabel: string | null; est: number | null; surprisePct: number | null; basis: string | null; guide: Array<{ label: string; low: number | null; high: number | null; prevLow: number | null; prevHigh: number | null; dir: string }> }
export function epsFactsOf(r: any): EpsFacts | null {
  const n = (v: any): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const guide = (Array.isArray(r?.guide_change) ? r.guide_change : []).filter((g: any) => g?.metric === 'eps' && g?.unit === 'usd_share')
    .map((g: any) => ({ label: `${g.basis === 'adjusted' ? 'adj. ' : ''}EPS ${g.period_label || ''}`.trim(), low: n(g.new_low), high: n(g.new_high), prevLow: n(g.prev_low), prevHigh: n(g.prev_high), dir: String(g.direction || '') }));
  const f: EpsFacts = { gaap: n(r?.eps_curr), gaapPrev: n(r?.eps_prev), gaapYoy: n(r?.eps_gaap_yoy_pct ?? r?.eps_yoy_pct), adj: n(r?.eps_adj), adjLabel: r?.eps_adj_label || null,
    est: n(r?.eps_estimate), surprisePct: n(r?.eps_surprise_pct), basis: r?.eps_basis ? String(r.eps_basis) : null, guide };
  return f.gaap == null && f.adj == null ? null : f;
}
function EpsBlock({ e }: { e: EpsFacts }) {
  const m = (v: number | null) => (v == null ? '—' : `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`);
  const rng = (a: number | null, b: number | null) => (a == null && b == null ? '—' : a != null && b != null && Math.abs(a - b) > 0.004 ? `${m(a)}–${m(b)}` : m(a ?? b));
  const lines: React.ReactNode[] = [];
  if (e.gaap != null) lines.push(<>Reported (GAAP) EPS <b>{m(e.gaap)}</b>{e.gaapPrev != null ? <> vs {m(e.gaapPrev)} a year ago</> : null}{e.gaapYoy != null ? <> ({e.gaapYoy >= 0 ? '+' : ''}{Math.round(e.gaapYoy)}%)</> : null}.</>);
  if (e.adj != null) lines.push(<>{e.adjLabel || 'Adjusted EPS'} <b>{m(e.adj)}</b>{e.est != null && e.surprisePct != null ? <> — {Math.abs(e.surprisePct) < 0.5 ? 'in line with' : e.surprisePct > 0 ? `${e.surprisePct.toFixed(1)}% above` : `${Math.abs(e.surprisePct).toFixed(1)}% below`} the street&apos;s {m(e.est)}{e.basis ? ` (${e.basis})` : ''}</> : null}. Adjusted figures leave out one-off items, so they differ from GAAP.</>);
  for (const g of e.guide) lines.push(<>{g.label} outlook {g.dir === 'raised' ? 'raised' : g.dir === 'lowered' || g.dir === 'cut' ? 'lowered' : g.dir || 'updated'} to <b>{rng(g.low, g.high)}</b>{g.prevLow != null || g.prevHigh != null ? <> (was {rng(g.prevLow, g.prevHigh)})</> : null}.</>);
  if (!lines.length) return null;
  return (
    <div data-summary-eps style={{ marginBottom: 11, paddingLeft: 9, borderLeft: '2px solid var(--mc-cyan)' }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.4px', color: 'var(--mc-cyan)', marginBottom: 3 }}>EPS</div>
      {lines.map((l, i) => <div key={i} style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--mc-text-2)' }}>{l}</div>)}
      <div style={{ fontSize: 10.5, color: 'var(--mc-text-4)' }}>From the graded figures (checked against the filing), not from the AI.</div>
    </div>
  );
}

export function SummaryView({ d, eps }: { d: any; eps?: EpsFacts | null }) {
  const pos: any[] = Array.isArray(d?.positives) ? d.positives : [];
  const neg: any[] = Array.isArray(d?.negatives) ? d.negatives : [];
  const segs: any[] = Array.isArray(d?.segments) ? d.segments : [];
  const nb: string[] = Array.isArray(d?.new_business) ? d.new_business : [];
  const watch: string[] = Array.isArray(d?.watch_next) ? d.watch_next : [];
  const nd: string[] = Array.isArray(d?.not_disclosed) ? d.not_disclosed : [];
  const cap = d?.capital || {};
  const capRows = (['capex', 'buyback', 'dividend', 'debt'] as const)
    .map((k) => ({ k, v: cap[k] })).filter((r) => r.v);
  const g = d?.guidance;
  const gs = g?.action && g.action !== 'none' ? GUIDE_STYLE[g.action] : null;

  const Item = ({ it, tone }: { it: any; tone: string }) => (
    <div style={{ display: 'flex', gap: 6, marginBottom: 5, fontSize: 11.5, lineHeight: 1.5 }}>
      <span style={{ color: tone, fontWeight: 700, flexShrink: 0 }}>›</span>
      <span style={{ color: 'var(--mc-text-2)' }}>
        {it?.label ? <b style={{ color: 'var(--mc-text-0)' }}>{it.label}: </b> : null}
        {it?.detail || (typeof it === 'string' ? it : '')}
      </span>
    </div>
  );

  return (
    <div>
      {/* 1 — the one-line verdict */}
      {d?.verdict_line && (
        <div style={{
          fontSize: 12.5, lineHeight: 1.55, color: 'var(--mc-text-0)', fontWeight: 600,
          marginBottom: 10, paddingBottom: 9, borderBottom: '1px solid var(--mc-bg-4)',
        }}>{d.verdict_line}</div>
      )}

      {eps && <EpsBlock e={eps} />}
      {/* 2 — guidance, the loudest thing on the card when it exists */}
      {gs && (
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 11,
          padding: '7px 10px', borderRadius: 7,
          backgroundColor: `color-mix(in srgb, ${gs.bg} 12%, transparent)`,
          border: `1px solid color-mix(in srgb, ${gs.bg} 40%, transparent)`,
        }}>
          <span style={{
            fontSize: 9, fontWeight: 800, letterSpacing: 0.4, color: gs.fg,
            whiteSpace: 'nowrap', paddingTop: 1,
          }}>{gs.label}</span>
          <span style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--mc-text-1)' }}>
            {g.period ? <b style={{ color: 'var(--mc-text-0)' }}>{g.period} </b> : null}
            {g.detail || '— the release states the action without a figure.'}
          </span>
        </div>
      )}

      {/* ── v6: WHY THE MARGIN MOVED, AND WHAT IS COMING.        (zzz699)
          Placed ABOVE the bullets deliberately. "Operating margin +8.8pp" is
          the headline a reader acts on, and whether it repeats is decided
          entirely by what caused it. Structural causes print green, cyclical
          amber, one-off red — so the answer is legible before the detail. */}
      <MarginBridge d={d} />
      <Catalysts d={d} />

      {/* 3 — positives and negatives, side by side */}
      {(pos.length > 0 || neg.length > 0) && (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 11 }}>
          {pos.length > 0 && (
            <div style={{ flex: '1 1 240px', minWidth: 0, paddingLeft: 9, borderLeft: '2px solid var(--mc-bullish)' }}>
              <SectionLabel color="var(--mc-bullish)">WHAT WENT RIGHT</SectionLabel>
              {pos.map((p, i) => <Item key={i} it={p} tone="var(--mc-bullish)" />)}
            </div>
          )}
          {neg.length > 0 && (
            <div style={{ flex: '1 1 240px', minWidth: 0, paddingLeft: 9, borderLeft: '2px solid var(--mc-bearish)' }}>
              <SectionLabel color="var(--mc-bearish)">WHAT DID NOT</SectionLabel>
              {neg.map((n, i) => <Item key={i} it={n} tone="var(--mc-bearish)" />)}
            </div>
          )}
        </div>
      )}

      {/* 4 — segments, where a blended number comes apart */}
      {segs.length > 0 && (
        <div style={{ marginBottom: 11 }}>
          <SectionLabel>SEGMENTS</SectionLabel>
          {segs.map((s, i) => {
            const up = s?.direction === 'up', down = s?.direction === 'down';
            const c = up ? 'var(--mc-bullish)' : down ? 'var(--mc-bearish)' : 'var(--mc-text-3)';
            return (
              <div key={i} style={{ display: 'flex', gap: 7, marginBottom: 4, fontSize: 11.5, lineHeight: 1.5 }}>
                <span style={{ color: c, fontWeight: 800, flexShrink: 0, width: 10 }}>
                  {up ? '▲' : down ? '▼' : '—'}
                </span>
                <span style={{ color: 'var(--mc-text-2)' }}>
                  <b style={{ color: 'var(--mc-text-0)' }}>{s?.name}: </b>{s?.detail}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* 5 — mix, people, new business: what produces the NEXT quarter */}
      {d?.mix_shift && (
        <div style={{ marginBottom: 10 }}>
          <SectionLabel>MIX SHIFT</SectionLabel>
          <div style={{ fontSize: 11.5, lineHeight: 1.55, color: 'var(--mc-text-2)' }}>{d.mix_shift}</div>
        </div>
      )}
      {d?.management && (
        <div style={{
          marginBottom: 10, padding: '7px 10px', borderRadius: 7,
          backgroundColor: 'color-mix(in srgb, #F59E0B 10%, transparent)',
          border: '1px solid color-mix(in srgb, #F59E0B 35%, transparent)',
        }}>
          <SectionLabel color="#F59E0B">MANAGEMENT CHANGE</SectionLabel>
          <div style={{ fontSize: 11.5, lineHeight: 1.55, color: 'var(--mc-text-1)' }}>{d.management}</div>
        </div>
      )}
      {nb.length > 0 && (
        <div style={{ marginBottom: 11 }}>
          <SectionLabel color="var(--mc-cyan)">NEW BUSINESS</SectionLabel>
          {nb.map((b, i) => <Item key={i} it={b} tone="var(--mc-cyan)" />)}
        </div>
      )}

      {/* 6 — capital allocation: what management is doing, not saying */}
      {capRows.length > 0 && (
        <div style={{ marginBottom: 11 }}>
          <SectionLabel>CAPITAL ALLOCATION</SectionLabel>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {capRows.map(({ k, v }) => (
              <div key={k} style={{
                flex: '1 1 150px', minWidth: 0, padding: '6px 9px', borderRadius: 6,
                backgroundColor: 'var(--mc-bg-2)', border: '1px solid var(--mc-bg-4)',
              }}>
                <div style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: 0.4, color: 'var(--mc-text-4)', marginBottom: 2 }}>
                  {k.toUpperCase()}
                </div>
                <div style={{ fontSize: 11, lineHeight: 1.45, color: 'var(--mc-text-2)' }}>{v}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7 — what decides the next few quarters */}
      {watch.length > 0 && (
        <div style={{ marginBottom: nd.length ? 10 : 0 }}>
          <SectionLabel>WHAT DECIDES THE NEXT FEW QUARTERS</SectionLabel>
          {watch.map((w, i) => (
            <div key={i} style={{ display: 'flex', gap: 7, marginBottom: 4, fontSize: 11.5, lineHeight: 1.5 }}>
              <span style={{ color: 'var(--mc-text-4)', fontWeight: 700, flexShrink: 0 }}>{i + 1}</span>
              <span style={{ color: 'var(--mc-text-2)' }}>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* 8 — the absences, last and quiet */}
      {nd.length > 0 && (
        <div style={{ paddingTop: 8, borderTop: '1px dashed var(--mc-bg-4)' }}>
          <SectionLabel>NOT DISCLOSED IN THIS RELEASE</SectionLabel>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {nd.map((x, i) => (
              <span key={i} style={{
                fontSize: 10, padding: '2px 8px', borderRadius: 999,
                backgroundColor: 'var(--mc-bg-2)', border: '1px dashed var(--mc-bg-4)',
                color: 'var(--mc-text-3)',
              }}>{x}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryText({ text }: { text: string }) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out: React.ReactNode[] = [];
  let i = 0;
  for (const l of lines) {
    const head = /^(Positives|Negatives)\s*:?$/i.exec(l);
    if (head) {
      out.push(
        <div key={`h${i++}`} style={{
          fontSize: 9, fontWeight: 800, letterSpacing: 0.3, marginTop: out.length ? 9 : 0, marginBottom: 4,
          color: /^p/i.test(head[1]) ? 'var(--mc-bullish)' : 'var(--mc-bearish)',
        }}>{head[1].toUpperCase()}</div>,
      );
      continue;
    }
    if (/^\*\s+/.test(l) || /^[-•]\s+/.test(l)) {
      const body = l.replace(/^[*\-•]\s+/, '');
      out.push(
        <div key={`b${i++}`} style={{ display: 'flex', gap: 6, fontSize: 11.5, lineHeight: 1.55, color: 'var(--mc-text-2)', marginBottom: 3 }}>
          <span style={{ color: 'var(--mc-text-4)' }}>•</span><span>{boldLead(body)}</span>
        </div>,
      );
      continue;
    }
    const overall = /^Overall Assessment\s*:\s*/i.exec(l);
    out.push(
      <div key={`p${i++}`} style={{ fontSize: 11.5, lineHeight: 1.6, color: 'var(--mc-text-2)', marginTop: overall ? 9 : 4 }}>
        {overall && (
          <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.3, color: 'var(--mc-text-3)', display: 'block', marginBottom: 4 }}>
            OVERALL ASSESSMENT
          </span>
        )}
        {overall ? l.slice(overall[0].length) : l}
      </div>,
    );
  }
  return <>{out}</>;
}

/** "Q1 financials: Reported revenue of…" — the model leads each bullet with a
 *  short label, and the label is what the eye scans. */
function boldLead(body: string): React.ReactNode {
  const m = /^([A-Z][^:]{2,48}):\s+/.exec(body);
  if (!m) return body;
  return <><b style={{ color: 'var(--mc-text-0)' }}>{m[1]}</b>{body.slice(m[0].length - 1)}</>;
}

/**
 * THE FOUR LINES A PRINT IS READ BY — revenue, EPS, operating income, net
 * income — each with a light, in the order an earnings feed puts them.
 *
 * The light's MEANING is printed on the line, because the two available
 * meanings are not interchangeable and conflating them is how a card comes to
 * imply a consensus that does not exist:
 *
 *   "vs est"  a real consensus for this exact period — revenue matched to the
 *             period end, EPS cleared by the basis guard. Nothing else has one.
 *   "YoY"     no consensus exists for this line. No free source publishes an
 *             operating-income or net-income consensus, so those lines carry
 *             the year-on-year change and say so. A green "(Est. $137M)" beside
 *             an operating income would be a number we made up, and this engine
 *             does not print numbers it cannot source.
 */
function SignalRow({ signals }: { signals: any[] | null | undefined }) {
  const list = Array.isArray(signals) ? signals.filter(Boolean) : [];
  if (!list.length) return null;
  const DOT: Record<string, string> = { green: '#10B981', amber: '#FACC15', red: '#EF4444' };
  // VALUES ARE IN $M, and fmtUsdCell takes $M. Multiplying by 1e6 first — which
  // this did — printed Nvidia's quarter as "$96221.00T".
  const fmtVal = (v: number, unit: string) => unit === 'usd_share' ? `$${v.toFixed(2)}` : fmtUsdCell(v);
  const anyEst = list.some((x) => x.basis === 'est' && x.est != null);
  return (
    <div style={{
      marginTop: 8, padding: '6px 10px', borderRadius: 6,
      backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-bg-4)',
      display: 'flex', gap: 14, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 11,
      color: 'var(--mc-text-2)',
    }}
      title="Revenue, EPS, operating income and net income for the quarter. A light beside a line compares it with the street where a consensus for this exact period exists (revenue and EPS only — no free source publishes an operating-income or net-income consensus); otherwise it reads the year-on-year change.">
      {list.map((x) => (
        <span key={x.label} style={{ display: 'inline-flex', gap: 5, alignItems: 'baseline', whiteSpace: 'nowrap' }}>
          <span style={{
            width: 6, height: 6, borderRadius: 999, alignSelf: 'center',
            backgroundColor: x.light ? DOT[x.light] : 'var(--mc-text-4)',
          }} />
          <span style={{ color: 'var(--mc-text-3)' }}>{x.label}</span>
          <b style={{ color: 'var(--mc-text-0)' }}>{fmtVal(x.value, x.unit)}</b>
          {x.basis === 'est' && x.est != null && x.surprise_pct != null && (
            <span style={{ color: x.surprise_pct >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>
              vs est {fmtVal(x.est, x.unit)} {x.surprise_pct >= 0 ? '+' : ''}{x.surprise_pct.toFixed(1)}%
              {/* A revenue consensus stops existing when the quarter reports,
                  so this one was written down beforehand. Saying WHEN is the
                  difference between a remembered number and a claimed one. */}
              {x.est_as_of && (
                <span style={{ color: 'var(--mc-text-4)', fontWeight: 400 }}> (as at {x.est_as_of})</span>
              )}
            </span>
          )}
          {x.yoy_pct != null && (
            <span style={{ color: 'var(--mc-text-3)' }}>
              {x.yoy_pct >= 0 ? '+' : ''}{x.yoy_pct.toFixed(0)}% YoY
            </span>
          )}
        </span>
      ))}
      {/* ONE footnote for the row, not one per line. Four repetitions of the
          same sentence was most of what the block contained. */}
      <span style={{ color: 'var(--mc-text-4)', fontSize: 9.5 }}>
        {anyEst ? 'lights: vs street where a consensus exists for this period, else YoY'
          : 'lights read YoY — no street consensus is published for these lines'}
      </span>
    </div>
  );
}

/** Re-exported so callers of this module keep their import. The definition now
 *  lives beside the own-guide verdict it exists to serve — see
 *  lib/us-guide-verdict.ts. */
export { fyLike };

/**
 * THE STREET SUMMARY CHIP — scoped to the metrics it actually compared.
 *
 * The owner's complaint, verbatim: "i see guidance down but in your tool
 * wrong… in your logic it says guidance raised above mine it shows gudiance
 * mised". Both halves were true of SentinelOne's Q2 FY27 print: it raised its
 * own FY27 outlook AND guided below the street. The header chip said only the
 * first, in green, so the card read as unambiguously good news.
 *
 * This chip states the OTHER comparison, and it names the metrics it covers so
 * it can never be read as an all-clear on the ones it does not. A guide below
 * consensus outranks a guide above it in the wording, because a miss is the
 * half a reader must not have to hunt for.
 */
export function streetChip(figs: GuideFig[] | null | undefined): { text: string; color: string; title: string } | null {
  const list = (Array.isArray(figs) ? figs : []).filter((f) => f && f.est != null);
  if (!list.length) return null;
  const name = (f: GuideFig) =>
    `${f.basis === 'adjusted' ? 'adj. ' : ''}${(GUIDE_METRIC_LABEL[f.metric] || f.metric).toLowerCase()}`;
  const scored = list.map((f) => ({ f, vs: guideVsStreet(f.low, f.high, f.est) })).filter((x) => x.vs);
  if (!scored.length) return null;
  const pick = (s: 'above' | 'below' | 'in-line') =>
    Array.from(new Set(scored.filter((x) => x.vs!.stance === s).map((x) => name(x.f)))).slice(0, 2).join(', ');
  const below = pick('below'), above = pick('above'), inline = pick('in-line');
  const covered = Array.from(new Set(scored.map((x) => name(x.f)))).join(', ');
  // ── THE CHIP MUST NAME THE PERIOD, NOT ONLY THE METRIC ──────────────────
  //
  // Braze's chip read "Guide in line w/ street: revenue, adj. eps" — true, and
  // true only of the FULL YEAR. The estimate feed carries no next-quarter
  // number for this filer, so the quarter was never compared at all, and the
  // quarter was the whole story: guided adjusted EPS $0.13–0.14 against $0.16,
  // and the stock fell 25.8%. A green chip that silently covers the year while
  // the near quarter is unexamined is the most misleading thing on the card.
  const periods = Array.from(new Set(scored.map((x) => (x.f.period === 'year' ? 'FY' : 'the quarter'))));
  const scope = periods.length === 1 ? periods[0] : 'FY and the quarter';
  const yearOnly = periods.length === 1 && periods[0] === 'FY';
  const title = `Compared against the street for ${covered} (${scope}) only. Every other guided figure on this card has no consensus to meet — see the outlook block.`;
  if (below) return { text: `🎯 Guide below street: ${below} (${scope})`, color: 'var(--mc-bearish)', title };
  if (above) return { text: `🎯 Guide above street: ${above} (${scope})`, color: 'var(--mc-bullish)', title };
  // An "in line" that covers only the full year is stated in neutral grey with
  // the scope attached, never as a green all-clear.
  return {
    text: `🎯 Guide in line w/ street: ${inline}${yearOnly ? ' (FY only — no consensus for the quarter)' : ` (${scope})`}`,
    color: yearOnly ? 'var(--mc-text-3)' : IN_LINE_COLOR,
    title,
  };
}

export function GuideBlock({ figs, label, showSource, changes }: {
  figs: GuideFig[];
  label?: string | null;
  /** Panel-only: print the sentence each figure was parsed out of, so the
   *  number can be checked against the release without leaving the card. */
  showSource?: boolean;
  /** This release's ranges against the PREVIOUS release's ranges, from the
   *  route's `guide_change`. It is the only place the own-guide direction can
   *  come from for a filer whose outlook table has no "prior" column — which is
   *  most of them, SentinelOne included. */
  changes?: GuideChange[] | null;
}) {
  const groups = new Map<string, GuideFig[]>();
  for (const f of figs) {
    if (!groups.has(f.period_label)) groups.set(f.period_label, []);
    groups.get(f.period_label)!.push(f);
  }
  const chg = Array.isArray(changes) ? changes : [];
  /** The own-guide move for one figure: from `guide_change` where the previous
   *  release could be read, else from a "prior" column inside this release's
   *  own table. */
  const ownMove = (f: GuideFig) => ownGuideMove(f, chg);
  // A HEADING MAY NOT SPEAK FOR ROWS THAT DISAGREE WITH IT.
  //
  // This block used to head every period group with the release-wide guidance
  // label — "RAISES FY27 GUIDE" — and SentinelOne's Q2 FY27 release is exactly
  // the case that breaks: it raised its FY27 revenue and operating-income guide
  // and CUT its FY27 adjusted-EPS guide, in the same table. One green verb over
  // all three rows states something the company did not say. The heading is now
  // computed from the rows underneath it, so a mixed revision reads "mixed".
  const ownVerb = (list: GuideFig[]): { text: string; color: string } | null => {
    const dirs = list.map(ownMove).filter(Boolean).map((m) => m!.dir);
    if (!dirs.length) {
      // A QUARTER'S GUIDE HAS NOTHING TO BE RAISED FROM. The engine compares
      // full-year outlooks across two releases because both releases guide the
      // same year; the quarter this release guides was not guided last time, so
      // no own-guide verb may sit over it — the release-wide "RAISED" word is
      // about the year and would be a claim about the quarter that nobody made.
      if (list.some((f) => f.period !== 'year')) return null;
      // Nothing to compare against. Fall back to the release's own WORDS, which
      // is a statement about its own outlook and is labelled as such.
      if (label === 'RAISED') return { text: 'raised vs own prior guide', color: 'var(--mc-bullish)' };
      if (label === 'LOWERED') return { text: 'cut vs own prior guide', color: 'var(--mc-bearish)' };
      if (label === 'MAINTAINED') return { text: 'reaffirmed vs own prior guide', color: IN_LINE_COLOR };
      return null;
    }
    // Same rule, same function as the chip at the top of the card — see
    // `ownGuideVerdict`. The figures handed in are this period group's only, so
    // the heading speaks for the rows beneath it and nothing else.
    const gv = ownGuideVerdict(list, chg, null);
    if (!gv) return null;
    if (gv.verdict === 'MIXED') return { text: 'mixed vs own prior guide', color: IN_LINE_COLOR };
    if (gv.verdict === 'RAISED') return { text: 'raised vs own prior guide', color: 'var(--mc-bullish)' };
    if (gv.verdict === 'LOWERED') return { text: 'cut vs own prior guide', color: 'var(--mc-bearish)' };
    return { text: 'reaffirmed vs own prior guide', color: IN_LINE_COLOR };
  };
  return (
    <div style={{
      marginTop: 8, borderRadius: 6, border: '1px solid var(--mc-bg-4)',
      backgroundColor: 'var(--mc-bg-1)', padding: '7px 9px',
    }}>
      {Array.from(groups.entries()).map(([period, list]) => {
        const ov = ownVerb(list);
        return (
        <div key={period} style={{ marginBottom: 4 }}>
          <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.3, color: 'var(--mc-text-3)', marginBottom: 3 }}>
            {period.toUpperCase()} GUIDE
            {ov && <span style={{ color: ov.color }}> · {ov.text.toUpperCase()}</span>}
          </div>
          {list.map((f, i) => {
            const vs = guideVsStreet(f.low, f.high, f.est);
            const mv = ownMove(f);
            return (
              <div key={i} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 11, lineHeight: 1.6 }}>
                <span style={{ color: 'var(--mc-text-3)', minWidth: 96 }}>
                  {f.basis === 'adjusted' ? 'Adj. ' : ''}{GUIDE_METRIC_LABEL[f.metric]}
                </span>
                <b style={{ color: 'var(--mc-text-0)' }}>{fmtGuideRange(f)}</b>
                {/* ── THE STREET COMPARISON, on its own, for every row that has
                    one. Two different questions used to share one green arrow
                    here: "did the company raise its own outlook" and "does the
                    outlook clear consensus". SentinelOne answered yes to the
                    first and NO to the second on adjusted EPS, and the card
                    showed a street verdict on revenue alone — so the miss was
                    invisible. They are now printed as two separate, separately
                    labelled statements, and a row that has no consensus says so
                    rather than borrowing the other one's arrow. */}
                {f.est != null && vs != null ? (
                  <>
                    <span style={{ color: 'var(--mc-text-4)' }}>
                      (Est. {fmtGuideRange({ low: f.est, high: f.est, unit: f.unit })})
                    </span>
                    <span title={`This guide is ${vs.word}`} style={{ color: vs.color, fontWeight: 800 }}>
                      {vs.glyph}
                      <span style={{ fontWeight: 700, fontSize: 10 }}>
                        {vs.stance === 'in-line' ? ' in line w/ street'
                          : vs.stance === 'above' ? ' above street' : ' below street'}
                      </span>
                    </span>
                  </>
                ) : (
                  <span title={EST_ABSENT_NOTE[f.est_absent || 'period-unmatched']}
                    style={{ color: 'var(--mc-text-4)', fontSize: 10 }}>no street est.</span>
                )}
                {mv && (
                  <span style={{ color: 'var(--mc-text-4)', fontSize: 10 }}>
                    ·{' '}
                    <b style={{ color: mv.dir === 'raised' ? 'var(--mc-bullish)' : mv.dir === 'lowered' ? 'var(--mc-bearish)' : 'var(--mc-text-3)' }}>
                      {mv.dir === 'raised' ? '↑ raised' : mv.dir === 'lowered' ? '↓ cut' : `= ${mv.dir}`}
                    </b>{' '}vs own guide
                    {mv.lo != null && <> of {fmtGuideRange({ low: mv.lo, high: mv.hi, unit: f.unit })}</>}
                  </span>
                )}
                {showSource && f.source && (
                  <span style={{ flexBasis: '100%', fontSize: 10, color: 'var(--mc-text-4)', lineHeight: 1.4 }}>
                    “{f.source}”
                  </span>
                )}
              </div>
            );
          })}
        </div>
        );
      })}
    </div>
  );
}

export function Chip({ text, color, title, dashed, trailing }: {
  text: string; color?: string;
  /** Native tooltip. Used by any chip whose number carries a caveat. */
  title?: string;
  /** A dashed outline marks a chip whose figure is measured on a weaker basis
   *  than the same chip normally carries — see `Rule40Chip`. */
  dashed?: boolean;
  /** Rendered immediately after the text, inside the pill (a basis badge). */
  trailing?: React.ReactNode;
}) {
  const c = color || 'var(--mc-text-3)';
  return (
    <span title={title} style={{
      fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999,
      border: `1px ${dashed ? 'dashed' : 'solid'} ${color ? c : 'var(--mc-bg-4)'}`, color: c,
      backgroundColor: color ? `color-mix(in srgb, ${c} 10%, transparent)` : 'transparent',
      whiteSpace: 'nowrap', cursor: title ? 'help' : undefined,
    }}>{text}{trailing}</span>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// RULE OF 40 — AND THE BASIS IT WAS MEASURED ON
//
// `rule40From` in us-earnings-core prefers a TRAILING-TWELVE-MONTH score
// (four quarters of revenue growth plus four quarters of FCF margin) and falls
// back to the single announced quarter when the filer does not yet have four
// clean quarters on EDGAR. That distinction is not decoration: one quarter of
// free cash flow moves with working capital and seasonality, so a
// quarter-basis score is materially noisier than a TTM one and the two are not
// comparable with each other.
//
// It used to be carried as the string "·q" glued onto the number — "R40
// 43.2·q", "R40 249.2·q" — which reads as a rendering artefact or a typo, not
// as a measurement basis. Nobody would ask what it meant; they would assume the
// engine was broken. So the fact is kept and the presentation is rebuilt: a
// superscript Q badge, a dashed chip outline that visually separates the
// weaker measure from the firm one, and a tooltip that says in words why the
// number should be trusted less. Both places the score renders — this card's
// chip row and the Conviction Beats bench table — use the pieces below, so the
// two cannot drift apart again.
// ═══════════════════════════════════════════════════════════════════════════

export interface Rule40Like {
  score: number | null;
  growth_pct: number | null;
  fcf_margin_pct: number | null;
  basis: 'ttm' | 'quarter';
  passes: boolean | null;
}

export const RULE40_QUARTER_NOTE =
  'Quarter basis, not trailing twelve months: the filer does not yet have four clean quarters on EDGAR, '
  + 'so this is one quarter of revenue growth plus that same quarter of free-cash-flow margin. '
  + 'A single quarter of free cash flow swings with working capital and seasonality, so this score is '
  + 'noisier than a TTM one and is not directly comparable with a TTM score.';

/** The tooltip for a Rule-40 figure: what went into it, and on what basis. */
export function rule40Title(r40: Rule40Like): string {
  const parts = `${r40.growth_pct ?? '—'}% revenue growth + ${r40.fcf_margin_pct ?? '—'}% FCF margin`;
  return r40.basis === 'ttm'
    ? `${parts}, trailing twelve months.`
    : `${parts}. ${RULE40_QUARTER_NOTE}`;
}

/** The superscript that marks a quarter-basis figure. Deliberately reads as a
 *  unit marker rather than as punctuation appended to the number. */
export function QuarterBasisBadge({ title }: { title?: string }) {
  return (
    <sup title={title ?? RULE40_QUARTER_NOTE} style={{
      marginLeft: 3, fontSize: 8, fontWeight: 800, letterSpacing: 0.2,
      padding: '0 3px', borderRadius: 3, verticalAlign: 'super', lineHeight: 1,
      backgroundColor: 'color-mix(in srgb, var(--mc-text-3) 25%, transparent)',
      color: 'var(--mc-text-2)', cursor: 'help',
    }}>Q</sup>
  );
}

export function Rule40Chip({ r40 }: { r40: Rule40Like }) {
  const quarter = r40.basis === 'quarter';
  return (
    <Chip
      text={`R40 ${r40.score}`}
      color={r40.passes ? 'var(--mc-bullish)' : undefined}
      dashed={quarter}
      title={rule40Title(r40)}
      trailing={quarter ? <QuarterBasisBadge /> : null}
    />
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// THE DETAIL PANEL
//
// One card's full earnings write-up, in the order a reader actually wants it:
// what the quarter did against the two things it was measured on (the street
// and the company's own guide), where the guide moved to, then the numbers
// themselves — four periods side by side with growth and margin deltas — then
// the balance-sheet and capital-return context, then every raw input the
// collapsed card hides.
//
// THE ONE RULE THE WHOLE FILE OBEYS
// ─────────────────────────────────
// Nothing here is interpolated, carried forward or back-filled. A quarter the
// filer did not tag is an em-dash. A growth rate whose base is zero or negative
// is `n/m`, never a number — a swing from −$40m to +$10m is not "+125% growth",
// and printing it as one is the single most common way a screen lies. Every
// section renders only if it has something real to say; a section with nothing
// says so in a sentence rather than showing a grid of dashes.
// ═══════════════════════════════════════════════════════════════════════════

// ── the payload contract (src/lib/us-expand-contract.md) ───────────────────
// Every field is optional and may be null or absent on any row, which is the
// steady state for a PRELIM print, a first-year filer or a company that gives
// no outlook — not an error condition.
export interface UsSeries {
  ends: string[];
  revenue: (number | null)[];
  gross_profit: (number | null)[];
  operating_income: (number | null)[];
  net_income: (number | null)[];
  eps: (number | null)[];
  cfo: (number | null)[];
  fcf: (number | null)[];
}
export interface UsContext {
  cash_musd: number | null;
  cash_incl_st_inv: boolean;
  debt_musd: number | null;
  sbc_musd: number | null;
  buyback_musd: number | null;
  dividends_musd: number | null;
  diluted_shares_m: number | null;
  diluted_shares_yoy_pct: number | null;
  as_of: string | null;
  /** 'release' = the condensed balance sheet printed in the earnings 8-K, so
   *  `as_of` is the quarter just announced; 'xbrl' (or absent) = a filed
   *  10-Q/10-K. See lib/us-pr-balance.ts. */
  source?: 'xbrl' | 'release';
  /** The period the FLOW lines cover (stock comp, buybacks, dividends, share
   *  count) when it is not `as_of` — a release's cash-flow statement is
   *  year-to-date and usually cannot be de-cumulated. */
  flows_as_of?: string | null;
}
export interface GuidedItem {
  metric: string;
  basis: 'gaap' | 'adjusted' | null;
  period: 'quarter' | 'year';
  guide_low: number | null;
  guide_high: number | null;
  guide_mid: number | null;
  unit: string;
  actual: number | null;
  guided_on: string;
  guided_for_label: string | null;
  source_url: string | null;
  compare: {
    verdict: 'beat' | 'missed' | 'in-line' | null;
    delta_pct: number | null;
    delta_abs: number | null;
    text: string | null;
  } | null;
}
export interface VsGuide {
  prior_filing_date: string | null;
  prior_filing_url: string | null;
  for_quarter: GuidedItem[];
  for_year: GuidedItem[];
}
export interface GuideChange {
  metric: string;
  basis: 'gaap' | 'adjusted' | null;
  period_label: string | null;
  prev_low: number | null; prev_high: number | null;
  new_low: number | null; new_high: number | null;
  direction: 'raised' | 'lowered' | 'reiterated' | 'narrowed' | 'widened';
  delta_pct: number | null;
  unit: string;
}

export type UsRowX = UsGradedRow & {
  series?: UsSeries | null;
  context?: UsContext | null;
  vs_guide?: VsGuide | null;
  guide_change?: GuideChange[] | null;
  guidance?: string | null;
  guidance_figures?: GuideFig[] | null;
  guidance_snippets?: string[] | null;
  guidance_ref?: string | null;
  guidance_url?: string | null;
  guidance_absent_reason?: 'unreadable-format' | 'none-given' | 'release-unavailable' | null;
  guidance_absent_doc_url?: string | null;
  guidance_absent_doc_label?: string | null;
  balance_source?: 'release' | null;
  key_metrics?: KeyMetric[] | null;
  eps_adj?: number | null;
  eps_estimate?: number | null;
  eps_surprise_pct?: number | null;
  eps_basis?: string | null;
  /** WHY NO SURPRISE IS SHOWN BESIDE AN ESTIMATE THAT PLAINLY EXISTS.
   *  Set by the engine whenever the consensus on file and the actual we publish
   *  are on different bases — the feed's estimate is the GAAP one and the
   *  actual is the filer's adjusted EPS, or the reverse. SentinelOne's Q2 FY27
   *  is the case that produced it: a GAAP-basis −$0.23 estimate against a
   *  non-GAAP +$0.08 actual, which this card was rendering as a "$0.31 beat".
   *  When this is set, NOTHING on the card may subtract one from the other. */
  eps_basis_note?: string | null;
  prelim?: boolean;
  prelim_matched?: string[] | null;
  release_url?: string | null;
  is_financial?: boolean;
  /** The second axis. Written by us-earnings-core and overwritten by the
   *  graded-us route once ROCE is known, so the payload's values are final. */
  quality_score?: number | null;
  inflection_score?: number | null;
  quadrant?: EarningsQuadrant | null;
  quadrant_parts?: {
    quality: Array<{ label: string; points: number; of: number }>;
    inflection: Array<{ label: string; points: number; of: number }>;
  } | null;
};

/** Identity that survives the list re-sorting, the per-session merges and a row
 *  moving between tiers when its 10-Q lands. */
export function rowKey(r: UsGradedRow): string {
  return `${r.ticker}|${r.period_end || r.filing_date}`;
}
export function panelId(key: string): string {
  return `us-eo-panel-${key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

// ── tiny numeric guards ────────────────────────────────────────────────────
export const num = (v: unknown): number | null =>
  (typeof v === 'number' && Number.isFinite(v)) ? v : null;

/** A share count, scaled like money. "24285.0M" is a number nobody reads;
 *  NVIDIA has 24.29 billion shares and that is how it should be written. */
const fmtShares = (m: number): string =>
  Math.abs(m) >= 1000 ? `${(m / 1000).toFixed(2)}B` : `${m.toFixed(1)}M`;

/** Read index `i` of one of the series arrays, tolerating a short or absent
 *  array — the arrays are index-aligned by contract but nothing is guaranteed
 *  to be there. */
const at = (arr: unknown, i: number | null | undefined): number | null =>
  (Array.isArray(arr) && i != null && i >= 0 && i < arr.length) ? num(arr[i]) : null;

const DAY_MS = 86_400_000;
const iso10 = (v: unknown): string => String(v ?? '').slice(0, 10);
export function dayGap(laterIso: string, earlierIso: string): number | null {
  const a = Date.parse(laterIso + 'T00:00:00Z');
  const b = Date.parse(earlierIso + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((a - b) / DAY_MS);
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function shortEnd(isoDate: string): string {
  const t = Date.parse(iso10(isoDate) + 'T00:00:00Z');
  if (!Number.isFinite(t)) return iso10(isoDate) || '—';
  const d = new Date(t);
  return `${MON[d.getUTCMonth()]} ’${String(d.getUTCFullYear()).slice(2)}`;
}

/** Only accept a series that is actually usable: a non-empty array of dates. */
export function normSeries(s: unknown): (UsSeries & { ends: string[] }) | null {
  const o = s as UsSeries | null | undefined;
  if (!o || !Array.isArray(o.ends) || o.ends.length === 0) return null;
  const ends = o.ends.map(iso10);
  if (!ends.every((e) => Number.isFinite(Date.parse(e + 'T00:00:00Z')))) return null;
  return { ...o, ends };
}

/**
 * Find the quarter that sits ~`targetDays` before `refIdx`, BY DATE.
 *
 * Index arithmetic alone is wrong here: filers skip periods (a transition
 * quarter, a restatement, a year where the 10-K's Q4 could not be derived), so
 * "twelve back in the array" is only sometimes three years back in time. We
 * take the closest end date to the target and then refuse it unless the gap is
 * genuinely within tolerance — which is what stops a two-year-ago quarter being
 * labelled and compounded as if it were three.
 */
export function backFrom(ends: string[], refIdx: number, targetDays: number, tolDays: number): number | null {
  let best = -1, bestErr = Infinity;
  for (let i = 0; i < refIdx; i++) {
    const g = dayGap(ends[refIdx], ends[i]);
    if (g == null || g <= 0) continue;
    const err = Math.abs(g - targetDays);
    if (err < bestErr) { bestErr = err; best = i; }
  }
  return (best >= 0 && bestErr <= tolDays) ? best : null;
}

interface PanelCol { idx: number; label: string; sub: string; }

/**
 * The four period columns: the reported quarter, the one before it, the
 * year-ago quarter and the quarter three years back.
 *
 * Only the reported quarter has a fiscal label we can trust — it is the one the
 * filer itself used, read off the release. Nothing lets us name the others
 * (decrementing "Q2 FY27" guesses at a fiscal calendar we have not been told),
 * so they are headed by their period-end date instead.
 */
export function buildCols(s: UsSeries & { ends: string[] }, quarterLabel: string | null | undefined) {
  const ends = s.ends;
  const last = ends.length - 1;
  const mk = (i: number | null): PanelCol | null =>
    i == null ? null : { idx: i, label: shortEnd(ends[i]), sub: ends[i] };
  const cur: PanelCol = { idx: last, label: quarterLabel || shortEnd(ends[last]), sub: ends[last] };
  const prevIdx = backFrom(ends, last, 91, 30);
  const yrIdx = backFrom(ends, last, 365, 45);
  const yr3Idx = backFrom(ends, last, 1095, 60);
  return {
    cur, prev: mk(prevIdx), yr: mk(yrIdx), yr3: mk(yr3Idx),
    yr3GapDays: yr3Idx == null ? null : dayGap(ends[last], ends[yr3Idx]),
  };
}

// ── the arithmetic discipline ──────────────────────────────────────────────
type Cell = { text: string; color?: string; pill?: 'up' | 'down' | 'flat' };

/**
 * A change, set in a tinted chip rather than as coloured text.
 *
 * When every delta in the table is saturated green or red, the table stops
 * distinguishing anything — it reads as a wall of traffic lights and the eye
 * has nowhere to land. A quiet tinted background carries the sign, the number
 * stays legible, and the sparkline beside it does the work of showing which
 * direction actually matters.
 */
export function Pill({ kind, children }: { kind: 'up' | 'down' | 'flat'; children: React.ReactNode }) {
  const c = kind === 'up' ? 'var(--mc-bullish)' : kind === 'down' ? 'var(--mc-bearish)' : 'var(--mc-text-3)';
  return (
    <span style={{
      display: 'inline-block', padding: '1px 6px', borderRadius: 999, fontWeight: 700,
      fontSize: 10.5, lineHeight: 1.5, color: c,
      backgroundColor: 'color-mix(in srgb, currentColor 13%, transparent)',
      fontVariantNumeric: 'tabular-nums',
    }}>{children}</span>
  );
}

const DASH: Cell = { text: '—' };
const NM: Cell = { text: 'n/m', color: 'var(--mc-text-4)' };

/** Inside the tables every sign is a real minus (U+2212), not a hyphen: the
 *  columns are read as a block and `−3720` beside `+950` has to line up. */
const signedPct = (p: number, d = 1) => `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(d)}%`;
const levelPct = (p: number, d = 1) => `${p < 0 ? '−' : ''}${Math.abs(p).toFixed(d)}%`;

/**
 * Money in a comparison column, one significant step finer than the card's
 * `fmtUsd`: rounding $1.66B to "$1.7B" hides exactly the 6% sequential move the
 * next column claims to report.
 */
export function fmtUsdCell(musd: number | null): string {
  if (musd == null || !Number.isFinite(musd)) return '—';
  const a = Math.abs(musd), sign = musd < 0 ? '−' : '';
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(2)}T`;
  if (a >= 1_000) return `${sign}$${(a / 1_000).toFixed(2)}B`;
  if (a >= 1) return `${sign}$${a.toFixed(a >= 100 ? 1 : 2)}M`;
  return `${sign}$${(a * 1000).toFixed(0)}K`;
}

/** A growth rate is only meaningful off a positive base. Missing is `—`;
 *  present-but-unusable (zero or negative base) is `n/m`. They are different
 *  facts and the panel never collapses one into the other. */
export function growthCell(cur: number | null, prev: number | null): Cell {
  if (cur == null || prev == null) return DASH;
  if (prev <= 0) return NM;
  const pct = ((cur - prev) / prev) * 100;
  if (!Number.isFinite(pct)) return DASH;
  return { text: signedPct(pct), pill: pct >= 0 ? 'up' : 'down' };
}

/**
 * 3-year CAGR = (latest / oldest)^(1/3) − 1, and only when
 *   • both ends exist and are strictly positive, and
 *   • the gap really is about three years (±60 days).
 * A company that swung from a loss to a profit has no compound growth rate;
 * neither does one whose oldest comparable is two years old.
 */
export function cagrCell(latest: number | null, oldest: number | null, gapDays: number | null): Cell {
  if (gapDays == null || Math.abs(gapDays - 1095) > 60) return DASH;
  if (latest == null || oldest == null) return DASH;
  if (latest <= 0 || oldest <= 0) return NM;
  const pct = (Math.pow(latest / oldest, 1 / 3) - 1) * 100;
  if (!Number.isFinite(pct)) return DASH;
  return { text: signedPct(pct), pill: pct >= 0 ? 'up' : 'down' };
}

/** A margin needs a positive revenue base; a negative margin is fine to show,
 *  a margin off a zero or negative top line is not a number. */
export function marginPct(v: number | null, rev: number | null): number | null {
  if (v == null || rev == null || rev <= 0) return null;
  const p = (v / rev) * 100;
  return Number.isFinite(p) ? p : null;
}

/** Margin moves are stated in basis points, never in "%" — a margin going from
 *  14% to 20% moved 600 bps, not 6% and not 43%. */
export function bpsCell(now: number | null, then: number | null): Cell {
  if (now == null || then == null) return DASH;
  const n = Math.round((now - then) * 100);
  if (!Number.isFinite(n)) return DASH;
  if (n === 0) return { text: '0', pill: 'flat' };
  return { text: `${n > 0 ? '+' : '−'}${Math.abs(n)}`, pill: n > 0 ? 'up' : 'down' };
}

const pctCell = (p: number | null): Cell =>
  p == null ? DASH : { text: levelPct(p), color: p >= 0 ? undefined : 'var(--mc-bearish)' };
const usdCell = (v: number | null): Cell =>
  v == null ? DASH : { text: fmtUsdCell(v), color: v < 0 ? 'var(--mc-bearish)' : undefined };

// ── panel chrome ───────────────────────────────────────────────────────────
/**
 * "Great earnings only lead to great returns when they meet a hungry
 * institutional buyer." The setup score is the engine's attempt at what
 * surrounds the beat, and it is only worth anything if it can be argued with —
 * so every factor shows the input it scored, and the ones with no free US
 * source say so instead of being quietly filled in with something adjacent.
 */
export const SETUP_VERDICT_COLOR: Record<string, string> = {
  'compounder setup': 'var(--mc-bullish)',
  'needs a pullback': '#FACC15',
  'beat already priced': 'var(--mc-bearish)',
  'thin evidence': 'var(--mc-text-3)',
};

export function SetupBlock({ setup }: { setup: any }) {
  if (!setup || !Array.isArray(setup.factors) || !setup.factors.length) return null;
  const total = num(setup.score);
  const bar = (v: number) => v >= 70 ? 'var(--mc-bullish)' : v >= 45 ? '#FACC15' : 'var(--mc-bearish)';
  return (
    <>
      <PanelH note="what surrounds the beat — the separators, each with its input">
        POST-EARNINGS SETUP
      </PanelH>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        {/* zzz804 — no visible 0–100 score; the verdict word carries it. */}
        {total == null && <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--mc-text-3)' }}>—</span>}
        {setup.verdict && (
          <span style={{ fontSize: 11, fontWeight: 700, color: SETUP_VERDICT_COLOR[setup.verdict] || 'var(--mc-text-2)' }}>
            {setup.verdict}
          </span>
        )}
        <span style={{ fontSize: 10, color: 'var(--mc-text-4)' }}>
          {setup.factors_scored} of {setup.factors_total} factors had data
          {total == null && ' — too few to score'}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {setup.factors.map((f: any) => {
          const s = num(f.score);
          return (
            <div key={f.id} style={{
              display: 'grid', gridTemplateColumns: 'minmax(96px, 1.1fr) 44px minmax(0, 2fr)',
              gap: 8, alignItems: 'center', fontSize: 10.5, minWidth: 0,
            }}>
              <span style={{ color: s == null ? 'var(--mc-text-4)' : 'var(--mc-text-2)' }}>{f.label}</span>
              {s == null ? (
                <span style={{ color: 'var(--mc-text-4)', fontSize: 9.5 }}>n/a</span>
              ) : (
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: 'var(--mc-bg-4)', overflow: 'hidden' }}>
                    <span style={{ display: 'block', height: '100%', width: `${Math.round(s)}%`, backgroundColor: bar(s) }} />
                  </span>
                </span>
              )}
              <span style={{ color: 'var(--mc-text-4)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {s == null ? (f.unavailable || '—') : f.input}
              </span>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 9.5, color: 'var(--mc-text-4)', marginTop: 5, lineHeight: 1.5 }}>
        Weighted over the factors that had data; a factor with no free US source is left out of the
        weighting rather than scored at a neutral value. Margin is scored on its <b>slope</b>, not its
        level — a good margin that stopped improving scores low on purpose.
      </div>
    </>
  );
}

export function PanelH({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap', margin: '12px 0 5px' }}>
      <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.4, color: 'var(--mc-text-3)' }}>{children}</span>
      {note && <span style={{ fontSize: 10, color: 'var(--mc-text-4)' }}>{note}</span>}
    </div>
  );
}
export function Bul({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 6, fontSize: 11, lineHeight: 1.55, color: 'var(--mc-text-2)', marginBottom: 3 }}>
      <span style={{ color: 'var(--mc-text-4)', flex: '0 0 auto' }}>•</span>
      <span style={{ minWidth: 0 }}>{children}</span>
    </div>
  );
}
/** The inline highlighted verdict token — one word, coloured, inside the
 *  sentence, exactly the way the write-ups we are competing with do it. */
export function V({ verdict }: { verdict: 'beat' | 'missed' | 'in-line' | null }) {
  if (!verdict) return null;
  // "In line" is a verdict of its own, not a faded miss — the same neutral
  // yellow the guide-vs-street glyph uses, so the two read as one vocabulary.
  const c = verdict === 'beat' ? 'var(--mc-bullish)' : verdict === 'missed' ? 'var(--mc-bearish)' : IN_LINE_COLOR;
  const t = verdict === 'beat' ? 'Beat' : verdict === 'missed' ? 'Missed' : 'In line';
  return <b style={{ color: c }}>{t}</b>;
}
export function Quiet({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 11, color: 'var(--mc-text-4)', lineHeight: 1.5 }}>{children}</div>;
}

/** Every table lives in its own horizontal scroller, so a 7-column grid can be
 *  read on a 360px phone without the card — or the page — moving sideways. */
export function Scroller({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      overflowX: 'auto', maxWidth: '100%', WebkitOverflowScrolling: 'touch',
      borderRadius: 6, border: '1px solid var(--mc-bg-4)', backgroundColor: 'var(--mc-bg-1)',
    }}>
      {children}
    </div>
  );
}

/**
 * A row's whole history in 80 pixels.
 *
 * Four columns of numbers tell you where a company is; they do not show you
 * that the last three quarters turned up after a flat year, which is the thing
 * a reader is actually looking for — and a wall of red and green deltas makes
 * every row shout equally loudly, so nothing stands out. The sparkline carries
 * the shape and lets the colour recede.
 *
 * Bars for level series (revenue, profit, cash flow), because the comparison is
 * of magnitudes; a baseline is drawn at zero when the series crosses it, so a
 * loss reads as a loss rather than as a short bar. The most recent quarter — the
 * one being graded — is the only one at full strength; everything behind it is
 * faded, which is what makes the trend legible without a legend.
 */
export function Spark({ values, height = 20, width = 84 }: { values: Array<number | null>; height?: number; width?: number }) {
  const pts = values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
  const real = pts.filter((v): v is number => v != null);
  if (real.length < 3) return <span style={{ color: 'var(--mc-text-4)', fontSize: 9 }}>—</span>;
  const hi = Math.max(...real, 0);
  const lo = Math.min(...real, 0);
  const span = hi - lo || 1;
  const n = pts.length;
  const gap = 1;
  const bw = Math.max(1.5, (width - gap * (n - 1)) / n);
  const y0 = height - ((0 - lo) / span) * height;      // the zero line
  const last = pts.reduce<number | null>((acc, v, i) => (v != null ? i : acc), null);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={`${real.length}-quarter trend`} style={{ display: 'block' }}>
      {lo < 0 && <line x1={0} y1={y0} x2={width} y2={y0} stroke="var(--mc-bg-4)" strokeWidth={1} />}
      {pts.map((v, i) => {
        if (v == null) return null;
        const yv = height - ((v - lo) / span) * height;
        const top = Math.min(yv, y0), h = Math.max(1, Math.abs(y0 - yv));
        const isLast = i === last;
        const good = v >= 0;
        return (
          <rect key={i} x={i * (bw + gap)} y={top} width={bw} height={h} rx={Math.min(1.2, bw / 2)}
            fill={good ? 'var(--mc-bullish)' : 'var(--mc-bearish)'}
            opacity={isLast ? 1 : 0.26 + 0.2 * (i / Math.max(1, n - 1))} />
        );
      })}
    </svg>
  );
}

/** The same idea for a margin: a line, because a margin is a level, not a size. */
export function SparkLine({ values, height = 20, width = 84 }: { values: Array<number | null>; height?: number; width?: number }) {
  const pts = values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
  const real = pts.filter((v): v is number => v != null);
  if (real.length < 3) return <span style={{ color: 'var(--mc-text-4)', fontSize: 9 }}>—</span>;
  const hi = Math.max(...real), lo = Math.min(...real);
  const span = hi - lo || 1;
  const n = pts.length;
  const x = (i: number) => (n === 1 ? width / 2 : (i / (n - 1)) * (width - 2) + 1);
  const y = (v: number) => height - 2 - ((v - lo) / span) * (height - 4);
  // Break the line where the filer tagged nothing rather than drawing through
  // a quarter that does not exist.
  const segs: string[] = [];
  let cur: string[] = [];
  pts.forEach((v, i) => {
    if (v == null) { if (cur.length > 1) segs.push(cur.join(' ')); cur = []; return; }
    cur.push(`${cur.length ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  });
  if (cur.length > 1) segs.push(cur.join(' '));
  const lastI = pts.reduce<number | null>((acc, v, i) => (v != null ? i : acc), null);
  const lastV = lastI != null ? pts[lastI] : null;
  const firstV = real[0];
  const up = lastV != null && lastV >= firstV;
  const stroke = up ? 'var(--mc-bullish)' : 'var(--mc-bearish)';
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={`${real.length}-quarter margin trend`} style={{ display: 'block' }}>
      {segs.map((d, i) => <path key={i} d={d} fill="none" stroke={stroke} strokeWidth={1.4} opacity={0.7}
        strokeLinecap="round" strokeLinejoin="round" />)}
      {lastI != null && lastV != null && (
        <circle cx={x(lastI)} cy={y(lastV)} r={2.1} fill={stroke} />
      )}
    </svg>
  );
}

interface TableRow { label: string; note?: string; cells: Cell[]; spark?: React.ReactNode }
export function MiniTable({ head, rows }: { head: Array<{ label: string; sub?: string }>; rows: TableRow[] }) {
  const hasSpark = rows.some((r) => r.spark != null);
  const th: React.CSSProperties = {
    padding: '5px 8px', textAlign: 'right', fontSize: 9, fontWeight: 800, letterSpacing: 0.3,
    color: 'var(--mc-text-3)', whiteSpace: 'nowrap', borderBottom: '1px solid var(--mc-bg-4)',
  };
  const stick: React.CSSProperties = {
    position: 'sticky', left: 0, zIndex: 1, textAlign: 'left',
    backgroundColor: 'var(--mc-bg-1)', boxShadow: '1px 0 0 var(--mc-bg-4)',
  };
  const td: React.CSSProperties = {
    padding: '4px 8px', textAlign: 'right', fontSize: 11, whiteSpace: 'nowrap',
    color: 'var(--mc-text-1)', fontVariantNumeric: 'tabular-nums',
  };
  /** The quarter being graded, tinted down its whole column. */
  const curCol: React.CSSProperties = {
    backgroundColor: 'color-mix(in srgb, var(--mc-cyan) 7%, transparent)',
    boxShadow: 'inset 2px 0 0 color-mix(in srgb, var(--mc-cyan) 45%, transparent)',
  };
  return (
    <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 'max-content' }}>
      <thead>
        <tr>
          <th style={{ ...th, ...stick }} />
          {head.map((h, i) => (
            // The first column is the quarter being graded. Marking it once,
            // in the header and down the column, means a reader never has to
            // work out which of four near-identical dates is "now".
            <th key={i} style={i === 0 ? { ...th, ...curCol, color: 'var(--mc-text-1)' } : th}>
              {h.label}
              {h.sub && <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--mc-text-4)' }}>{h.sub}</div>}
            </th>
          ))}
          {hasSpark && (
            <th style={{ ...th, textAlign: 'left', paddingLeft: 12 }}>
              TREND
              <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--mc-text-4)' }}>every quarter on file</div>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <th style={{ ...td, ...stick, fontWeight: 700, color: 'var(--mc-text-2)' }}>
              {r.label}
              {r.note && <span style={{ fontSize: 9, fontWeight: 600, color: 'var(--mc-text-4)' }}> {r.note}</span>}
            </th>
            {r.cells.map((c, j) => (
              <td key={j} style={{
                ...td, color: c.color || 'var(--mc-text-1)',
                ...(j === 0 ? { ...curCol, color: c.color || 'var(--mc-text-0)', fontWeight: 700 } : null),
              }}>
                {c.pill ? <Pill kind={c.pill}>{c.text}</Pill> : c.text}
              </td>
            ))}
            {hasSpark && (
              <td style={{ ...td, textAlign: 'left', paddingLeft: 12, verticalAlign: 'middle' }}>{r.spark ?? null}</td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── section 1 · results vs expectations ────────────────────────────────────
/**
 * The street bullet. Built only when there is a consensus AND something to pair
 * it with on a stated basis — the estimate is the street's ADJUSTED number, so
 * silently measuring a GAAP actual against it would be exactly the basis-mixing
 * the rest of this card refuses to do. When the engine has already computed a
 * surprise we use its pairing; otherwise we need `eps_adj`.
 */
export function streetBullet(r: UsRowX): React.ReactNode | null {
  const est = num(r.eps_estimate);
  // THE FIGURE THE GRADE WAS STRUCK ON, NOT THE HEADLINE BESIDE IT.
  //
  // This read `eps_adj` — the company's headline adjusted EPS — while the
  // percentage beside it came from the engine, which measures the surprise on
  // the CORE figure once a quantified one-off is removed. The two disagree by
  // the size of the one-off, and the sentence said so out loud: Advance Auto's
  // card read "Beat the $0.80 street EPS estimate by $0.23 (10%)" while its own
  // chip read "EPS miss 10%" — the $0.23 struck from the $1.03 headline, the
  // 10% struck from the $0.72 core, and the verdict taken from the wrong one.
  // A sentence whose two numbers cannot both be true is worse than no sentence.
  const core = num((r as any).eps_adj_ex_oneoff);
  const headline = num(r.eps_adj);
  const act = core ?? headline;
  const pct = num(r.eps_surprise_pct);
  if (est == null || (act == null && pct == null)) return null;
  // TWO BOOKS, NO SUBTRACTION. This bullet computes `act - est` itself rather
  // than reading the engine's surprise, so suppressing `eps_surprise_pct`
  // upstream was not enough to stop it: SentinelOne's card still read "Beat the
  // -$0.23 street EPS estimate (adjusted basis) by $0.31. Reported $0.08."
  // Every word of that is wrong — the −$0.23 is a GAAP-basis consensus, and the
  // real adjusted street number was about $0.07. When the engine says the
  // estimate is not on this actual's basis, the bullet states both figures and
  // the reason, and reaches no verdict.
  if (r.eps_basis_note) {
    // LEAD WITH THE REFUSAL, AND DO NOT REPEAT THE NUMBER THAT WAS REFUSED.
    //
    // This bullet used to open "No comparable street estimate: the consensus on
    // file is -$0.23, against a reported $0.08 — …", which puts the rejected
    // figure in the reader's eye first and then sets the actual beside it. That
    // is the same subtraction the engine refuses to do, performed by the
    // reader. The wording now states what is missing, states the one figure
    // this card stands behind (our own actual, on the basis it names), and ends
    // with the reason. The estimate itself is not printed anywhere on the card:
    // a number that may not be compared to anything on the page has no job on
    // the page.
    const m = (v: number): string => `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
    return (
      <Bul>
        No street comparison is possible for this quarter
        {act != null
          ? <>. The company reported <b style={{ color: 'var(--mc-text-0)' }}>{m(act)}</b> on its own adjusted basis</>
          : null}
        <span style={{ color: 'var(--mc-text-4)' }}> — {r.eps_basis_note}</span>
      </Bul>
    );
  }
  const d = act != null ? act - est : null;
  const verdict: 'beat' | 'missed' | 'in-line' =
    d != null
      ? (Math.abs(d) <= 0.005 ? 'in-line' : d > 0 ? 'beat' : 'missed')
      : (pct == null || Math.abs(pct) < 0.5 ? 'in-line' : pct > 0 ? 'beat' : 'missed');
  const basis = r.eps_basis ? String(r.eps_basis) : (act != null ? 'adjusted' : 'street');
  // Below a dime of estimate a percentage surprise is noise dressed as signal
  // (a two-cent beat on a $0.00 consensus reads as +5,888%), so it is stated in
  // cents only — the same rule the collapsed card's chip uses.
  const nearZero = Math.abs(est) < 0.1;
  const tail = d != null
    ? `$${Math.abs(d).toFixed(2)}${(!nearZero && pct != null) ? ` (${Math.abs(pct).toFixed(0)}%)` : ''}`
    : `${Math.abs(pct as number).toFixed(0)}%`;
  // The minus belongs OUTSIDE the currency symbol. A loss estimate written
  // "$-0.57" reads as a typo and, next to a guided range, produced the same
  // unreadable run of signs the range formatter was fixed for.
  const money = (v: number): string => `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
  return (
    <Bul>
      <V verdict={verdict} />
      {verdict === 'in-line' ? ' with' : ''} the {money(est)} street EPS estimate
      <span style={{ color: 'var(--mc-text-4)' }}> ({basis} basis)</span>
      {verdict === 'in-line' ? '.' : <> by <b style={{ color: 'var(--mc-text-0)' }}>{tail}</b>.</>}
      {act != null && (
        <span style={{ color: 'var(--mc-text-4)' }}>
          {' '}Reported {money(act)}
          {/* When the grade was struck on the core figure, the headline is
              still stated — it is the number the wires printed — but as the
              second fact in the sentence, never as the one being compared. */}
          {core != null && headline != null && Math.abs(core - headline) > 0.005
            ? <> on the core basis; the company headlined {money(headline)}.</>
            : '.'}
        </span>
      )}
    </Bul>
  );
}

/**
 * The engine's own sentence about a guide ("beat the midpoint of its own guide
 * by 3.3%"), printed verbatim with its first word — which is always the verdict
 * — lifted into colour. Highlighting the token inside the sentence is what the
 * write-ups we are competing with do, and it avoids the "Beat … beat" stutter
 * that a separate verdict chip in front of the same sentence produces.
 */
export function HiText({ text, verdict }: { text: string; verdict: 'beat' | 'missed' | 'in-line' | null }) {
  const i = text.indexOf(' ');
  const head = i > 0 ? text.slice(0, i) : text;
  const rest = i > 0 ? text.slice(i) : '';
  const c = verdict === 'beat' ? 'var(--mc-bullish)'
    : verdict === 'missed' ? 'var(--mc-bearish)' : IN_LINE_COLOR;
  return <><b style={{ color: c }}>{head}</b>{rest}</>;
}

const GUIDE_LABEL = (metric: string): string =>
  (GUIDE_METRIC_LABEL as Record<string, string>)[metric] || String(metric).replace(/_/g, ' ');
/** Lower-case a metric label for mid-sentence use, but never an acronym:
 *  "Revenue" → "revenue", "EPS" stays "EPS", "EBITDA" stays "EBITDA". */
const midSentence = (s: string): string => /^[A-Z][a-z]+(?: [a-z]+)*$/.test(s) ? s.toLowerCase() : s;

/** One "vs its own guide" bullet. `compare.text` is written by the engine
 *  ("beat the midpoint of its own guide by 3.3%") and is used verbatim — its
 *  first word is the verdict, so it is the token we highlight. */
export function guideBullets(items: GuidedItem[] | undefined | null, scope: string): React.ReactNode[] {
  if (!Array.isArray(items)) return [];
  const out: React.ReactNode[] = [];
  for (const g of items) {
    const txt = g?.compare?.text;
    if (!txt) continue;
    const basis = g.basis === 'adjusted' ? 'adj.' : g.basis === 'gaap' ? 'GAAP' : null;
    out.push(
      <Bul key={`${scope}-${g.metric}-${g.guided_on}`}>
        <b style={{ color: 'var(--mc-text-0)' }}>{GUIDE_LABEL(g.metric)}</b>
        {basis && <span style={{ color: 'var(--mc-text-4)' }}> ({basis})</span>}
        {g.guided_for_label ? <span style={{ color: 'var(--mc-text-4)' }}> · {g.guided_for_label}</span> : null}
        {' — '}<HiText text={txt} verdict={g.compare?.verdict ?? null} />
        {g.guide_low != null && g.guide_high != null && (
          <span style={{ color: 'var(--mc-text-4)' }}>
            {' '}(guided {fmtGuideRange({ low: g.guide_low, high: g.guide_high, unit: guideUnit(g.unit) })}
            {g.actual != null ? `, came in ${fmtGuideRange({ low: g.actual, high: g.actual, unit: guideUnit(g.unit) })}` : ''})
          </span>
        )}
      </Bul>,
    );
  }
  return out;
}

const guideUnit = (u: string | null | undefined): GuidanceFigure['unit'] =>
  u === 'pct' ? 'pct' : u === 'usd_share' ? 'usd_share' : 'usd';

// ── section 2 · guide vs expectations ──────────────────────────────────────
const DIRECTION_VERB: Record<GuideChange['direction'], string> = {
  raised: 'Raised', lowered: 'Lowered', reiterated: 'Reiterated',
  narrowed: 'Narrowed', widened: 'Widened',
};

export function guideChangeBullet(g: GuideChange, est: number | null): React.ReactNode {
  const verb = DIRECTION_VERB[g.direction] || 'Changed';
  const good = g.direction === 'raised' ? true : g.direction === 'lowered' ? false : null;
  const unit = guideUnit(g.unit);
  const period = g.period_label || 'the next period';
  const basis = g.basis === 'adjusted' ? 'adj. ' : g.basis === 'gaap' ? 'GAAP ' : '';
  const dp = num(g.delta_pct);
  const showDelta = dp != null && g.direction !== 'reiterated' && Math.abs(dp) >= 0.05;
  const mid = (num(g.new_low) != null && num(g.new_high) != null)
    ? ((g.new_low as number) + (g.new_high as number)) / 2 : null;
  // The verdict is decided by CONTAINMENT, not by the midpoint: a range that
  // brackets consensus is in line with the street, however its midpoint falls.
  // The midpoint gap is still printed for an out-of-range guide, because that
  // is the size of the surprise — but only off a positive consensus, since a
  // percentage gap measured against a zero or negative estimate is meaningless.
  const vs = guideVsStreet(g.new_low, g.new_high, est);
  const midDiff = (est != null && est > 0 && mid != null) ? ((mid - est) / est) * 100 : null;
  const vsStreet: React.ReactNode = est == null || vs == null ? null : (
    <span style={{ color: 'var(--mc-text-4)' }}>
      {' '}Street had {fmtGuideRange({ low: est, high: est, unit })} —{' '}
      <b style={{ color: vs.color }}>{vs.glyph} {vs.word}</b>
      {vs.stance === 'in-line'
        ? (num(g.new_low) !== num(g.new_high)
          ? ': the estimate sits inside the guided range.'
          : ': the guide and the estimate are the same number to within half a percent.')
        : midDiff != null
          ? <>, midpoint <b style={{ color: vs.color }}>{midDiff >= 0 ? '+' : '−'}{Math.abs(midDiff).toFixed(1)}%</b>{' '}
            {midDiff >= 0 ? 'above' : 'below'} it.</>
          : ' — a percentage gap off a non-positive estimate would be meaningless, so the two are shown side by side only.'}
    </span>
  );
  return (
    <Bul key={`${g.metric}-${g.period_label}-${g.direction}`}>
      <b style={{ color: good == null ? 'var(--mc-text-1)' : good ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{verb}</b>
      {' '}the <b style={{ color: 'var(--mc-text-0)' }}>{period} {basis}{midSentence(GUIDE_LABEL(g.metric))}</b> guide
      {showDelta ? <> by <b style={{ color: 'var(--mc-text-0)' }}>{Math.abs(dp as number).toFixed(1)}%</b></> : null}
      {num(g.new_low) != null && num(g.new_high) != null && (
        <> to <b style={{ color: 'var(--mc-text-0)' }}>{fmtGuideRange({ low: g.new_low, high: g.new_high, unit })}</b></>
      )}
      {/* "…to $21%–22% from $21%–22%" is noise on a reiteration; the prior
          range only earns its space when it actually differs. */}
      {num(g.prev_low) != null && num(g.prev_high) != null
        && !(g.prev_low === g.new_low && g.prev_high === g.new_high) && (
        <span style={{ color: 'var(--mc-text-4)' }}> from {fmtGuideRange({ low: g.prev_low, high: g.prev_high, unit })}</span>
      )}
      .{vsStreet}
    </Bul>
  );
}

/** The street's number for the period/metric a guide change refers to, taken
 *  from the guidance-figure list the engine already matched. Basis must agree
 *  when both sides state one — an adjusted guide is not measured against a GAAP
 *  consensus. */
export function estFor(figs: Array<GuidanceFigure & { est?: number | null }> | null | undefined, g: GuideChange): number | null {
  if (!Array.isArray(figs)) return null;
  const hit = figs.find((f) =>
    f && f.metric === g.metric && f.period_label === g.period_label
    && (g.basis == null || f.basis == null || f.basis === g.basis));
  return hit ? num(hit.est) : null;
}

/**
 * The one honest line that goes where the guidance block would be.
 *
 * Affirm publishes its outlook only inside a shareholder letter filed as a
 * stack of JPEGs — there is no text in it to find — and the card used to show
 * exactly what a company that gave no outlook at all shows: nothing. The reader
 * cannot tell those apart, and they are opposite facts.
 */
export function guidanceAbsentLine(r: UsRowX): React.ReactNode {
  const url = r.guidance_absent_doc_url || null;
  const label = r.guidance_absent_doc_label || 'document';
  switch (r.guidance_absent_reason) {
    case 'unreadable-format':
      return (
        <>
          No outlook shown here because the company published it in a format this engine cannot read — its{' '}
          <b>{label}</b> carries no extractable text (it is filed as images, or as a PDF). The outlook may well be
          in it; open it and read it yourself.
          {url && <> · <a href={url} target="_blank" rel="noreferrer" style={{ color: 'var(--mc-cyan)', textDecoration: 'none' }}>open the {label} ↗</a></>}
        </>
      );
    case 'none-given':
      return <>The release was readable and states no forward-looking figures: <b>the company gave no outlook</b>.</>;
    case 'release-unavailable':
      return <>The earnings release could not be retrieved from EDGAR, so nothing can be said about an outlook either way.</>;
    default:
      return null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// SHOWING THE QUADRANT'S WORK
//
// The badge is a claim. This is the arithmetic behind it: every component that
// actually contributed, the points it earned and the points that were on offer,
// in two columns so the two axes are never read as one score. A component the
// filing did not support is not listed at all — the score is the points earned
// as a share of the points ASSESSABLE (see `quadrantScore`), so listing a
// missing component as "0 of 30" would misdescribe both the number and the
// company. The denominators shown are therefore the real ones.
// ═══════════════════════════════════════════════════════════════════════════

type QPart = { label: string; points: number; of: number };

function QuadrantColumn({ title, note, parts, score, color }: {
  title: string; note: string; parts: QPart[]; score: number | null; color: string;
}) {
  const of = parts.reduce((s, p) => s + p.of, 0);
  const got = parts.reduce((s, p) => s + p.points, 0);
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 4 }}>
        <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.4, color: 'var(--mc-text-3)' }}>{title}</span>
        {score == null && <b style={{ fontSize: 15, color }}>—</b>}
      </div>
      <div style={{ fontSize: 9.5, color: 'var(--mc-text-4)', lineHeight: 1.45, marginBottom: 5 }}>{note}</div>
      {parts.length === 0 ? (
        <Quiet>
          The filing supported none of this axis&apos;s components, so it was not scored and the row
          leans on the other axis.
        </Quiet>
      ) : (
        <>
          {parts.map((p, i) => {
            const frac = p.of > 0 ? Math.max(0, Math.min(1, p.points / p.of)) : 0;
            return (
              <div key={`${p.label}-${i}`} style={{
                display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 44px 52px',
                gap: 6, alignItems: 'center', fontSize: 10.5, lineHeight: 1.7, minWidth: 0,
              }}>
                <span style={{ color: 'var(--mc-text-2)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {p.label}
                </span>
                <span style={{ height: 4, borderRadius: 2, backgroundColor: 'var(--mc-bg-4)', overflow: 'hidden' }}>
                  <span style={{ display: 'block', height: '100%', width: `${frac * 100}%`, backgroundColor: color }} />
                </span>
                <span style={{
                  textAlign: 'right', color: 'var(--mc-text-3)', fontVariantNumeric: 'tabular-nums', fontSize: 10,
                }}>
                  <b style={{ color: 'var(--mc-text-1)' }}>{p.points}</b> of {p.of}
                </span>
              </div>
            );
          })}
          <div style={{
            display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 44px 52px', gap: 6,
            fontSize: 10, marginTop: 4, paddingTop: 4, borderTop: '1px solid var(--mc-bg-4)',
            color: 'var(--mc-text-3)', fontWeight: 700,
          }}>
            <span>assessable total</span><span />
            <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              <b style={{ color }}>{Math.round(got * 10) / 10}</b> of {of}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

export function QuadrantBlock({ r }: { r: UsRowX }) {
  const q = r.quadrant as EarningsQuadrant | undefined | null;
  if (!q || !QUADRANT_META[q]) return null;
  const m = QUADRANT_META[q];
  const parts = r.quadrant_parts || null;
  const qp: QPart[] = Array.isArray(parts?.quality) ? parts!.quality : [];
  const ip: QPart[] = Array.isArray(parts?.inflection) ? parts!.inflection : [];
  return (
    <>
      <PanelH note="what the business IS, against what it is BECOMING — two scores, never averaged">
        QUALITY × INFLECTION
      </PanelH>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 7 }}>
        <span style={{ fontSize: 13, fontWeight: 800, color: m.color }}>{m.icon} {q}</span>
        <span style={{ fontSize: 10.5, color: 'var(--mc-text-4)', lineHeight: 1.5, flex: 1, minWidth: 160 }}>
          {m.tagline}
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
        <QuadrantColumn title="QUALITY" score={num(r.quality_score)} parts={qp} color="#22D3EE"
          note="Return on capital, cash conversion, the LEVEL of margin, whether it makes money at all." />
        <QuadrantColumn title="INFLECTION" score={num(r.inflection_score)} parts={ip} color="#8B5CF6"
          note="Growth, the CHANGE in margin, the direction of the guide, distance travelled toward profit." />
      </div>
      <div style={{ fontSize: 9.5, color: 'var(--mc-text-4)', marginTop: 6, lineHeight: 1.5 }}>
        Each score is the points earned as a share of the points that were <b>assessable</b>, so a filing with no
        cash-flow statement is judged on what it did report rather than penalised for the gap. A component the
        filing did not support is not listed and is not counted in either total. The quadrant never promotes the
        tier above.
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// ACTUAL → GUIDED → IMPLIED
//
// The owner's concern, verbatim: "'Path to profitability' ≠ profitability.
// Management saying H2 EBITDA positive and >30% gross margin is forward
// evidence, not current financial quality." The panel used to let a guided
// figure and a reported figure sit at the same visual weight, which lets a
// management target read as an achievement. The three are now separated by an
// explicit band each, in that order, and each band states what KIND of number
// is inside it before the first number appears.
//
//   ACTUAL   what the filing reports.        Full weight, cyan, the default.
//   GUIDED   what management SAYS will       Amber, dashed rule, attributed to
//            happen.                         a named source and a stated date.
//   IMPLIED  what the guide implies          Violet, dotted rule; every figure
//            arithmetically IF it is met.    is derived on-screen from numbers
//                                            already on this row.
// ═══════════════════════════════════════════════════════════════════════════

const BAND_STYLE: Record<'actual' | 'guided' | 'implied', {
  color: string; border: string; kicker: string; blurb: string;
}> = {
  actual: {
    color: 'var(--mc-cyan)', border: 'solid', kicker: 'ACTUAL',
    blurb: 'What the filing reports — figures the company has already delivered and filed.',
  },
  guided: {
    color: '#F59E0B', border: 'dashed', kicker: 'GUIDED',
    blurb: 'What MANAGEMENT SAYS WILL HAPPEN. A statement of intent, not a result — '
      + 'nothing below has been earned yet.',
  },
  implied: {
    color: '#8B5CF6', border: 'dotted', kicker: 'IMPLIED',
    blurb: 'What the guide above implies ARITHMETICALLY if it is met exactly. '
      + 'Consequences of management’s own numbers, not a forecast of ours.',
  },
};

/**
 * A band header. Deliberately heavier than a `PanelH`: the whole point is that a
 * reader scrolling the panel cannot cross from a reported number into a promised
 * one without passing a rule that says so.
 */
export function Band({ kind, source }: {
  kind: 'actual' | 'guided' | 'implied';
  /** Who said it and when — required by GUIDED, so a management statement is
   *  never anonymous. Rendered only when the row actually carries it. */
  source?: React.ReactNode;
}) {
  const b = BAND_STYLE[kind];
  return (
    <div style={{
      margin: '16px 0 8px', paddingLeft: 9,
      borderLeft: `3px ${b.border} ${b.color}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <span style={{
          fontSize: 10.5, fontWeight: 800, letterSpacing: 1.1, color: b.color,
        }}>{b.kicker}</span>
        <span style={{ fontSize: 10, color: 'var(--mc-text-3)', lineHeight: 1.5, flex: 1, minWidth: 180 }}>
          {b.blurb}
        </span>
      </div>
      {source && (
        <div style={{ fontSize: 10, color: 'var(--mc-text-4)', lineHeight: 1.5, marginTop: 3 }}>{source}</div>
      )}
    </div>
  );
}

// ── the implied arithmetic ─────────────────────────────────────────────────
//
// EVERY figure below is computed from data already on the row: a guided range
// from `guidance_figures`, and reported quarters from `series`. Nothing is
// modelled, extrapolated or assumed. Where the guide does not support a
// calculation — no full-year revenue guide, a fiscal quarter we cannot place,
// a prior-year base that is zero or negative, a series with a gap in it — the
// item is simply absent. That is the whole discipline of this section: an
// implied number we cannot derive is not shown, ever.

type Fig = GuideFig;

/** The midpoint of a guided range, or the single value of a one-sided guide. */
function figMid(f: Fig): number | null {
  const lo = num(f.low), hi = num(f.high);
  if (lo != null && hi != null) return (lo + hi) / 2;
  return lo ?? hi;
}

/** Guidance figures are stated in ABSOLUTE dollars; `series` is in $M. */
const usdToM = (v: number): number => v / 1e6;

/** The fiscal quarter number a label like "Q3 FY26" states, or null. A label
 *  that does not name a quarter cannot be placed on the calendar, and every
 *  calculation that needs the position is skipped rather than guessed. */
function fiscalQnum(label: string | null | undefined): number | null {
  const m = /\bQ([1-4])\b/i.exec(String(label ?? ''));
  return m ? Number(m[1]) : null;
}
/** The fiscal-year token of a label ("FY26" → "26", "Q3 FY26" → "26"). Used
 *  ONLY to check that a full-year guide is for the same year as the reported
 *  quarter — never to derive a calendar. */
function fiscalYtoken(label: string | null | undefined): string | null {
  const m = /\b(?:FY|CY)\s?['’]?(\d{2,4})\b/i.exec(String(label ?? ''));
  return m ? m[1].slice(-2) : null;
}

/**
 * Consecutive reported quarters walking BACK from the newest, matched by DATE.
 *
 * Index arithmetic alone would be wrong: filers skip periods, and "four back in
 * the array" is only sometimes a year. The chain stops the moment the next step
 * cannot be matched within tolerance, so a filer with a hole in its history
 * yields a SHORT chain and the calculations that needed the missing quarter are
 * skipped — never silently computed off the wrong period.
 */
export function quarterChain(ends: string[], want: number): number[] {
  const out: number[] = [];
  let i = ends.length - 1;
  while (i >= 0 && out.length < want) {
    out.push(i);
    if (out.length >= want) break;
    const p = backFrom(ends, i, 91, 30);
    if (p == null) break;
    i = p;
  }
  return out;
}

/** Sum of a series across the given indices — null if ANY of them is missing,
 *  because a partial sum compared against a whole-year guide is a lie. */
function sumAt(arr: unknown, idxs: number[]): number | null {
  let t = 0;
  for (const i of idxs) {
    const v = at(arr, i);
    if (v == null) return null;
    t += v;
  }
  return t;
}

export interface ImpliedItem {
  key: string;
  label: string;
  value: string;
  color?: string;
  /** The derivation, in words, naming both sides of the arithmetic. */
  note: React.ReactNode;
}

/**
 * Everything the guide implies that this row's own numbers can actually
 * establish. Returns [] when the guide supports nothing — the caller renders
 * no section at all in that case.
 */
export function impliedFromGuide(r: UsRowX): ImpliedItem[] {
  const figs: Fig[] = Array.isArray(r.guidance_figures) ? r.guidance_figures : [];
  if (!figs.length) return [];
  const s = normSeries(r.series);
  const out: ImpliedItem[] = [];
  const pct = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;
  const dirColor = (v: number) => v >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)';

  // The chain of reported quarters behind the guide. Eight is what the
  // rest-of-year comparison needs at most; a shorter chain simply disables the
  // items that would have used its tail.
  const chain = s ? quarterChain(s.ends, 8) : [];
  const revM = (i: number) => (s ? at(s.revenue, i) : null);

  const curQ = fiscalQnum(r.quarter);
  const curY = fiscalYtoken(r.quarter);

  // ── 1 · the NEXT quarter's guide against the quarter it will be compared to
  // Only when the guided quarter is provably the one AFTER the reported one:
  // the fiscal quarter numbers must be adjacent modulo four. Otherwise we do
  // not know which reported quarter is its year-ago base.
  // A REVENUE GUIDE IS NOT ALWAYS A DOLLAR FIGURE. Plenty of filers guide the
  // GROWTH RATE instead ("revenue growth of 34% to 37%"), which the extractor
  // correctly tags as metric `revenue` with unit `pct`. Dividing that 34 into a
  // dollar base would produce a number with no meaning at all, so every revenue
  // figure used below the line must state `usd` — a percentage guide simply
  // yields no implied figure, which is the honest outcome: the growth rate IS
  // the guide, and there is nothing left to imply from it.
  const qRev = figs.find((f) => f.metric === 'revenue' && f.unit === 'usd'
    && f.period === 'quarter' && figMid(f) != null);
  if (qRev && curQ != null && chain.length >= 4) {
    const gq = fiscalQnum(qRev.period_label);
    if (gq != null && ((gq - curQ + 4) % 4) === 1) {
      // Guided Q(n+1); its year-ago comparable is Q(n−3) = the fourth link back.
      const base = revM(chain[3]);
      const mid = usdToM(figMid(qRev) as number);
      if (base != null && base > 0) {
        const g = (mid / base - 1) * 100;
        out.push({
          key: 'q-rev-growth',
          label: `Implied ${qRev.period_label} revenue growth`,
          value: pct(g), color: dirColor(g),
          note: <>Guide midpoint <b>{fmtUsdCell(mid)}</b> against <b>{fmtUsdCell(base)}</b> reported in the
            year-ago quarter ({s!.ends[chain[3]]}).</>,
        });
      }
    }
  }

  // ── 2 · the full-year revenue guide against the last twelve months ACTUAL
  // Stated against the trailing twelve months rather than against "last fiscal
  // year", because the trailing twelve months is a period we can build from the
  // filings themselves — no fiscal calendar has to be assumed for it.
  const yRev = figs.find((f) => f.metric === 'revenue' && f.unit === 'usd'
    && f.period === 'year' && figMid(f) != null);
  const ttm = chain.length >= 4 && s ? sumAt(s.revenue, chain.slice(0, 4)) : null;
  if (yRev && ttm != null && ttm > 0) {
    const mid = usdToM(figMid(yRev) as number);
    const g = (mid / ttm - 1) * 100;
    out.push({
      key: 'fy-rev-vs-ttm',
      label: `Implied ${yRev.period_label} revenue vs. the last twelve months`,
      value: pct(g), color: dirColor(g),
      note: <>Guide midpoint <b>{fmtUsdCell(mid)}</b> against <b>{fmtUsdCell(ttm)}</b> of revenue actually
        reported over the four quarters to {s!.ends[chain[0]]}.</>,
    });
  }

  // ── 3 · what the full-year guide leaves for the REST of the year
  // The single most load-bearing implied figure there is: a company two
  // quarters into its year has already banked part of the guide, and what is
  // left is the part still to be earned. Requires the guide to be for the SAME
  // fiscal year the reported quarter belongs to (otherwise the year-to-date sum
  // is not a component of it) and a chain long enough to build both sides.
  if (yRev && curQ != null && curQ < 4 && s
    && curY != null && fiscalYtoken(yRev.period_label) === curY
    && chain.length >= Math.max(curQ, 4)) {
    const ytd = sumAt(s.revenue, chain.slice(0, curQ));
    const mid = usdToM(figMid(yRev) as number);
    // The same quarters of the PRIOR year: Q(n+1)…Q4 of last year are links
    // curQ…3 of the chain, because link curQ is last year's Q4.
    const priorRest = sumAt(s.revenue, chain.slice(curQ, 4));
    if (ytd != null) {
      const rest = mid - ytd;
      const g = (priorRest != null && priorRest > 0) ? (rest / priorRest - 1) * 100 : null;
      out.push({
        key: 'fy-rest',
        label: `Implied revenue still to come in ${yRev.period_label}`,
        value: fmtUsdCell(rest), color: rest < 0 ? 'var(--mc-bearish)' : undefined,
        note: <>Guide midpoint <b>{fmtUsdCell(mid)}</b> less <b>{fmtUsdCell(ytd)}</b> already reported in
          Q1–Q{curQ}{g != null && <> — <b style={{ color: dirColor(g) }}>{pct(g)}</b> against
          the <b>{fmtUsdCell(priorRest as number)}</b> those same quarters produced a year ago</>}.</>,
      });
      // ── 3b · the exit run-rate, but ONLY when a single quarter is left.
      // With two or more quarters outstanding, annualising the remainder is a
      // guess about how it splits between them — so it is not offered.
      if (curQ === 3 && rest > 0) {
        out.push({
          key: 'exit-runrate',
          label: 'Implied exit run-rate',
          value: `${fmtUsdCell(rest * 4)}/yr`,
          note: <>The one quarter the guide leaves, <b>{fmtUsdCell(rest)}</b>, at an annual rate. A
            consequence of the guide being met exactly — not a forecast, and not a claim about next year.</>,
        });
      }
    }
  }

  // ── 4 · margins the guide implies, by pairing two guided lines
  // Only the SAME period and the SAME basis: an adjusted EBITDA guide over a
  // GAAP revenue guide is not a margin anybody reports.
  const MARGIN_OF: Array<[GuidanceFigure['metric'], string]> = [
    ['operating_income', 'operating margin'], ['ebitda', 'EBITDA margin'],
    ['net_income', 'net margin'], ['free_cash_flow', 'free-cash-flow margin'],
  ];
  for (const [metric, name] of MARGIN_OF) {
    for (const inc of figs) {
      if (inc.metric !== metric) continue;
      const im = figMid(inc);
      if (im == null || inc.unit !== 'usd') continue;
      const rev = figs.find((f) => f.metric === 'revenue' && f.unit === 'usd'
        && f.period_label === inc.period_label && f.basis === inc.basis && figMid(f) != null);
      if (!rev) continue;
      const rm = figMid(rev) as number;
      if (!(rm > 0)) continue;
      const marg = (im / rm) * 100;
      const basisWord = inc.basis === 'adjusted' ? 'adjusted ' : '';
      out.push({
        key: `margin-${metric}-${inc.period_label}`,
        label: `Implied ${inc.period_label} ${basisWord}${name}`,
        value: `${marg.toFixed(1)}%`, color: marg >= 0 ? undefined : 'var(--mc-bearish)',
        note: <>The guided {basisWord}{midSentence(GUIDE_LABEL(metric))} midpoint
          {' '}<b>{fmtUsdCell(usdToM(im))}</b> over the guided revenue midpoint
          {' '}<b>{fmtUsdCell(usdToM(rm))}</b> for the same period.</>,
      });
      break;                                    // one implied margin per metric
    }
  }

  // ── 5 · what the EPS guide implies against the quarter it will be compared to
  // Refused outright when the engine has said the two periods are not on the
  // same share count — an EPS growth rate across a split it could not size is
  // exactly the number `eps_compare_blocked` exists to suppress.
  const qEps = figs.find((f) => f.metric === 'eps' && f.period === 'quarter'
    && f.unit === 'usd_share' && figMid(f) != null);
  if (qEps && curQ != null && chain.length >= 4 && s && !(r as any).eps_compare_blocked) {
    const gq = fiscalQnum(qEps.period_label);
    const base = at(s.eps, chain[3]);
    if (gq != null && ((gq - curQ + 4) % 4) === 1 && base != null && base > 0) {
      const mid = figMid(qEps) as number;
      const g = (mid / base - 1) * 100;
      out.push({
        key: 'q-eps-growth',
        label: `Implied ${qEps.period_label} ${qEps.basis === 'adjusted' ? 'adj. ' : ''}EPS growth`,
        value: pct(g), color: dirColor(g),
        note: <>Guide midpoint <b>${mid.toFixed(2)}</b> against <b>${base.toFixed(2)}</b> reported in the
          year-ago quarter ({s.ends[chain[3]]}).</>,
      });
    }
  }

  return out;
}

export function ImpliedBlock({ items }: { items: ImpliedItem[] }) {
  if (!items.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {items.map((it) => (
        <div key={it.key} style={{
          borderRadius: 6, border: '1px dotted color-mix(in srgb, #8B5CF6 55%, transparent)',
          backgroundColor: 'var(--mc-bg-1)', padding: '6px 9px', minWidth: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--mc-text-3)' }}>{it.label}</span>
            <b style={{ fontSize: 14, color: it.color || 'var(--mc-text-0)', fontVariantNumeric: 'tabular-nums' }}>
              {it.value}
            </b>
            <span style={{
              fontSize: 8.5, fontWeight: 800, letterSpacing: 0.4, padding: '1px 5px', borderRadius: 3,
              color: '#8B5CF6', backgroundColor: 'color-mix(in srgb, #8B5CF6 14%, transparent)',
            }}>IF THE GUIDE IS MET</span>
          </div>
          <div style={{ fontSize: 10, color: 'var(--mc-text-4)', lineHeight: 1.5, marginTop: 2 }}>{it.note}</div>
        </div>
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
export function DetailPanel({ r }: { r: UsRowX }) {
  const s = normSeries(r.series);
  const cols = s ? buildCols(s, r.quarter) : null;
  const ctx = (r.context || null) as UsContext | null;
  const vg = (r.vs_guide || null) as VsGuide | null;
  const changes: GuideChange[] = Array.isArray(r.guide_change) ? r.guide_change : [];
  const figs = Array.isArray(r.guidance_figures) ? r.guidance_figures : [];
  const metrics: KeyMetric[] = (Array.isArray(r.key_metrics) ? r.key_metrics : [])
    .filter((m) => m && Number.isFinite(m.value));
  const snippets: string[] = Array.isArray(r.guidance_snippets) ? r.guidance_snippets : [];
  const tags = (r.tags_used || null) as Record<string, string | null> | null;
  // Which quarter of the fiscal year this is decides whether the cash figures
  // were stated or subtracted — the filing's cash-flow statement is cumulative
  // from the year's start, so only Q1 is itself.
  const fqNum = (() => {
    const m = /\bQ([1-4])\b/.exec(String((r as any).fiscal_label || ''));
    return m ? Number(m[1]) : null;
  })();
  const cashIsDerived = fqNum != null && fqNum !== 1;
  const cashDerivedHow = fqNum === 4
    ? 'the full year less its first three quarters'
    : 'year-to-date less the prior quarter';

  // ── the display columns. A period we could not match by date is not shown at
  // all, rather than shown as a column of dashes.
  const displayCols = cols ? [cols.cur, cols.prev, cols.yr, cols.yr3].filter(Boolean) as PanelCol[] : [];
  const head = displayCols.map((c) => ({ label: c.label, sub: c.sub }));
  const growthHead: Array<{ label: string; sub?: string }> = [];
  if (cols?.prev) growthHead.push({ label: 'QoQ' });
  if (cols?.yr) growthHead.push({ label: 'YoY' });
  if (cols?.yr3) growthHead.push({ label: '3-YR CAGR' });

  const seriesRow = (label: string, arr: unknown, note?: string): TableRow | null => {
    if (!s || !cols) return null;
    const vals = displayCols.map((c) => at(arr, c.idx));
    if (vals.every((v) => v == null)) return null;         // no row of dashes
    const cur = at(arr, cols.cur.idx);
    const cells: Cell[] = vals.map(usdCell);
    if (cols.prev) cells.push(growthCell(cur, at(arr, cols.prev.idx)));
    if (cols.yr) cells.push(growthCell(cur, at(arr, cols.yr.idx)));
    if (cols.yr3) cells.push(cagrCell(cur, at(arr, cols.yr3.idx), cols.yr3GapDays));
    // The whole series behind the four columns, so the shape of the last three
    // years is visible at a glance instead of having to be reconstructed from
    // three growth rates.
    const full = Array.isArray(arr) ? (arr as Array<number | null>).map(num) : [];
    return { label, note, cells, spark: full.length >= 3 ? <Spark values={full} /> : undefined };
  };

  const resultRows: TableRow[] = [];
  if (s && cols) {
    for (const [label, arr] of [
      ['Revenue', s.revenue], ['Gross profit', s.gross_profit],
      ['Operating income', s.operating_income], ['Net income', s.net_income],
      ['Free cash flow', s.fcf],
    ] as Array<[string, unknown]>) {
      const row = seriesRow(label, arr, 'GAAP');
      if (row) resultRows.push(row);
    }
    // Press-release operating metrics that carry a genuinely comparable figure
    // — a dollar value AND the YoY the company itself stated. There is no
    // quarterly history behind them (they exist only in the release), so the
    // periods we cannot fill stay empty and the row says where it came from.
    for (const m of metrics) {
      if (resultRows.length >= 9) break;
      if (!m || m.unit !== 'usd' || num(m.yoy_pct) == null || !Number.isFinite(m.value)) continue;
      if (m.id === 'free_cash_flow' && resultRows.some((x) => x.label === 'Free cash flow')) continue;
      const cells: Cell[] = displayCols.map((c, i) => i === 0 ? { text: fmtKeyMetric(m) } : DASH);
      if (cols.prev) cells.push(DASH);
      if (cols.yr) {
        const y = num(m.yoy_pct) as number;
        cells.push({ text: signedPct(y), pill: y >= 0 ? 'up' : 'down' });
      }
      if (cols.yr3) cells.push(DASH);
      resultRows.push({ label: m.label || KEY_METRIC_LABEL[m.id] || m.id, note: 'rel.', cells });
    }
  }

  // ── margins. Each is a % of the same period's revenue; the deltas are basis
  // points, because a margin move is a percentage-POINT move and calling it "%"
  // is a different (and wrong) number.
  const marginRows: TableRow[] = [];
  if (s && cols) {
    const revAt = (i: number) => at(s.revenue, i);
    const mk = (label: string, arr: unknown): TableRow | null => {
      const vals = displayCols.map((c) => marginPct(at(arr, c.idx), revAt(c.idx)));
      if (vals.every((v) => v == null)) return null;
      const cur = marginPct(at(arr, cols.cur.idx), revAt(cols.cur.idx));
      const cells: Cell[] = vals.map(pctCell);
      if (cols.prev) cells.push(bpsCell(cur, marginPct(at(arr, cols.prev.idx), revAt(cols.prev.idx))));
      if (cols.yr) cells.push(bpsCell(cur, marginPct(at(arr, cols.yr.idx), revAt(cols.yr.idx))));
      if (cols.yr3) cells.push(bpsCell(cur, marginPct(at(arr, cols.yr3.idx), revAt(cols.yr3.idx))));
      // A margin is a level, so its trend is a line, not bars — and it is drawn
      // over every quarter on file so "expanding" or "rolling over" is visible
      // rather than inferred from three basis-point deltas.
      const full = (s.ends || []).map((_, i) => marginPct(at(arr, i), revAt(i)));
      return { label, cells, spark: full.filter((v) => v != null).length >= 3 ? <SparkLine values={full} /> : undefined };
    };
    for (const [label, arr] of [
      ['Gross margin', s.gross_profit], ['Operating margin', s.operating_income],
      ['Net margin', s.net_income], ['FCF margin', s.fcf],
    ] as Array<[string, unknown]>) {
      const row = mk(label, arr);
      if (row) marginRows.push(row);
    }
  }

  // ── 3-yr revenue CAGR, and the same figure one and two quarters ago. The
  // trend in the CAGR is the thing worth reading; a single CAGR is not.
  const cagrTrend = (() => {
    if (!s || !cols) return null;
    const val = (idx: number): number | null => {
      const j = backFrom(s.ends, idx, 1095, 60);
      if (j == null) return null;
      const a = at(s.revenue, idx), b = at(s.revenue, j);
      if (a == null || b == null || a <= 0 || b <= 0) return null;
      const p = (Math.pow(a / b, 1 / 3) - 1) * 100;
      return Number.isFinite(p) ? p : null;
    };
    const now = val(cols.cur.idx);
    if (now == null) return null;
    const pIdx = cols.prev?.idx ?? null;
    const p1 = pIdx != null ? val(pIdx) : null;
    const p2Idx = pIdx != null ? backFrom(s.ends, pIdx, 91, 30) : null;
    const p2 = p2Idx != null ? val(p2Idx) : null;
    return { now, p1, p2 };
  })();

  // ── stock comp as a share of revenue and of free cash flow. Both only off a
  // positive base: SBC "as 210% of a negative FCF" is not a quality signal, it
  // is a sign error.
  const sbc = ctx ? num(ctx.sbc_musd) : null;
  const revNow = num(r.revenue_curr_musd) ?? (s && cols ? at(s.revenue, cols.cur.idx) : null);
  const fcfNow = (s && cols ? at(s.fcf, cols.cur.idx) : null) ?? num(r.fcf_curr_musd);
  const sbcOfRev = (sbc != null && revNow != null && revNow > 0) ? (sbc / revNow) * 100 : null;
  const sbcOfFcf = (sbc != null && fcfNow != null && fcfNow > 0) ? (sbc / fcfNow) * 100 : null;

  const quarterGuideBullets = guideBullets(vg?.for_quarter, 'quarter');
  const yearGuideBullets = guideBullets(vg?.for_year, 'year');
  const street = streetBullet(r);
  const hasResultsVs = !!street || quarterGuideBullets.length > 0 || yearGuideBullets.length > 0;

  const ctxBullets: React.ReactNode[] = [];
  // A PRELIM print's balance sheet is not on EDGAR yet, so what we hold is the
  // PREVIOUS quarter's. Saying so once, at the top, is the difference between
  // a stale number and a dated one.
  const ctxStale = (() => {
    if (!ctx?.as_of || !r.period_end) return false;
    const a = Date.parse(ctx.as_of + 'T00:00:00Z'), b = Date.parse(r.period_end + 'T00:00:00Z');
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) > 20 * 86_400_000;
  })();
  // The flow lines (stock comp, buybacks, dividends, share count) can come from
  // a different period than the balance sheet: on a PRELIM row whose balance
  // sheet was read out of the release, the release's cash-flow statement is
  // year-to-date and usually cannot be de-cumulated, so those stay on the
  // previous quarter's XBRL. Saying so once is the difference between a dated
  // number and a stale one.
  const flowsStale = !!(ctx?.flows_as_of && ctx.as_of && ctx.flows_as_of !== ctx.as_of);
  if (ctx) {
    if (ctxStale) ctxBullets.push(
      <Bul key="stale"><span style={{ color: 'var(--mc-text-3)' }}>
        Balance sheet and capital returns below are the <b>previous</b> quarter&apos;s, at {ctx.as_of} — this
        quarter&apos;s reach EDGAR with the 10-Q.
      </span></Bul>,
    );
    if (!ctxStale && ctx.source === 'release') ctxBullets.push(
      <Bul key="relbs"><span style={{ color: 'var(--mc-text-3)' }}>
        Balance sheet below is <b>this</b> quarter&apos;s, at {ctx.as_of}, read from the condensed balance sheet in
        the earnings release — every line checked against the release&apos;s own prior-period column, which is
        already on EDGAR.
        {flowsStale && <> Capital returns and the share count are still the previous quarter&apos;s, at {ctx.flows_as_of}:
          the release&apos;s cash-flow statement is year-to-date and cannot be split into the quarter.</>}
      </span></Bul>,
    );
    const cash = num(ctx.cash_musd), debt = num(ctx.debt_musd);
    if (cash != null) {
      ctxBullets.push(
        <Bul key="cash">
          <b style={{ color: 'var(--mc-text-0)' }}>{fmtUsd(cash)}</b> in cash
          {ctx.cash_incl_st_inv ? ' & equivalents, incl. short-term investments' : ' & equivalents'}
          {debt != null && <> against <b style={{ color: 'var(--mc-text-0)' }}>{fmtUsd(debt)}</b> of total debt —{' '}
            <b style={{ color: cash - debt >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>
              {fmtUsd(Math.abs(cash - debt))} net {cash - debt >= 0 ? 'cash' : 'debt'}
            </b></>}
          .{ctx.as_of && <span style={{ color: 'var(--mc-text-4)' }}> Balance sheet at {ctx.as_of}.</span>}
        </Bul>,
      );
    } else if (debt != null) {
      ctxBullets.push(<Bul key="debt"><b style={{ color: 'var(--mc-text-0)' }}>{fmtUsd(debt)}</b> of total debt; no cash line tagged.</Bul>);
    }
    // A zero is not a capital return. "Bought back $0K of stock" is the filer
    // tagging the line at nil, not news; the bullet is dropped instead.
    const bbRaw = num(ctx.buyback_musd), dvRaw = num(ctx.dividends_musd);
    const bb = bbRaw != null && bbRaw > 0 ? bbRaw : null;
    const dv = dvRaw != null && dvRaw > 0 ? dvRaw : null;
    if (bb != null || dv != null) {
      ctxBullets.push(
        <Bul key="return">
          {bb != null && <>Bought back <b style={{ color: 'var(--mc-text-0)' }}>{fmtUsd(bb)}</b> of stock</>}
          {bb != null && dv != null ? ' and ' : ''}
          {dv != null && <>{bb == null ? 'Paid ' : 'paid '}<b style={{ color: 'var(--mc-text-0)' }}>{fmtUsd(dv)}</b> in dividends</>}
          {' '}this quarter.
        </Bul>,
      );
    }
    if (sbc != null) {
      ctxBullets.push(
        <Bul key="sbc">
          Paid out <b style={{ color: 'var(--mc-text-0)' }}>{fmtUsd(sbc)}</b> in stock comp
          {sbcOfRev != null && <> — <b style={{ color: 'var(--mc-text-0)' }}>{sbcOfRev.toFixed(1)}%</b> of revenue</>}
          {sbcOfFcf != null
            ? <> and <b style={{ color: sbcOfFcf > 100 ? 'var(--mc-bearish)' : 'var(--mc-text-0)' }}>{sbcOfFcf.toFixed(0)}%</b> of free cash flow</>
            : (sbc != null && fcfNow != null && fcfNow <= 0
              ? <span style={{ color: 'var(--mc-text-4)' }}> (share of free cash flow n/m — FCF was not positive)</span>
              : null)}
          .
        </Bul>,
      );
    }
    // Free cash flow PER SHARE. The headline figure can rise while the owner's
    // claim on it falls, because the share count rose faster — which is the
    // whole point of tracking dilution beside stock comp.
    const fcfPs = (fcfNow != null && num(ctx.diluted_shares_m) != null && (ctx.diluted_shares_m as number) > 0)
      ? fcfNow / (ctx.diluted_shares_m as number) : null;
    if (fcfPs != null) {
      ctxBullets.push(
        <Bul key="fcfps">
          Free cash flow of <b style={{ color: fcfPs >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>
            ${Math.abs(fcfPs).toFixed(2)}</b> per diluted share this quarter
          {num(ctx.diluted_shares_yoy_pct) != null && (ctx.diluted_shares_yoy_pct as number) > 0.5
            ? <span style={{ color: 'var(--mc-text-4)' }}> — on a share count {fmtPct(ctx.diluted_shares_yoy_pct, 1)} higher than a year ago, so the per-share claim grows more slowly than the total.</span>
            : '.'}
        </Bul>,
      );
    }
    const sh = num(ctx.diluted_shares_m), shY = num(ctx.diluted_shares_yoy_pct);
    if (sh != null || shY != null) {
      ctxBullets.push(
        <Bul key="shares">
          {sh != null && <>Diluted share count <b style={{ color: 'var(--mc-text-0)' }}>{fmtShares(sh)}</b></>}
          {shY != null && <>{sh != null ? ', ' : 'Diluted share count '}
            <b style={{ color: shY <= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{fmtPct(shY, 1)}</b> YoY
            {shY < 0 ? ' (shrinking)' : shY > 0 ? ' (dilution)' : ''}</>}
          .
        </Bul>,
      );
    }
  }
  if (cagrTrend) {
    ctxBullets.push(
      <Bul key="cagr">
        <b style={{ color: 'var(--mc-text-0)' }}>{cagrTrend.now.toFixed(1)}%</b> 3-yr revenue CAGR
        {cagrTrend.p1 != null && <> vs. <b style={{ color: 'var(--mc-text-0)' }}>{cagrTrend.p1.toFixed(1)}%</b> last Q</>}
        {cagrTrend.p2 != null && <> &amp; <b style={{ color: 'var(--mc-text-0)' }}>{cagrTrend.p2.toFixed(1)}%</b> 2 Qs ago</>}
        .
      </Bul>,
    );
  }

  const box: React.CSSProperties = {
    marginTop: 9, padding: '9px 10px', borderRadius: 6,
    backgroundColor: 'var(--mc-bg-1)', border: '1px solid var(--mc-bg-4)',
    borderLeft: '3px solid var(--mc-cyan)', minWidth: 0, overflow: 'hidden',
  };

  // What the guide implies arithmetically. Computed from `guidance_figures` and
  // `series` only; an empty list means the guide supports no implication we can
  // derive, and the whole IMPLIED band is then absent rather than apologetic.
  const implied = impliedFromGuide(r);

  // The GUIDED band exists only when management actually said something — or
  // when the engine can say WHY it could not read what they said.
  const hasGuided = !!r.guidance_ref || changes.length > 0 || figs.length > 0 || snippets.length > 0
    || !!r.guidance_absent_reason;
  // The source and date behind every figure in that band. A management
  // statement is never anonymous on this card.
  const guideSrcUrl = r.guidance_url || r.release_url || r.filing_url || null;

  return (
    <div style={box}>
      {/* ── 0 · the second axis, and its arithmetic ── */}
      <QuadrantBlock r={r} />

      {/* ══ ACTUAL ══ */}
      <Band kind="actual" />

      {/* ── 1 · results vs expectations ── */}
      <PanelH note="the street, and the company's own guide from last quarter">RESULTS VS. EXPECTATIONS</PanelH>
      {hasResultsVs ? (
        <>
          {street}
          {quarterGuideBullets}
          {yearGuideBullets}
          {vg?.prior_filing_date && (
            <Quiet>
              Guide read from the {vg.prior_filing_date} release
              {vg.prior_filing_url && <> · <a href={vg.prior_filing_url} target="_blank" rel="noreferrer" style={{ color: 'var(--mc-cyan)', textDecoration: 'none' }}>open it ↗</a></>}
            </Quiet>
          )}
        </>
      ) : (
        <Quiet>
          No street estimate and no prior guide on file for this quarter, so there is nothing to measure the
          print against. The tiles above are the filing&apos;s own numbers versus the year-ago quarter.
        </Quiet>
      )}
      {(r.d1_pct != null || r.move_pct != null) && (
        <Quiet>
          Market&apos;s verdict:{' '}
          <b style={{ color: (r.d1_pct ?? 0) >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{fmtPct(r.d1_pct, 1)}</b> on the day,{' '}
          <b style={{ color: (r.move_pct ?? 0) >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{fmtPct(r.move_pct, 1)}</b> since the print.
        </Quiet>
      )}

      {/* ── 3 · results table ── */}
      {resultRows.length > 0 && displayCols.length > 0 && (
        <>
          <PanelH note={`${displayCols.length} period${displayCols.length === 1 ? '' : 's'} matched by period-end date`}>
            RESULTS
          </PanelH>
          <Scroller><MiniTable head={[...head, ...growthHead]} rows={resultRows} /></Scroller>
          <div style={{ fontSize: 9, color: 'var(--mc-text-4)', marginTop: 4, lineHeight: 1.5 }}>
            GAAP, from the filer&apos;s own XBRL. Rows marked <b>rel.</b> are press-release operating metrics with no
            quarterly history behind them — the YoY is the company&apos;s own. A period the filer did not tag is
            left empty; <b>n/m</b> is a growth rate whose base was zero or negative, which has no meaning.
          </div>
        </>
      )}

      {/* ── 4 · margins ── */}
      {marginRows.length > 0 && displayCols.length > 0 && (
        <>
          <PanelH note="% of revenue · deltas in basis points, not %">MARGINS</PanelH>
          <Scroller>
            <MiniTable
              head={[...head, ...([
                cols?.prev ? { label: 'QoQ BPS Δ' } : null,
                cols?.yr ? { label: 'YoY BPS Δ' } : null,
                cols?.yr3 ? { label: '3-YR BPS Δ' } : null,
              ].filter(Boolean) as Array<{ label: string }>)]}
              rows={marginRows} />
          </Scroller>
          <div style={{ fontSize: 9, color: 'var(--mc-text-4)', marginTop: 4, lineHeight: 1.5 }}>
            100 bps = 1 percentage point. A margin is only shown where that period&apos;s revenue was positive.
          </div>
        </>
      )}

      {/* ── 5 · key context ── */}
      {ctxBullets.length > 0 && (
        <>
          <PanelH note="balance sheet, capital returned, dilution">KEY CONTEXT</PanelH>
          {ctxBullets}
        </>
      )}

      {/* ── 6 · everything the collapsed card hides ── */}
      {metrics.length > 0 && (
        <>
          <PanelH note="every figure the release stated, not just the four on the card">REPORTED OPERATING METRICS</PanelH>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {metrics.map((m, i) => (
              <div key={`${m.id}-${i}`} style={{ fontSize: 11, color: 'var(--mc-text-2)', lineHeight: 1.5, minWidth: 0 }}>
                <span style={{ color: 'var(--mc-text-3)' }}>{m.label || KEY_METRIC_LABEL[m.id] || m.id}</span>{' '}
                <b style={{ color: 'var(--mc-text-0)' }}>{fmtKeyMetric(m)}</b>
                {num(m.yoy_pct) != null && (
                  <b style={{ color: (m.yoy_pct as number) >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>
                    {' '}{fmtPct(m.yoy_pct, 1)} YoY
                  </b>
                )}
                {m.source && <div style={{ fontSize: 9, color: 'var(--mc-text-4)', lineHeight: 1.4 }}>“{m.source}”</div>}
              </div>
            ))}
          </div>
        </>
      )}

      {/* ══ GUIDED ══════════════════════════════════════════════════════════
          Everything below this rule is a MANAGEMENT STATEMENT. It is separated
          from the reported figures above by an explicit band, attributed to the
          release it was said in and dated, because "path to profitability" is
          not profitability and a target must never sit at the same visual
          weight as a result.

          The attribution below is attached only when management ACTUALLY said
          something. On a row that reaches this band solely because the engine
          can explain why it found no outlook, "said by management on …" would be
          attributing a statement that was never made. */}
      {hasGuided && (
        <Band kind="guided" source={!(changes.length || figs.length || snippets.length || r.guidance_ref) ? null : (
          <>Said by management{r.filing_date ? <> on <b>{r.filing_date}</b></> : null}, in the earnings
            release for {r.quarter || 'the quarter'}
            {guideSrcUrl && <> · <a href={guideSrcUrl} target="_blank" rel="noreferrer"
              style={{ color: 'var(--mc-cyan)', textDecoration: 'none' }}>read it ↗</a></>}
            . Nothing here has been earned or filed.</>
        )} />
      )}

      {(changes.length > 0 || figs.length > 0) && (
        <>
          <PanelH note="where the outlook moved, and what the street was carrying">GUIDE VS. EXPECTATIONS</PanelH>
          {changes.length > 0
            ? changes.map((g) => guideChangeBullet(g, estFor(figs, g)))
            : <Quiet>No prior guide to compare against — the figures below are this release&apos;s outlook as given.</Quiet>}
          {figs.length > 0 && <GuideBlock figs={figs} label={r.guidance} changes={changes} showSource />}
        </>
      )}

      {/* WHY there is no outlook. An empty guidance block reads the same whether
          the company gave no outlook or published one in a form this engine
          cannot read. Those are different facts, and this is where the
          difference is said — quietly, as a statement, not as a warning. */}
      {changes.length === 0 && figs.length === 0 && !!r.guidance_absent_reason && (
        <>
          <PanelH note="what the engine could and could not read">OUTLOOK</PanelH>
          <Quiet>{guidanceAbsentLine(r)}</Quiet>
        </>
      )}

      {r.guidance_ref && !snippets.length && (
        <>
          <PanelH note="verbatim, from the press release">GUIDANCE LANGUAGE</PanelH>
          <BenchExcerpts reference={r.guidance_ref} />
        </>
      )}
      {snippets.length > 0 && (
        <>
          <PanelH note="verbatim, from the press release">GUIDANCE LANGUAGE</PanelH>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {snippets.map((q, i) => (
              <div key={i} style={{ fontSize: 11, color: 'var(--mc-text-2)', lineHeight: 1.45, borderLeft: '2px solid var(--mc-bg-4)', paddingLeft: 8 }}>“{q}”</div>
            ))}
          </div>
        </>
      )}

      {/* ══ IMPLIED ═════════════════════════════════════════════════════════
          Arithmetic consequences of the guide above, each derived on screen
          from figures already on this row. An implication the guide does not
          support is absent — the band itself does not render. */}
      {implied.length > 0 && (
        <>
          <Band kind="implied" />
          <ImpliedBlock items={implied} />
          <div style={{ fontSize: 9.5, color: 'var(--mc-text-4)', marginTop: 5, lineHeight: 1.5 }}>
            Every figure here is the guided midpoint set against a number this filer has actually reported.
            Ranges are not probabilities: the midpoint is used because it is the number management put its name
            to, and hitting it is an assumption, not an outcome.
          </div>
        </>
      )}

      {/* ── what surrounds the beat ── */}
      <SetupBlock setup={(r as any).setup} />

      {/* ── methodology, caveats and the PRELIM basis ────────────────────────
          Moved here from the collapsed card. These say HOW the grade was built
          and what it is allowed to claim — the kind of thing a reader wants once
          they have decided the name is worth reading, not while scanning a tier. */}
      {/* zzz684 — WHY THIS NAME WAS CAPPED.
          The setup gates can move a row two rungs down, and until now they did
          it silently: a name left the bench and the card gave no reason. That
          is the one thing a grading change must never do, because the reader
          cannot tell a deliberate demotion from a pipeline failure — and it is
          also how you find the exception the rule got wrong. The gates throw
          away roughly one genuine winner in eight; this is what makes those
          findable by hand instead of invisible. */}
      {!!(r as any).setup_gate && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 7, marginTop: 8,
          padding: '6px 10px', borderRadius: 7,
          backgroundColor: 'color-mix(in srgb, #F59E0B 10%, transparent)',
          border: '1px solid color-mix(in srgb, #F59E0B 35%, transparent)',
        }}>
          <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.4, color: '#F59E0B', whiteSpace: 'nowrap' }}>
            CAPPED
          </span>
          <span style={{ fontSize: 11, lineHeight: 1.45, color: 'var(--mc-text-2)' }}>
            {String((r as any).setup_gate)} — growth, quality and confirmation from the filing together fall short of the top-tier bar. Price never enters this.
          </span>
        </div>
      )}

      {(r.methodology_tags.length > 0 || r.caveat_tags.length > 0 || !!r.prelim) && (
        <>
          <PanelH note="how this grade was built, and what it is not allowed to claim">
            METHODOLOGY &amp; CAVEATS
          </PanelH>
          {(r.methodology_tags.length > 0 || r.caveat_tags.length > 0) && (
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: r.prelim ? 6 : 0 }}>
              {r.methodology_tags.map((t) => <Chip key={`m-${t}`} text={t} color="#10B981" />)}
              {r.caveat_tags.map((t) => {
                // zzz1205 — the gross-margin note carries its own figures
                const gm = t === 'gross margin fell 1.5+ pts year on year' ? (r as any).gross_margin : null;
                return <Chip key={`c-${t}`} text={gm ? `gross margin ${gm.prev}% → ${gm.now}% (${gm.delta} pts)${gm.offset ? ` · ${gm.offset}` : ''}` : t} color="#EF4444"
                  title={gm ? `Gross profit as a share of revenue, quarter to ${gm.end} vs the same quarter a year earlier (${gm.prevEnd}). Shown for information — it does not change the grade.` : undefined} />;
              })}
            </div>
          )}
          {/* zzz804 — price context, never part of the grade. */}
          {Array.isArray((r as any).market_context) && (r as any).market_context.length > 0 && (
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', margin: '6px 0' }}>
              <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.4, color: 'var(--mc-text-4)' }}>PRICE CONTEXT · NOT GRADED</span>
              {((r as any).market_context as string[]).map((t) => <Chip key={`x-${t}`} text={t} />)}
            </div>
          )}
          {r.prelim && (
            <Quiet>
              {Array.isArray(r.prelim_matched) && r.prelim_matched.length > 0
                ? <>Figures read from the earnings release ({r.prelim_matched.map((m) => m.replace(/_/g, ' ')).join(', ')}) and
                    checked against last year&apos;s XBRL before display. {r.prelim_matched.includes('cfo')
                      ? 'Operating cash flow and capex were read from the release\u2019s own three-month cash-flow column; the full tag set arrives with the 10-Q.'
                      : 'Cash flow and the full tag set arrive with the 10-Q.'}</>
                : <>Consensus and the price reaction only — the release&apos;s statement of operations could not be verified
                    against last year&apos;s filing, so no revenue or margin is shown.</>}
            </Quiet>
          )}
        </>
      )}

      {tags && Object.keys(tags).length > 0 && (
        <>
          <PanelH note="which XBRL concept each number was read from">TAGS USED</PanelH>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 9, color: 'var(--mc-text-4)', lineHeight: 1.6 }}>
            {Object.entries(tags).filter(([, v]) => !!v).map(([k, v]) => (
              <span key={k} style={{ whiteSpace: 'nowrap' }}>
                {k.replace(/_/g, ' ')} ← <code style={{ color: 'var(--mc-text-3)' }}>{v}</code>
                {/* DERIVED IS NOT REPORTED, AND THE CARD MUST SAY WHICH.
                    A 10-Q's cash-flow statement is YEAR-TO-DATE: only a first
                    quarter is stated as itself, and every other quarter's
                    operating cash and capex are this engine's subtraction —
                    correct arithmetic (Burlington's six-month −$197.8m
                    reconciles exactly), but not a number the filer printed.
                    Calling it "reported" is the same duration error the engine
                    refuses everywhere else. Q4 comes from a 10-K as the year
                    less its three quarters, which is derived twice over. */}
                {(k === 'cfo' || k === 'capex') && cashIsDerived && (
                  <span style={{ color: 'var(--mc-caution, #F59E0B)' }}> · derived: {cashDerivedHow}</span>
                )}
              </span>
            ))}
          </div>
        </>
      )}

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10, fontSize: 10 }}>
        {r.filing_url && (
          <a href={r.filing_url} target="_blank" rel="noreferrer" style={{ color: 'var(--mc-cyan)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            {r.form} on SEC EDGAR <ExternalLink className="w-3 h-3" />
          </a>
        )}
        {r.release_url && (
          <a href={r.release_url} target="_blank" rel="noreferrer" style={{ color: 'var(--mc-cyan)', textDecoration: 'none' }}>earnings release ↗</a>
        )}
        {r.guidance_url && r.guidance_url !== r.release_url && (
          <a href={r.guidance_url} target="_blank" rel="noreferrer" style={{ color: 'var(--mc-cyan)', textDecoration: 'none' }}>guidance release ↗</a>
        )}
        <span style={{ color: 'var(--mc-text-4)' }}>
          {r.period_end ? `Quarter ended ${r.period_end} · ` : ''}filed {r.filing_date}
          {r.prelim ? ' · PRELIM, the 10-Q has not posted yet' : ''}
        </span>
      </div>
    </div>
  );
}

