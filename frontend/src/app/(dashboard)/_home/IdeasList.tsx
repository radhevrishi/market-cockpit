'use client';
// zzz1416 — one list instead of three: names at an entry, top catalysts and fresh beats, each company once. Order: at an entry first,
// then how many independent kinds of evidence, then the score. With what a €1,000 purchase would add to a bad day of the whole book.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import NavLink from '@/components/NavLink';
import { SOURCE_WORD, type Source } from '@/lib/evidence-sources';
import type { AddRead } from '@/lib/home-risk';
import { buyLine, type BuyCheck } from '@/lib/buy-check';
import { readChecks } from '@/lib/buy-check-client';
import type { EurPos } from './BookRisk';

type Mk = 'IN' | 'US';
export interface Idea { m: Mk; sym: string; company?: string; score: number | null; sources: Source[]; entry?: string | null; entryRisk?: number | null; line?: string | null; tag?: string | null; size?: string | null; when?: string | null; since?: number | null; warn?: string | null; kinds: string[] }
export function mergeIdeas(parts: ReadonlyArray<Idea>): Idea[] {
  const by = new Map<string, Idea>();
  for (const x of parts) {
    const k = `${x.m}:${x.sym}`, h = by.get(k);
    if (!h) { by.set(k, { ...x, sources: [...x.sources], kinds: [...x.kinds] }); continue; }
    for (const f of ['company', 'score', 'entry', 'entryRisk', 'line', 'tag', 'size', 'when', 'since', 'warn'] as const) if (h[f] == null) (h as any)[f] = x[f];
    h.sources = [...new Set([...h.sources, ...x.sources])]; h.kinds = [...new Set([...h.kinds, ...x.kinds])];
  }
  return [...by.values()].sort((a, b) => Number(!!b.entry) - Number(!!a.entry) || b.sources.length - a.sources.length || (b.score ?? 0) - (a.score ?? 0));
}
function AddText({ a, amount }: { a: AddRead; amount: number }) {
  if (!a.ok || a.addEur == null) return <span style={{ color: 'var(--mc-text-4)' }}>risk not shown: {a.reason}</span>;
  const v = Math.round(a.addEur), book = Math.round(a.bookEur ?? 0);
  return <span title={`Average loss on the worst 1 day in 20, with ${a.sessions} sessions of its prices in euros. €${amount.toLocaleString('en-GB')} spread over your present holdings would add €${book}.`} style={{ color: v > book * 1.25 ? 'var(--mc-warn)' : 'var(--mc-text-3)' }}>
    €{amount.toLocaleString('en-GB')} here {v < 0 ? <>takes €{-v} off</> : <>adds €{v} to</>} a bad day (the same money in your present book: €{book}){a.like ? ` · moves like ${a.like.key}` : ''}</span>;
}

/** zzz1463 — the check before a buy, on one line: usual size, most, what decides. */
function Fit({ c }: { c: BuyCheck }) {
  const l = buyLine(c), u = c.usualEur, e = (v: number) => `€${Math.round(v).toLocaleString('en-GB')}`;
  return <>{c.state === 'full' || c.state === 'rule' ? <span title={l.text} style={{ color: 'var(--mc-warn)' }}>{l.word}</span>
    : <span title={c.limits.map((x) => `${x.text}: ${e(x.maxEur)}`).join(' · ')}>{u != null ? <>usual size for your book <b style={{ color: 'var(--mc-text-2)' }}>{e(u)}</b>, </> : null}most {e(c.maxEur ?? 0)}</span>}
    {c.risk ? <AddText a={c.risk} amount={c.amount} /> : null}</>;
}

export default function IdeasList({ ideas, positions, note }: { ideas: Idea[]; positions: EurPos[] | null; note?: ReactNode }) {
  const [all, setAll] = useState(false);
  const [risk, setRisk] = useState<Record<string, BuyCheck>>({});
  const rows = all ? ideas : ideas.slice(0, 12);
  const keys = useMemo(() => rows.map((x) => `${x.m}:${x.sym}`), [rows]);
  useEffect(() => {
    if (!positions?.length) return;
    const want = keys.filter((k) => !risk[k]).slice(0, 20); if (!want.length) return;
    let alive = true; const t = setTimeout(() => { readChecks(positions, want, 1000).then((a) => { if (alive) setRisk((o) => ({ ...o, ...Object.fromEntries(a.map((x) => [`${x.market}:${x.key}`, x])) })); }).catch(() => { /* the row stays without it */ }); }, 1200);
    return () => { alive = false; clearTimeout(t); };
  }, [keys.join(','), !!positions?.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div data-testid="home-ideas-list">
      {note}
      {rows.map((x, i) => (
        <NavLink key={`${x.m}:${x.sym}`} href={`/command-center?symbol=${encodeURIComponent(x.sym)}&market=${x.m}`} style={{ display: 'block', textDecoration: 'none', borderTop: '1px solid var(--mc-border-1)', padding: '8px 0' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 15 }}>
            <span style={{ color: 'var(--mc-text-4)', minWidth: 20, fontVariantNumeric: 'tabular-nums' }}>{i + 1}.</span>
            <b style={{ color: 'var(--mc-text-1)' }}>{x.m === 'IN' ? '🇮🇳' : '🇺🇸'} {x.sym}</b><span style={{ color: 'var(--mc-text-3)', fontSize: 14 }}>{x.company && x.company !== x.sym ? x.company : ''}</span>
            <span style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 800, color: x.entry ? 'var(--mc-bullish)' : 'var(--mc-text-4)' }}>{x.entry ? `At an entry: ${x.entry}${x.entryRisk != null ? `, stop ${x.entryRisk.toFixed(1)}% below` : ''}` : 'No entry yet'}</span>
          </div>
          {x.line ? <div style={{ fontSize: 14, color: 'var(--mc-text-2)', margin: '2px 0 0 28px', lineHeight: 1.4 }}>{x.tag ? <b>{x.tag}: </b> : null}{x.line}{x.when ? <span style={{ color: 'var(--mc-text-4)' }}> ({x.when}{x.since != null ? `, price since ${x.since > 0 ? '+' : ''}${x.since.toFixed(1)}%` : ''})</span> : null}</div> : null}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px', fontSize: 13.5, color: 'var(--mc-text-3)', margin: '2px 0 0 28px' }}>
            <span title="A name is counted once per original source: prices, its own results and filings, a business event, large buyers, its industry"><b style={{ color: x.sources.length >= 3 ? 'var(--mc-cyan)' : 'var(--mc-text-2)' }}>{x.sources.length} kind{x.sources.length === 1 ? '' : 's'} of evidence</b>: {x.sources.map((s) => SOURCE_WORD[s]).join(', ') || 'none'}</span>
            {x.score != null ? <span>score {x.score}</span> : null}{x.size ? <span>{x.size}</span> : null}
            {risk[`${x.m}:${x.sym}`] ? <Fit c={risk[`${x.m}:${x.sym}`]} /> : null}
            {x.warn ? <span style={{ color: 'var(--mc-warn)' }}>⚠ {x.warn}</span> : null}
          </div>
        </NavLink>
      ))}
      {ideas.length > 12 ? <button type="button" onClick={() => setAll((v) => !v)} style={{ marginTop: 6, background: 'transparent', border: '1px solid var(--mc-border-2)', borderRadius: 999, padding: '3px 12px', color: 'var(--mc-cyan)', fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}>{all ? 'Show 12' : `Show all ${ideas.length}`}</button> : null}
    </div>
  );
}
