'use client';
// zzz1446 — one page per company. In short (one line per kind of evidence) → every score → guidance → results → events → chart → risk →
// documents. The stored scores come in one answer; the slower parts are read one by one from the tabs' own routes, so nothing is
// worked out twice and a figure here is the figure there. A part that cannot be read says so.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import Link from '@/components/NavLink';
import { usePhone } from '@/lib/use-phone';
import { ForensicPanel } from '@/components/ForensicBadge';
import { Line, KIND as DOC_KIND } from '@/components/company-library/CompanyLibrary';
import { KIND_META, type EvKind } from '@/lib/command-center/event-feed';
import { cleanFilingLine } from '@/lib/filing-text';
import { capText } from '@/lib/quick-card';
import { stageText, lineText } from '@/lib/portfolio-health';
import { decisionLookup, readDecisions, DECISION_META } from '@/lib/decisions';
import { norm, readIndia, readUs, type Held } from '@/app/(dashboard)/_home/book-read';
import { countLine, evDay, gradeOf, gradeWord, KIND_STATE, kindsOf, settledLine, newerResult, nextResults, PROOF_WORD, scoresOf, type EvEvent, type EvFacts, type EvLive, type EvScore, type Mkt, type Tone } from '@/lib/evidence-page';
import type { LibEntry } from '@/lib/company-library';
import BuyCheck from '@/components/portfolio/BuyCheck';
import EntryPlan from '@/components/results/EntryPlan';
import { EvidenceChart, markTone } from './EvidenceChart';

