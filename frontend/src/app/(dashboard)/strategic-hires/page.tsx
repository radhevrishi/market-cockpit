'use client';

// ═══════════════════════════════════════════════════════════════════════════
// STRATEGIC HIRES TRACKER (TheWrap Module 3)
//
// Surfaces CXO / senior-management appointments where the incoming executive
// arrives from a tier-1 employer (Google/Goldman/McKinsey/TCS/Reliance/…).
// Runs detectStrategicHire() from lib/thewrap-detectors over the dual-source
// news + NSE/BSE filings feed. See lib/thewrap-feed.ts for the shared pipeline.
// ═══════════════════════════════════════════════════════════════════════════

import { useKept } from '@/lib/use-kept';
import { useEffect, useMemo, useState } from 'react';
import { detectStrategicHire } from '@/lib/thewrap-detectors';
import {
  fetchWrapFeed,
  runDetector,
  relativeTime,
  type WrapMatch,
} from '@/lib/thewrap-feed';
import PanelFreshness from '@/components/PanelFreshness';

const PAGE_TITLE = 'Strategic Hires';
const PAGE_EMOJI = '👔';
const PAGE_DESC =
  'Senior appointments (CEO, CFO, MD, COO, business heads) from NSE filings and news. By default only hires who come from a tier-1 employer; switch to see every senior appointment.';
const FACET_KEY = 'employer';
const FACET_LABEL = 'Employer';
const EMPTY_THING = 'strategic hires';

export default function StrategicHiresPage() {
  const [matches, setMatches] = useState<WrapMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [warming, setWarming] = useState(false);

  const [search, setSearch] = useState('');
  const [facet, setFacet] = useState<string>('ALL');
  const [sortDesc, setSortDesc] = useKept('mc:kept:strategic-hires:sortDesc', true);
  const [tier1Only, setTier1Only] = useKept('mc:kept:strategic-hires:tier1Only', true);
  const [archive, setArchive] = useState<{ counts: any; archiveFrom: string | null; note?: string } | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [res, hires] = await Promise.all([
        fetchWrapFeed({ timeoutMs: 12_000 }),
        fetch('/api/v1/strategic-hires', { signal: AbortSignal.timeout(55_000) }).then((r) => r.ok ? r.json() : null).catch(() => null),
      ]);
      const found = runDetector(res.items, detectStrategicHire);
      const fromArchive = hires?.ok ? (hires.items as any[]).map(archiveToMatch) : [];
      const seen = new Set(fromArchive.map((m) => `${m.ticker}|${new Date(m.publishedAt).toISOString().slice(0, 10)}`));
      setMatches([...fromArchive, ...found.filter((m) => !seen.has(`${m.ticker}|${new Date(m.publishedAt).toISOString().slice(0, 10)}`))]);
      setArchive(hires ? { counts: hires.counts, archiveFrom: hires.archiveFrom, note: hires.note } : null);
      setFetchedAt(res.fetchedAt);
      setWarming(!res.filingsOk && !res.newsOk);
      if (!res.newsOk && !res.filingsOk) {
        setError('Both upstream feeds are unavailable right now.');
      }
    } catch (e: any) {
      setError(e?.name === 'AbortError' ? 'Timed out — the feed is slow. Retry.' : (e?.message || 'Failed to load the feed.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Facet values from the detector's meta.
  const facetValues = useMemo(() => {
    const set = new Set<string>();
    for (const m of matches) {
      const v = m.signal.meta?.[FACET_KEY];
      if (v != null && v !== '') set.add(String(v));
    }
    return Array.from(set).sort();
  }, [matches]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let rows = matches.filter((m) => {
      if (tier1Only && !m.signal.meta?.employer) return false;
      if (facet !== 'ALL') {
        const v = m.signal.meta?.[FACET_KEY];
        if (String(v ?? '') !== facet) return false;
      }
      if (q) {
        const hay = `${m.ticker} ${m.company} ${m.title} ${m.signal.evidence} ${m.signal.label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    rows = [...rows].sort((a, b) =>
      sortDesc ? b.publishedAt - a.publishedAt : a.publishedAt - b.publishedAt,
    );
    return rows;
  }, [matches, search, facet, sortDesc, tier1Only]);

  return (
    <div style={{ padding: '20px 24px', maxWidth: 1180, margin: '0 auto', color: '#E2E8F0' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ maxWidth: 760 }}>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span>{PAGE_EMOJI}</span> {PAGE_TITLE}
          </h1>
          <p style={{ fontSize: 13, color: '#94A3B8', marginTop: 6, lineHeight: 1.5 }}>{PAGE_DESC}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {fetchedAt > 0 && (
            <PanelFreshness dataUpdatedAt={fetchedAt} isFetching={loading} staleAfterMs={10 * 60_000} />
          )}
          <button onClick={load} disabled={loading} style={btnStyle}>
            {loading ? '↻ Loading…' : '↻ Refresh'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search ticker, company, employer…"
          style={inputStyle}
        />
        {facetValues.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{FACET_LABEL}:</span>
            <FacetChip label="All" active={facet === 'ALL'} onClick={() => setFacet('ALL')} />
            {facetValues.map((v) => (
              <FacetChip key={v} label={v} active={facet === v} onClick={() => setFacet(v)} />
            ))}
          </div>
        )}
        <FacetChip label={`Tier-1 employer only (${matches.filter((m) => m.signal.meta?.employer).length})`} active={tier1Only} onClick={() => setTier1Only(true)} />
        <FacetChip label={`All senior appointments (${matches.length})`} active={!tier1Only} onClick={() => setTier1Only(false)} />
        <button onClick={() => setSortDesc((s) => !s)} style={{ ...chipBase, marginLeft: 'auto' }}>
          Date {sortDesc ? '↓ newest' : '↑ oldest'}
        </button>
      </div>

      {/* Body */}
      <div style={{ marginTop: 16 }}>
        {loading ? (
          <SkeletonList />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : filtered.length === 0 ? (
          <EmptyState
            thing={EMPTY_THING}
            warming={warming}
            filtered={matches.length > 0}
            onClear={() => { setTier1Only(false); setSearch(''); setFacet('ALL'); }}
          />
        ) : (
          <MatchTable rows={filtered} facetKey={FACET_KEY} />
        )}
      </div>

      {!loading && !error && matches.length > 0 && (
        <div style={{ fontSize: 11, color: '#64748B', marginTop: 12 }}>
          Showing {filtered.length} of {matches.length} detected · coverage depends on the live news + filings window.
        </div>
      )}
      {!loading && archive && (
        <div style={{ fontSize: 11, color: '#64748B', marginTop: 4 }}>
          {archive.note ? archive.note : <>NSE filing archive{archive.archiveFrom ? ` since ${archive.archiveFrom}` : ''}: {archive.counts?.archiveRows ?? 0} appointment filings, {archive.counts?.read ?? 0} attachments read{archive.counts?.waiting ? `, ${archive.counts.waiting} still to read (15 more on each visit)` : ''}. The archive fills forward from 7 Dec 2026.</>}
        </div>
      )}
    </div>
  );
}

// zzz1354 — one archive hire → the same row shape the news detector gives.
function archiveToMatch(h: any): WrapMatch {
  const parts = [h.role, h.person, h.from ? `from ${h.from}` : null].filter(Boolean).join(' · ');
  return {
    ticker: h.symbol, company: h.company || '', title: h.title === 'Appointment' && h.text ? h.text : h.title,
    text: h.text || '', source: 'NSE filing', url: h.url || '', publishedAt: Date.parse(h.at), origin: 'filing',
    signal: h.tier1
      ? { emoji: '👔', label: `HIRE · ex-${h.tier1}`, color: '#A78BFA', evidence: parts, meta: { employer: h.tier1, role: h.role } }
      : { emoji: '🧑‍💼', label: h.role, color: '#38BDF8', evidence: parts + (h.pdfRead ? '' : ' · attachment not read yet'), meta: { role: h.role } },
  } as WrapMatch;
}

// ── Shared sub-components (local to this page file) ───────────────────────────

function MatchTable({ rows, facetKey }: { rows: WrapMatch[]; facetKey: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {rows.map((m, i) => (
        <div key={`${m.ticker}-${i}`} style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 800, fontSize: 13, color: '#F1F5F9', fontVariantNumeric: 'tabular-nums' }}>
              {m.ticker || '—'}
            </span>
            {m.company && <span style={{ fontSize: 12, color: '#94A3B8' }}>{m.company}</span>}
            <span
              style={{
                fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4,
                color: m.signal.color, border: `1px solid ${m.signal.color}55`,
                backgroundColor: `${m.signal.color}14`,
              }}
            >
              {m.signal.emoji} {m.signal.label}
            </span>
            <span style={{ marginLeft: 'auto', fontSize: 10, color: '#64748B', fontVariantNumeric: 'tabular-nums' }}>
              {relativeTime(m.publishedAt)}
            </span>
          </div>

          <div style={{ fontSize: 13, color: '#CBD5E1', marginTop: 6, lineHeight: 1.4 }}>
            {m.url ? (
              <a href={m.url} target="_blank" rel="noopener noreferrer" style={{ color: '#CBD5E1', textDecoration: 'none' }}>
                {m.title} ↗
              </a>
            ) : (
              m.title
            )}
          </div>

          <div style={{ fontSize: 11, color: '#8B9DB0', marginTop: 6 }}>{m.signal.evidence}</div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            {m.signal.meta &&
              Object.entries(m.signal.meta)
                .filter(([, v]) => v != null && v !== '')
                .map(([k, v]) => (
                  <span
                    key={k}
                    style={{
                      fontSize: 10, color: k === facetKey ? '#A78BFA' : '#94A3B8',
                      backgroundColor: '#0F1A2E', border: '1px solid #1E2D45',
                      padding: '2px 6px', borderRadius: 4, fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {k}: {String(v)}
                  </span>
                ))}
            <span style={{ fontSize: 10, color: '#64748B', marginLeft: 'auto' }}>
              {m.origin === 'filing' ? '◆ ' : '· '}{m.source}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function FacetChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        ...chipBase,
        color: active ? '#0B1120' : '#94A3B8',
        backgroundColor: active ? '#A78BFA' : 'transparent',
        borderColor: active ? '#A78BFA' : '#1E2D45',
        fontWeight: active ? 700 : 500,
      }}
    >
      {label}
    </button>
  );
}

function SkeletonList() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} style={{ ...cardStyle, opacity: 0.5 }}>
          <div style={{ height: 12, width: '30%', background: '#1E2D45', borderRadius: 4 }} />
          <div style={{ height: 12, width: '70%', background: '#16233A', borderRadius: 4, marginTop: 10 }} />
          <div style={{ height: 10, width: '45%', background: '#16233A', borderRadius: 4, marginTop: 10 }} />
        </div>
      ))}
    </div>
  );
}

function EmptyState({
  thing, warming, filtered, onClear,
}: { thing: string; warming: boolean; filtered: boolean; onClear: () => void }) {
  return (
    <div style={emptyStyle}>
      <div style={{ fontSize: 28, marginBottom: 8 }}>🗂️</div>
      {filtered ? (
        <>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#CBD5E1' }}>No matches for the current filters</div>
          <div style={{ fontSize: 12, color: '#64748B', marginTop: 6 }}>
            Try clearing the search / facet to see everything detected.
          </div>
          <button onClick={onClear} style={{ ...btnStyle, marginTop: 12 }}>Clear filters</button>
        </>
      ) : (
        <>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#CBD5E1' }}>
            No {thing} detected in the current news + filings window
          </div>
          <div style={{ fontSize: 12, color: '#64748B', marginTop: 6, maxWidth: 460, lineHeight: 1.5 }}>
            {warming
              ? 'The upstream live-feed is still warming its cache. Give it a moment and hit Refresh — the detector only sees what the live feed has indexed.'
              : 'Coverage depends entirely on the live news + NSE/BSE filings feed. Nothing matched the detector in the current window; this is honest emptiness, not an error.'}
          </div>
        </>
      )}
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div style={{ ...emptyStyle, borderColor: 'rgba(239,68,68,0.3)' }}>
      <div style={{ fontSize: 28, marginBottom: 8 }}>⚠️</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: '#FCA5A5' }}>Couldn’t load the feed</div>
      <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 6 }}>{message}</div>
      <button onClick={onRetry} style={{ ...btnStyle, marginTop: 12 }}>↻ Retry</button>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const btnStyle: React.CSSProperties = {
  fontSize: 12, fontWeight: 600, color: '#94A3B8', background: '#0F1A2E',
  border: '1px solid #1E2D45', borderRadius: 6, padding: '6px 12px', cursor: 'pointer',
};

const inputStyle: React.CSSProperties = {
  fontSize: 12, color: '#E2E8F0', background: '#0F1A2E', border: '1px solid #1E2D45',
  borderRadius: 6, padding: '7px 10px', minWidth: 240, outline: 'none',
};

const chipBase: React.CSSProperties = {
  fontSize: 11, fontWeight: 500, color: '#94A3B8', background: 'transparent',
  border: '1px solid #1E2D45', borderRadius: 999, padding: '4px 10px', cursor: 'pointer',
};

const cardStyle: React.CSSProperties = {
  background: '#0B1526', border: '1px solid #16233A', borderRadius: 8, padding: '12px 14px',
};

const emptyStyle: React.CSSProperties = {
  border: '1px dashed #1E2D45', borderRadius: 10, padding: '40px 20px', textAlign: 'center',
  background: '#0B1526',
};