const C = { bg: 'var(--mc-bg-1)', bg2: 'var(--mc-bg-2)', line: 'var(--mc-border-1)', t0: 'var(--mc-text-0)', t1: 'var(--mc-text-1)', t2: 'var(--mc-text-2)', dim: 'var(--mc-text-3)', cyan: 'var(--mc-cyan)' };
const TONE: Record<Tone, string> = { good: 'var(--mc-bullish)', warn: 'var(--mc-warn)', bad: 'var(--mc-bearish)', none: 'var(--mc-text-3)' };
const link: CSSProperties = { color: C.cyan, fontWeight: 700, textDecoration: 'none' };
const th: CSSProperties = { textAlign: 'left', fontSize: 12.5, fontWeight: 700, color: C.dim, padding: '8px 10px', borderBottom: `1px solid ${C.line}`, whiteSpace: 'nowrap' };
const td: CSSProperties = { padding: '9px 10px', borderBottom: `1px solid ${C.line}`, fontSize: 13.5, color: C.t2, verticalAlign: 'top' };
const more: CSSProperties = { background: 'none', border: 'none', color: C.cyan, fontWeight: 700, fontSize: 13.5, cursor: 'pointer', padding: '10px 0 4px', minHeight: 40 };
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pct = (v: number | null | undefined, d = 0) => (fin(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%` : '—');
const up = (v: number | null | undefined) => (!fin(v) || v === 0 ? C.t2 : v > 0 ? TONE.good : TONE.bad);

interface Quarter { end: string; label: string; sales: number | null; salesYoY: number | null; ebitdaM: number | null; pat: number | null; patYoY: number | null; eps: number | null }
interface Docs { entry: LibEntry | null; documents: { id: string; kind: string; date: string; url: string }[] }
const get = async (url: string, ms = 45_000) => { const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };

function Card({ id, title, note, children }: { id?: string; title: string; note?: ReactNode; children: ReactNode }) {
  return <section id={id ? `ev-${id}` : undefined} style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 12, padding: '14px 16px', minWidth: 0, scrollMarginTop: 12 }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', alignItems: 'baseline', marginBottom: 10 }}><h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.t0 }}>{title}</h2>{note && <span style={{ fontSize: 13, color: C.dim }}>{note}</span>}</div>
    {children}</section>;
}
const Wait = ({ v, what }: { v: unknown; what: string }) => (v === undefined ? <div style={{ color: C.dim }}>Reading {what}…</div> : v === null ? <div style={{ color: TONE.warn }}>The {what} could not be read just now. Press Read again above.</div> : null);

function Bar({ s }: { s: EvScore }) {
  return s.bar == null ? null : <div aria-hidden style={{ height: 5, borderRadius: 3, background: C.bg2, marginTop: 5, maxWidth: 190 }}><div style={{ width: `${Math.max(2, Math.min(100, s.bar))}%`, height: '100%', borderRadius: 3, background: TONE[s.tone] }} /></div>;
}
/** the owner's exit rule in words: which line, and how far the price is from it */
const ruleText = (x: NonNullable<EvLive['exit']>, short: string) => { const line = x.ref === 'EMA50' ? '50-day' : '200-day', d = x.vsLinePct;
  return !fin(d) ? short : `${x.status === 'EXIT' ? 'Sell signal: price' : 'Price'} is ${Math.abs(d).toFixed(1)}% ${d < 0 ? 'under' : 'above'} its ${line} line`; };
const plainTitle = (x: string) => x.replace(/ \(8-K [\d.]+\)$/, '').replace(/ — figures on Guidance Upgrades$/, '');
const PROOF_TONE = { yes: 'good', no: 'warn', early: 'none', fact: 'none' } as const;
const GROUPS: [EvScore['group'], string][] = [['Business', 'The business'], ['Chart', 'The chart'], ['Safety', 'Safety'], ['Screens', 'Rule screens']];

function PhoneScore({ s }: { s: EvScore }) {
  const [open, setOpen] = useState(false);
  return <div style={{ borderBottom: `1px solid ${C.line}` }}>
    <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 10, width: '100%', minHeight: 46, padding: '9px 0', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', color: C.t1, fontSize: 14 }}>
      <span><span style={{ color: C.dim }}>{open ? '▾' : '▸'}</span> {s.name}</span><b style={{ color: TONE[s.tone], textAlign: 'right', maxWidth: 190 }}>{s.value}</b></button>
    {open && <div style={{ padding: '0 0 12px 16px', fontSize: 13.5, lineHeight: 1.5, color: C.t2 }}>{s.what}{s.detail && <div>{s.detail}</div>}<div><b style={{ color: TONE[PROOF_TONE[s.proof]] }}>{PROOF_WORD[s.proof]}.</b> {s.proofText}</div><Link href={s.href} style={link}>Open its page →</Link></div>}
  </div>;
}

function Scores({ list, phone }: { list: EvScore[]; phone: boolean }) {
  const groups = GROUPS.map(([g, n]) => ({ n, rows: list.filter((s) => s.group === g) })).filter((g) => g.rows.length);
  if (phone) return <>{groups.map((g) => <div key={g.n} style={{ marginBottom: 12 }}><div style={{ fontSize: 13, fontWeight: 800, color: C.dim }}>{g.n}</div>{g.rows.map((s) => <PhoneScore key={s.id} s={s} />)}</div>)}</>;
  return <div style={{ overflowX: 'auto' }}><table data-testid="ev-scores" style={{ width: '100%', borderCollapse: 'collapse' }}>
    <thead><tr>{['Score', 'This company', 'What it says', 'Did it help before?'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
    {groups.map((g) => <tbody key={g.n}><tr><td colSpan={4} style={{ ...td, paddingTop: 14, fontWeight: 800, color: C.dim }}>{g.n}</td></tr>
      {g.rows.map((s) => <tr key={s.id}><td style={{ ...td, whiteSpace: 'nowrap' }}><Link href={s.href} title="Open the page of this score" style={{ ...link, color: C.t1 }}>{s.name} <span style={{ color: C.cyan }}>→</span></Link></td>
        <td style={{ ...td, minWidth: 170 }}><b style={{ color: TONE[s.tone] }}>{s.value}</b><Bar s={s} /></td>
        <td style={{ ...td, minWidth: 220 }}>{s.what}{s.detail && <div style={{ color: C.dim, fontSize: 13 }}>{s.detail}</div>}</td>
        <td style={{ ...td, minWidth: 210 }}><b style={{ color: TONE[PROOF_TONE[s.proof]] }}>{PROOF_WORD[s.proof]}</b><div style={{ color: C.dim, fontSize: 13 }}>{s.proofText}</div></td></tr>)}</tbody>)}
  </table></div>;
}

/** a new company, or "Read again", starts from an empty page: a figure of the company before can never stay on it */
export function EvidencePage({ ticker, market }: { ticker: string; market: Mkt }) {
  const [n, setN] = useState(0);
  return <Evidence key={`${market}:${ticker}:${n}`} ticker={ticker} market={market} onAgain={() => setN((x) => x + 1)} />;
}

function Evidence({ ticker, market, onAgain }: { ticker: string; market: Mkt; onAgain: () => void }) {
  const phone = usePhone();
  const [f, setF] = useState<EvFacts | null>(null), [err, setErr] = useState('');
  const [live, setLive] = useState<EvLive>({}), [q, setQ] = useState<{ unit: string; quarters: Quarter[] } | null | undefined>(undefined), [docs, setDocs] = useState<Docs | null | undefined>(undefined);
  const [held, setHeld] = useState<Held | null>(null), [bookErr, setBookErr] = useState(false), [mark, setMark] = useState<{ word: string; color: string } | null>(null), [allEv, setAllEv] = useState(false), [allG, setAllG] = useState(false);

  useEffect(() => {
    let off = false; const e = encodeURIComponent(ticker), qs = `market=${market}`;
    const on = <T,>(p: Promise<T>, ok: (v: T) => void, no: () => void) => { p.then((v) => { if (!off) ok(v); }).catch(() => { if (!off) no(); }); };
    const put = (x: EvLive) => setLive((o) => ({ ...o, ...x }));
    get(`/api/v1/company/${e}/evidence?${qs}`, 60_000).then((j) => { if (!off) setF(j); }).catch((x) => { if (!off) setErr(/401|403/.test(String(x?.message)) ? 'Please sign in again.' : 'The scores could not be read just now.'); });
    on(get(`/api/v1/command-center/events?feed=1&${qs}&ticker=${e}&days=365`), (j) => put({ events: Array.isArray(j.events) && (j.events.length || !j.error) ? j.events : null }), () => put({ events: null }));
    on(get(`/api/v1/command-center/results?${qs}&t=${e}`), (j) => setQ(j.ok === false ? null : { unit: j.unit || '', quarters: j.quarters || [] }), () => setQ(null));
    on(get(`/api/v1/exit-rule?${qs}&tickers=${e}`), (j) => { const x = j.results?.[ticker]; put({ exit: x ? { status: x.status, ref: x.ref, line: x.refValue ?? null, vsLinePct: x.refPct ?? null } : null }); }, () => put({ exit: null }));
    on(get(`/api/v1/company-library?${qs}&ticker=${e}`), (j) => { setDocs(j); put({ guide: j.missing?.includes('guidance') ? null : { lines: j.entry?.lines || [], gap: j.entry?.gap ?? null, now: j.entry?.now ?? null } }); }, () => { setDocs(null); put({ guide: null }); });
    on(Promise.all([get(`/api/v1/company-lab?${qs}&tickers=${e}&strict=1`, 60_000), import('@/app/(dashboard)/company-lab/compare-table')]), ([j, m]) => {
      const c = j.cards?.[0]; if (!c?.ok) { put({ lab: null }); return; }
      const s = m.scoreOf(c); put({ lab: s.score == null ? null : { score: s.score, grade: s.grade, note: [...s.caps, ...(s.coverage < 0.7 ? [`${Math.round(s.coverage * 100)}% of its inputs known`] : [])].join(' · ') } });
    }, () => put({ lab: null }));
    // his own position and logbook mark stay in the browser: nothing about them is sent with these reads
    on(market === 'IN' ? Promise.resolve().then(readIndia) : readUs(), (b) => { if (!b) setBookErr(true); else setHeld(b.find((h) => h.sym === norm(ticker)) ?? null); }, () => setBookErr(true));
    on(Promise.resolve().then(() => decisionLookup(readDecisions(), ticker, market)), (d) => { const meta = d ? DECISION_META[d.status] : null; if (meta) setMark({ word: meta.label, color: meta.color }); }, () => undefined);
    return () => { off = true; };
  }, [ticker, market]);

  const kinds = useMemo(() => (f ? kindsOf(f, live) : []), [f, live]), scores = useMemo(() => (f ? scoresOf(f, live) : []), [f, live]);
  const heavy = useMemo(() => (live.events || []).filter((e) => e.importance >= 2).sort((a, b) => b.date.localeCompare(a.date)), [live.events]);
  const c = f?.co ?? null, other: Mkt = market === 'IN' ? 'US' : 'IN', t = encodeURIComponent(ticker), cur = market === 'IN' ? '₹' : '$';
  const money = (v: number) => `${cur}${v.toLocaleString(market === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: v < 1000 ? 2 : 0 })}`;
  const again = <button type="button" onClick={onAgain} style={{ ...more, padding: '0 4px', minHeight: 32 }}>↻ Read again</button>;
  if (err) return <Card title={ticker}><div style={{ color: TONE.bad }}>{err}</div>{again}</Card>;
  if (!f) return <Card title={ticker}><div style={{ color: C.dim }}>Collecting the scores…</div></Card>;
  if (!c && !f.failed.includes('stock data') && !(live.events || []).length && live.events !== undefined && !q?.quarters.length && q !== undefined) return (
    <Card title={`${ticker} is not in our ${market === 'IN' ? 'India' : 'USA'} data`}><p style={{ margin: 0, color: C.t2, lineHeight: 1.55 }}>We hold no price figures, results or filings under this ticker. Funds, very new listings and some companies that trade only on the BSE are missing. Check the spelling, or <Link href={`/stock-sheet?ticker=${t}&market=${other}`} style={link}>look for {ticker} in {other === 'IN' ? 'India' : 'the USA'}</Link>.</p></Card>);

  const grade = gradeOf(f, live), next = nextResults(grade?.fd ?? c?.earnD ?? (live.events || []).filter((e) => e.kind === 'RESULTS').map((e) => e.date).sort().pop(), f.at), late = newerResult(f, live);
  const st = stageText(c ? { stage: c.st, health: c.health, weeks: c.wk } : null), ln = lineText(live.exit ? { ...live.exit, exitDate: null, at: null, count: 0 } : null);
  const amount = (v: number) => capText(v, market).split(' · ')[0];   // without the size word: the owner's own size line is another one
  const guides = (docs?.entry?.lines || []).map((l) => (f ? settledLine(f, l) : l)), guideEv = heavy.filter((e) => e.kind === 'GUIDANCE'), evShow = allEv ? heavy : heavy.slice(0, 6), cols = phone ? '1fr' : 'repeat(2, minmax(0, 1fr))';
  const facts: [string, ReactNode, string?][] = [
    ['Your sell rule', live.exit === undefined ? 'reading…' : live.exit === null ? 'no reading' : <span style={{ color: TONE[ln.tone] }}>{ruleText(live.exit, ln.text)}</span>, live.exit?.line ? `The line it watches is at ${money(live.exit.line)}. It gives recent days more weight, so it is not the same as the plain average below.` : undefined],
    ['Distance from averages', c && (fin(c.v50) || fin(c.v200)) ? `${pct(c.v50)} from the 50-day, ${pct(c.v200)} from the 200-day` : 'not known', c && fin(c.v50) && c.v50 > 15 ? 'Far above the 50-day average: a normal pullback would already hurt.' : undefined],
    ['Usual daily range', fin(c?.adr) ? `${c.adr.toFixed(1)}% a day` : 'not known', fin(c?.vHi) ? `${pct(c.vHi)} from its highest price of a year.` : undefined],
    ['Debt', fin(c?.de) ? `${c.de.toFixed(2)} times equity` : 'not known', undefined],
    ['Easy to sell?', fin(c?.adv) ? `${c.adv < 10 ? (market === 'IN' ? `₹${c.adv.toFixed(c.adv < 1 ? 2 : 1)} Cr` : `$${c.adv.toFixed(1)}M`) : amount(c.adv)} traded on an average day` : 'not known', fin(c?.adv) && c.adv < 1 ? 'Very little trading: a larger position is hard to sell at the shown price.' : undefined],
    ['Next results', next ? next.days < 0 ? 'due about now' : `about ${evDay(next.date)}` : 'no date', next ? 'Our estimate: last results plus 91 days. The company has not told us this date.' : undefined],
  ];

  return (
    <div className="mc-evidence" data-testid="evidence-page" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, fontSize: 14, color: C.t1, width: '100%', maxWidth: 1240, margin: '0 auto', ['--ev-50' as string]: '#2a78d6', ['--ev-200' as string]: '#d9730d' }}>
      <section style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 12, padding: '16px 16px 12px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'baseline' }}>
          <h1 style={{ margin: 0, fontSize: phone ? 21 : 25, fontWeight: 800, color: C.t0 }}>{c?.n || ticker}</h1><span style={{ color: C.dim, fontWeight: 700 }}>{ticker} · {market === 'IN' ? 'India' : 'USA'}</span>
          {c && fin(c.px) && <span style={{ fontSize: 18, fontWeight: 800 }}>{money(c.px)} <span style={{ color: up(c.chg), fontSize: 15 }}>{pct(c.chg, 1)}</span></span>}</div>
        <div style={{ color: C.t2, marginTop: 6, lineHeight: 1.5 }}>{[c?.ind, c && fin(c.mc) ? `company worth ${amount(c.mc)}` : null, c?.asOf ? `price of ${evDay(c.asOf)}` : null].filter(Boolean).join(' · ')}</div>
        {(held || mark || f.lists.length > 0 || bookErr) && <div style={{ marginTop: 8, lineHeight: 1.6 }}>
          {held && <span style={{ fontWeight: 700 }}>● You hold {held.qty.toLocaleString('en-US')}{c && fin(c.px) && held.cost ? <>, bought at {money(held.cost)}: <span style={{ color: up(c.px - held.cost) }}>{pct((c.px / held.cost - 1) * 100)}</span></> : ''}. </span>}
          {mark && <span>Your logbook: <b style={{ color: mark.color }}>{mark.word}</b>. </span>}{bookErr && <span style={{ color: TONE.warn }}>Your portfolio could not be read. </span>}
          {f.lists.length > 0 && <span style={{ color: C.t2 }}>On these lists: {f.lists.map((l, i) => <span key={l.name}>{i ? ', ' : ''}<span style={l.warn ? { color: TONE.bad } : undefined}>{l.name}</span> (since {evDay(l.since).replace(/ \d{4}$/, '')})</span>)}.</span>}</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 18px', marginTop: 8, alignItems: 'center' }}>
          {[[`/command-center?symbol=${t}&market=${market}`, 'Command Center'], [`/charts?ticker=${t}&market=${market}`, 'Full chart'], [`/company-lab?add=${market}:${t}`, 'Company Lab'], [`/news?search=${t}`, 'News'], ...(held ? [[`/journal?view=thesis&open=${market === 'US' ? 'US%3A' : ''}${t}`, 'Why I own it']] : [])].map(([h, w]) => <Link key={w} href={h} style={{ ...link, padding: '8px 0' }}>{w} →</Link>)}{again}</div>
        {f.failed.length > 0 && <div role="status" style={{ color: TONE.warn, marginTop: 6 }}>Not read just now: {f.failed.join(', ')}. What you see below is complete without them.</div>}
      </section>

      <Card title="In short" note={countLine(kinds)}>
        <div data-testid="ev-kinds">{kinds.map((k) => { const s = KIND_STATE[k.state]; return (
          <a key={k.id} href={`#ev-${k.to}`} style={{ display: 'grid', gridTemplateColumns: phone ? 'minmax(0,1fr)' : '220px 165px minmax(0,1fr)', gap: phone ? 2 : 12, padding: '10px 0', borderTop: `1px solid ${C.line}`, textDecoration: 'none', color: C.t1, lineHeight: 1.5 }}>
            {phone ? <span style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{k.name}</b><b style={{ color: TONE[s.tone], whiteSpace: 'nowrap' }}>{s.icon} {s.word}</b></span> : <><b>{k.name}</b><b style={{ color: TONE[s.tone] }}>{s.icon} {s.word}</b></>}
            <span style={{ color: C.t2, overflowWrap: 'anywhere' }}>{k.text}</span></a>); })}</div>
        <p style={{ margin: '8px 0 0', color: C.dim, fontSize: 13, lineHeight: 1.5 }}>One line for each kind of evidence. Several of the scores below read the same result or the same price, so ten good scores are not ten reasons. This is a summary, not advice to buy or sell.</p>
      </Card>

      <Card id="entry" title="When to buy after the news" note="Prices around the newest result or raised guidance"><EntryPlan t={ticker} m={market} /></Card>
      <Card id="fit" title="Fit with your book" note="Before you add money: size and risk, in euros"><BuyCheck sym={ticker} market={market} /></Card>

      <Card id="scores" title="All scores" note={`${scores.length} scores from the other pages${phone ? '. Tap one for its meaning' : ''}`}>
        <Scores list={scores} phone={phone} />
        <p style={{ margin: '10px 0 0', color: C.dim, fontSize: 13, lineHeight: 1.5 }}>
          {f.ai?.out ? `The rule screens leave this company out of their lists (${f.ai.out}). ` : ''}{!f.board.length ? 'It has no guidance change on the Raise board. ' : ''}{!f.tg ? 'No business change of the last 60 days is on Transformational Gainers. ' : ''}{live.lab === null ? 'Company Lab gave no score. ' : live.lab === undefined ? 'The Company Lab score is still being read. ' : ''}
          The Sky Gold and overall guidance scores are worked out only on <Link href={`/guidance-upgrades?ws=focus&q=${t}`} style={link}>Guidance Upgrades</Link>.</p>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 14, alignItems: 'start' }}>
        <Card id="guidance" title="Guidance" note="What the company says about its own growth">
          {f.board.slice(0, allG ? 5 : 2).map((b) => <div key={b.d + b.change} style={{ marginBottom: 12, lineHeight: 1.5 }}><b style={{ color: b.kind === 'RAISE' ? TONE.good : b.kind === 'CUT' ? TONE.bad : C.t1 }}>{b.word}</b> on {evDay(b.d)}: {b.change}{fin(b.react) && <span style={{ color: C.dim }}> · price in the two days around it {pct(b.react, 1)}</span>}{b.text && !guides.some((l) => l.quote && b.text && l.quote.slice(0, 60) === b.text.slice(0, 60)) && <div style={{ color: C.dim, fontSize: 13 }}>“{b.text}”</div>}{b.url && <a href={b.url} target="_blank" rel="noopener noreferrer" style={{ ...link, fontSize: 13, display: 'block' }}>Source ↗</a>}</div>)}
          {docs === undefined || docs === null ? <Wait v={docs} what="guidance" /> : guides.length ? guides.slice(0, allG ? 20 : 3).map((l, i) => <Line key={i} l={l} full />) : !f.board.length && (guideEv.length ? guideEv.slice(0, 3).map((e) => <div key={e.id} style={{ lineHeight: 1.6 }}><b>{plainTitle(e.title)}</b> on {evDay(e.date)}. {e.url && <a href={e.url} target="_blank" rel="noopener noreferrer" style={link}>Filing ↗</a>}<div style={{ color: C.dim, fontSize: 13 }}>We have the filing, but not its figures yet.</div></div>) : <div style={{ color: C.dim }}>We hold no growth guidance from this company.</div>)}
          {(guides.length > 3 || f.board.length > 2) && <button type="button" style={more} onClick={() => setAllG((v) => !v)}>{allG ? 'Show less' : `Show all ${guides.length + f.board.length}`}</button>}
        </Card>

        <Card id="results" title="Results" note={grade ? `Our grade: ${gradeWord(grade.tier)}${grade.q ? `, ${grade.q}` : ''}, filed ${evDay(grade.fd)}` : live.events === undefined ? undefined : 'Not graded by us'}>
          {late && <div style={{ color: TONE.warn, marginBottom: 8, lineHeight: 1.5 }}>⚠ {late}</div>}
          {!q ? <Wait v={q} what="quarterly results" /> : !q.quarters.length ? <div style={{ color: C.dim }}>We hold no quarterly figures.</div> :
            <div style={{ overflowX: 'auto' }}><table data-testid="ev-results" style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}><thead><tr>{['Quarter', `Sales${q.unit ? ` (${q.unit})` : ''}`, 'on the year', 'Profit', 'on the year', 'Margin'].map((h, i) => <th key={i} style={{ ...th, padding: '6px 6px', textAlign: i ? 'right' : 'left', whiteSpace: 'normal' }}>{h}</th>)}</tr></thead>
              <tbody>{q.quarters.slice(0, 8).map((r) => <tr key={r.end}>{([[r.label], [fin(r.sales) ? r.sales.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'], [pct(r.salesYoY), up(r.salesYoY)], [fin(r.pat) ? r.pat.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'], [pct(r.patYoY), up(r.patYoY)], [fin(r.ebitdaM) ? `${r.ebitdaM.toFixed(0)}%` : '—']] as [string, string?][]).map(([x, col], i) => <td key={i} style={{ ...td, padding: '7px 6px', textAlign: i ? 'right' : 'left', whiteSpace: 'nowrap', color: col ?? C.t2 }}>{x}</td>)}</tr>)}</tbody></table></div>}
        </Card>
      </div>

      <Card id="chart" title="Price" note={c ? <>{fin(c.p3m) && <>3 months {pct(c.p3m)} · </>}{fin(c.p1y) && <>1 year {pct(c.p1y)} · </>}<span style={{ color: TONE[st.tone] }}>{st.text}</span></> : undefined}>
        <EvidenceChart ticker={ticker} market={market} events={heavy} />
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 14, alignItems: 'start' }}>
        <Card id="events" title="Events" note="Weighty filings of the last 12 months">
          {live.events == null ? <Wait v={live.events} what="filings" /> : !heavy.length && !f.tg ? <div style={{ color: C.dim }}>No filing of weight.</div> : null}
          {f.tg && <div style={{ marginBottom: 12, lineHeight: 1.5 }}><b>{f.tg.head}</b> <span style={{ color: C.dim }}>{evDay(f.tg.d)} · Transformational Gainers</span>{f.tg.check && <div style={{ color: TONE.warn }}>Held back for checking: {f.tg.check}</div>}{[...f.tg.plus.map((x) => `+ ${x}`), ...f.tg.minus.map((x) => `− ${x}`)].slice(0, 5).map((x) => <div key={x} style={{ color: C.t2, fontSize: 13.5 }}>{x}</div>)}</div>}
          {evShow.map((e: EvEvent) => { const d = cleanFilingLine(e.detail || ''); return <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '10px minmax(0,1fr)', gap: 10, padding: '8px 0', borderTop: `1px solid ${C.line}`, lineHeight: 1.5 }}>
            <i title={e.tone === 'pos' ? 'Good' : e.tone === 'neg' ? 'Bad' : 'Neither good nor bad from the filing alone'} style={{ width: 10, height: 10, borderRadius: 9, background: markTone(e.tone), marginTop: 6 }} />
            <div><b>{plainTitle(e.title)}</b> <span style={{ color: C.dim, fontSize: 13 }}>{evDay(e.date)} · {KIND_META[e.kind as EvKind]?.name ?? 'Filing'}{e.tone === 'pos' ? ' · good' : e.tone === 'neg' ? ' · bad' : ''}</span>
              {d && !/^bagging\/receiving|^press release\.?$|^8-K items|^guidance formal/i.test(d) && d.toLowerCase() !== e.title.toLowerCase() && <div style={{ color: C.t2, fontSize: 13.5, overflowWrap: 'anywhere' }}>{d.length > 220 ? `${d.slice(0, 220).replace(/\s+\S*$/, '')}…` : d}</div>}
              {e.url && <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ ...link, fontSize: 13, display: 'block' }}>Filing ↗</a>}</div></div>; })}
          {heavy.length > 6 && <button type="button" style={more} onClick={() => setAllEv((v) => !v)}>{allEv ? 'Show less' : `Show all ${heavy.length}`}</button>}
        </Card>

        <Card id="risk" title="Risk" note="What can go wrong, and where your rule would act">
          <ForensicPanel f={f.forensic} style={{ fontSize: 13.5, marginBottom: 10 }} />
          <dl style={{ margin: 0 }}>{facts.map(([k, v, note]) => <div key={k} style={{ display: 'grid', gridTemplateColumns: phone ? '1fr' : '165px minmax(0,1fr)', gap: phone ? 0 : 10, padding: '8px 0', borderTop: `1px solid ${C.line}`, lineHeight: 1.5 }}><dt style={{ color: C.dim }}>{k}</dt><dd style={{ margin: 0, fontWeight: 700 }}>{v}{note && <div style={{ fontWeight: 400, color: C.dim, fontSize: 13 }}>{note}</div>}</dd></div>)}</dl>
        </Card>
      </div>

      <Card id="documents" title="Documents" note={docs ? `${docs.documents.length} in our library` : undefined}>
        {docs == null ? <Wait v={docs} what="documents" /> : docs.documents.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px' }}>{docs.documents.slice(0, 12).map((d) => <a key={d.id} href={d.url} target="_blank" rel="noopener noreferrer" style={{ ...link, padding: '6px 0' }}>{DOC_KIND[d.kind] || 'Document'} <span style={{ color: C.dim, fontWeight: 400 }}>{evDay(d.date)}</span> ↗</a>)}</div> : <div style={{ color: C.dim }}>We hold no call transcript or presentation. The filings are listed under Events.</div>}
      </Card>
    </div>
  );
}
