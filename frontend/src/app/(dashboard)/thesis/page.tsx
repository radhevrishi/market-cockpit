'use client';
// Why I own it: one reason per holding (India + USA), the rules that would end it, and what the newest results, guidance, debt and
// risk score say about both. Rules and wording live in lib/thesis-check; the figures come from /api/v1/portfolio/thesis-check.
// A holding without the owner's own words carries an automatic reason and says so. Nothing is saved until he presses a button.
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from '@/components/NavLink';
import { usePhone } from '@/lib/use-phone';
import { evDay } from '@/lib/evidence-page';
import { decisionLookup, readDecisions } from '@/lib/decisions';
import { newTriggerId, readTheses, removeThesis, upsertThesis, type ThesisEntry, type ThesisTrigger, type TriggerKind } from '@/lib/thesis-store';
import { ackAll, assess, behind, draftOf, entryOf, ruleText, RULE_CHOICES, STATE_ORDER, STATE_WORD, thesisKey, type HoldingFacts, type RuleRead, type ThesisRead, type ThesisState } from '@/lib/thesis-check';
import type { ThesisBook } from '@/lib/thesis-check-server';

const C = { bg: 'var(--mc-bg-1)', bg2: 'var(--mc-bg-2)', line: 'var(--mc-border-1)', line2: 'var(--mc-border-2)', t0: 'var(--mc-text-0)', t1: 'var(--mc-text-1)', t2: 'var(--mc-text-2)', dim: 'var(--mc-text-3)', cyan: 'var(--mc-cyan)', good: 'var(--mc-bullish)', bad: 'var(--mc-bearish)', warn: 'var(--mc-warn)' };
const COLOR: Record<ThesisState, string> = { broken: C.bad, warn: C.warn, unclear: C.warn, blind: C.dim, known: C.t2, ok: C.good };
const HELP: Record<ThesisState, string> = { broken: 'The main rule broke, or two rules, or the bankruptcy check turned to danger.', warn: 'One side rule broke. Read it before the next result.', unclear: 'The figures give no reason to own it and you wrote none.', blind: 'We hold no figures for these companies.', known: 'A rule fails, but it already did on the first day, or you marked it as seen.', ok: 'Nothing broke since the reason was saved.' };
const btn: CSSProperties = { minHeight: 38, padding: '6px 14px', borderRadius: 8, border: `1px solid ${C.line2}`, background: 'transparent', color: C.t1, fontWeight: 700, fontSize: 14, cursor: 'pointer' };
const primary: CSSProperties = { ...btn, background: C.cyan, borderColor: C.cyan, color: 'var(--mc-bg-0)' };
const input: CSSProperties = { boxSizing: 'border-box', padding: '8px 10px', minHeight: 38, borderRadius: 8, border: `1px solid ${C.line2}`, background: 'var(--mc-bg-0)', color: C.t1, fontSize: 14, fontFamily: 'inherit' };
const eur = (v: number | null) => (v == null ? '' : `€${Math.round(v).toLocaleString('en-US')}`);

interface Row { key: string; h: HoldingFacts; e: ThesisEntry | null; r: ThesisRead; held: boolean }

function RuleLine({ x, phone }: { x: RuleRead; phone: boolean }) {
  const [icon, word, color] = x.st === 'trip' ? (x.seen ? ['●', 'Happened, seen by you', C.t2] : x.fresh ? ['✕', 'Has happened', C.bad] : ['●', 'Already so at the start', C.warn])
    : x.st === 'ok' ? ['✓', 'Has not happened', C.good] : x.st === 'manual' ? ['○', 'You check this', C.dim] : ['–', 'Not readable', C.dim];
  return <div style={{ display: 'grid', gridTemplateColumns: phone ? 'minmax(0,1fr)' : 'minmax(0,1.1fr) 190px minmax(0,1.3fr)', gap: phone ? 2 : 12, padding: '8px 0', borderTop: `1px solid ${C.line}`, fontSize: 14, lineHeight: 1.45 }}>
    <span>{x.rule}{x.main && <b style={{ color: C.cyan }}> · main rule</b>}</span><b style={{ color }}>{icon} {word}</b><span style={{ color: C.t2, overflowWrap: 'anywhere' }}>{x.text}</span></div>;
}

function Editor({ row, onDone }: { row: Row; onDone: () => void }) {
  const { h, e } = row;
  const [text, setText] = useState(() => {
    if (e && e.src !== 'auto') return e.thesis;
    const d = decisionLookup(readDecisions(), h.t, h.m);
    return [d?.reason, d?.bullCase].map((x) => x?.trim()).filter(Boolean).join(' ') || e?.thesis || '';
  });
  const [rules, setRules] = useState<ThesisTrigger[]>(() => (e?.triggers ?? (h.f ? draftOf(h.f, h.m).triggers : [])).map((x) => ({ ...x })));
  const [add, setAdd] = useState<TriggerKind | ''>('');
  const set = (id: string, p: Partial<ThesisTrigger>) => setRules((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const unitOf = (k: TriggerKind) => RULE_CHOICES.find((c) => c.kind === k);
  const bad = rules.some((r) => (unitOf(r.kind)?.unit ?? null) !== null && r.threshold == null) || rules.some((r) => r.kind === 'custom' && !r.note?.trim());
  const save = () => {
    const now = new Date().toISOString(), same = e && e.src !== 'auto' && e.base;
    // editing the words keeps the starting point; a first own reason starts from today's figures
    upsertThesis({ ticker: h.t, market: h.m, company: h.n, src: 'own', thesis: text.trim(), triggers: rules.map((r) => ({ ...r, label: ruleText(r, h.m) })), base: same ? e.base : h.f ?? undefined, ack: same ? e.ack : undefined, createdAt: now, updatedAt: now });
    onDone();
  };
  return <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
    <label style={{ display: 'grid', gap: 6, fontWeight: 700 }}>Why do you own {h.n}?
      <textarea value={text} onChange={(ev) => setText(ev.target.value)} rows={4} style={{ ...input, resize: 'vertical', lineHeight: 1.5, fontWeight: 400 }} /></label>
    <div><b>What would prove it wrong?</b>
      <div style={{ color: C.dim, fontSize: 13, marginTop: 2 }}>Mark the one rule your reason stands on as the main rule.</div>
      {rules.map((r) => { const c = unitOf(r.kind); return <div key={r.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '8px 0', borderTop: `1px solid ${C.line}`, marginTop: 6 }}>
        <label title="Main rule" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13, color: C.dim }}><input type="radio" name={`main-${row.key}`} checked={!!r.main} onChange={() => setRules((xs) => xs.map((x) => ({ ...x, main: x.id === r.id })))} />main</label>
        {r.kind === 'custom' ? <input aria-label="My own check" value={r.note ?? ''} placeholder="What will you check yourself?" onChange={(ev) => set(r.id, { note: ev.target.value })} style={{ ...input, flex: '1 1 240px' }} /> : <span style={{ flex: '1 1 200px' }}>{c?.add ?? ruleText(r, h.m)}</span>}
        {c && c.unit !== null && <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{r.kind === 'price' && (h.m === 'IN' ? '₹' : '$')}<input aria-label={`${c.add}: limit`} type="number" step="any" value={r.threshold ?? ''} onChange={(ev) => set(r.id, { threshold: ev.target.value === '' ? undefined : Number(ev.target.value) })} style={{ ...input, width: 96 }} />{c.unit}</span>}
        <button type="button" onClick={() => setRules((xs) => xs.filter((x) => x.id !== r.id))} style={{ ...btn, color: C.dim }}>Remove</button></div>; })}
      <select aria-label="Add a rule" value={add} onChange={(ev) => { const k = ev.target.value as TriggerKind, c = unitOf(k); if (c) setRules((xs) => [...xs, { id: newTriggerId(), kind: k, label: c.add, ...(c.start == null ? {} : { threshold: c.start }) }]); setAdd(''); }} style={{ ...input, marginTop: 8, maxWidth: '100%' }}>
        <option value="">+ Add a rule…</option>{RULE_CHOICES.filter((c) => c.kind === 'custom' || !rules.some((r) => r.kind === c.kind)).map((c) => <option key={c.kind} value={c.kind}>{c.add}</option>)}</select></div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <button type="button" onClick={save} disabled={!text.trim() || bad} style={{ ...primary, opacity: !text.trim() || bad ? 0.5 : 1 }}>Save my reason</button><button type="button" onClick={onDone} style={btn}>Cancel</button>
      {bad && <span style={{ color: C.warn, fontSize: 13 }}>Fill in every limit first.</span>}</div>
  </div>;
}

function Holding({ row, open, onOpen, phone }: { row: Row; open: boolean; onOpen: () => void; phone: boolean }) {
  const [edit, setEdit] = useState(false), { h, e, r } = row, t = encodeURIComponent(h.t), late = behind(h.f), links = [h.f?.guide?.url && ['Guidance source', h.f.guide.url], h.f?.event?.url && ['Business change source', h.f.event.url]].filter(Boolean) as [string, string][];
  // the stored entry (own or automatic) with one change; an automatic reason stays marked as automatic
  const keep = (p: Partial<ThesisEntry>) => { if (e) upsertThesis({ ...e, market: h.m, ticker: h.t, company: h.n, ...p }); };
  const restart = () => { if (!h.f || !e) return; if (r.own) keep({ base: h.f, ack: undefined }); else upsertThesis(entryOf(h, h.f, new Date().toISOString())); };
  return <div data-testid="thesis-row" data-state={r.state} style={{ borderTop: `1px solid ${C.line}` }}>
    <button type="button" aria-expanded={open} onClick={onOpen} style={{ display: 'grid', gridTemplateColumns: phone ? 'minmax(0,1fr) auto' : 'minmax(0,250px) 170px minmax(0,1fr) auto', gap: phone ? '4px 10px' : 14, width: '100%', padding: '12px 0', minHeight: 48, background: 'none', border: 0, color: C.t1, textAlign: 'left', cursor: 'pointer', fontSize: 14, fontFamily: 'inherit', lineHeight: 1.45 }}>
      <span style={{ overflowWrap: 'anywhere' }}><b style={{ fontSize: 15 }}>{h.m === 'IN' ? '🇮🇳' : '🇺🇸'} {h.n}</b><span style={{ color: C.dim, display: 'block', fontSize: 13 }}>{h.t}{row.held ? h.eur != null ? ` · ${eur(h.eur)}` : '' : ' · not in your book'} · {r.own ? 'your reason' : e ? 'automatic reason' : 'no reason'}</span></span>
      {phone && <span style={{ color: C.dim }}>{open ? '▴' : '▾'}</span>}
      <b style={{ color: COLOR[r.state], gridColumn: phone ? '1 / -1' : undefined }}>{STATE_WORD[r.state]}</b>
      <span style={{ color: C.t2, overflowWrap: 'anywhere', gridColumn: phone ? '1 / -1' : undefined }}>{r.line}</span>
      {!phone && <span style={{ color: C.dim }}>{open ? '▴' : '▾'}</span>}
    </button>
    {open && <div style={{ padding: phone ? '0 0 16px' : '0 0 18px 14px', fontSize: 14, lineHeight: 1.55 }}>
      {edit ? <Editor row={row} onDone={() => setEdit(false)} /> : <>
        {e ? <p style={{ margin: '0 0 4px', whiteSpace: 'pre-wrap', fontSize: 15 }}>{e.thesis}</p> : <p style={{ margin: 0, color: C.dim }}>No reason yet. {h.f ? 'The automatic one is written when all sources answer.' : 'We hold no figures for this company, so write it yourself.'}</p>}
        {e && <div style={{ color: C.dim, fontSize: 13, marginBottom: 8 }}>{r.own ? 'Your words' : 'Written automatically from the figures, not your words'}, {evDay((e.base?.at ?? e.createdAt).slice(0, 10))}{e.base?.q ? `, figures to ${e.base.q}` : ''}.</div>}
        {late && <div style={{ color: C.warn, marginBottom: 6 }}>⚠ {late}</div>}
        {r.rules.length > 0 && <b style={{ display: 'block', margin: '10px 0 6px' }}>What would end it</b>}
        {r.rules.map((x) => <RuleLine key={x.id} x={x} phone={phone} />)}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12, alignItems: 'center' }}>
          {r.live.length > 0 && <button type="button" onClick={() => keep({ ack: { ...(e?.ack || {}), ...ackAll(r) }, reviewedAt: new Date().toISOString() })} title="Quiet until the next result or filing" style={primary}>Seen, I keep it</button>}
          <button type="button" onClick={() => setEdit(true)} style={btn}>{r.own ? 'Edit my reason' : 'Write my own reason'}</button>
          {e && h.f && <button type="button" onClick={restart} title="Compare with today's figures from now on" style={btn}>{r.own ? 'Restart from today' : 'Draft again from today'}</button>}
          {r.own && <button type="button" onClick={() => { if (window.confirm(`Delete your reason for ${h.n}?`)) removeThesis(row.key); }} style={{ ...btn, color: C.bad }}>Delete</button>}
          <Link href={`/stock-sheet?ticker=${t}&market=${h.m}`} style={{ color: C.cyan, fontWeight: 700, padding: '8px 4px' }}>Company page</Link>
          {links.map(([w, u]) => <a key={w} href={u} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan, fontWeight: 700, padding: '8px 4px' }}>{w} ↗</a>)}
        </div></>}
    </div>}
  </div>;
}

export default function ThesisPage() {
  const phone = usePhone();
  const [book, setBook] = useState<ThesisBook | null>(null), [err, setErr] = useState(''), [own, setOwn] = useState<Record<string, ThesisEntry>>({}), [n, setN] = useState(0);
  const [mk, setMk] = useState<'ALL' | 'IN' | 'US'>('ALL'), [only, setOnly] = useState<ThesisState | null>(null), [open, setOpen] = useState<string | null>(null), [q, setQ] = useState('');
  const load = useCallback(() => setOwn(readTheses()), []);
  useEffect(() => { load(); window.addEventListener('thesis:updated', load); window.addEventListener('storage', load); return () => { window.removeEventListener('thesis:updated', load); window.removeEventListener('storage', load); }; }, [load]);
  useEffect(() => {
    let off = false; setErr('');
    const also = Object.entries(readTheses()).map(([k, e]) => (k.startsWith('US:') ? k : `${e.market ?? 'IN'}:${k}`)).join(',');
    fetch(`/api/v1/portfolio/thesis-check${also ? `?also=${encodeURIComponent(also)}` : ''}`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
      .then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok || !j?.ok) throw new Error(r.status === 401 ? 'Please sign in again.' : j?.error || 'The check could not be done just now.'); return j as ThesisBook; })
      .then((j) => { if (!off) setBook(j); }).catch((x) => { if (!off) setErr(/timed? ?out|abort/i.test(String(x?.message)) ? 'The check took too long.' : String(x?.message || x)); });
    return () => { off = true; };
  }, [n]);
  // a link from Home opens the company it names
  const want = useSearchParams()?.get('open') ?? null;
  useEffect(() => { if (want) setOpen(want.toUpperCase()); }, [want]);
  useEffect(() => { if (want && book) document.querySelector('[data-testid="thesis-row"] [aria-expanded="true"]')?.scrollIntoView({ block: 'center' }); }, [want, book]);

  const rows = useMemo<Row[]>(() => {
    if (!book) return [];
    const row = (h: HoldingFacts, auto: ThesisEntry | null, held: boolean): Row => { const key = thesisKey(h.m, h.t), e = own[key] ?? auto; return { key, h, e, held, r: e ? assess(e, h.f, h.m) : { state: 'blind', own: false, rules: [], live: [], unread: 0, line: h.f ? 'The automatic reason is not written yet.' : 'We hold no figures for this company, so nothing can be checked.' } }; };
    return [...book.rows.map((x) => row(x.h, x.auto, true)), ...book.extra.filter((h) => own[thesisKey(h.m, h.t)]).map((h) => row(h, null, false))]
      .sort((a, b) => Number(b.held) - Number(a.held) || STATE_ORDER.indexOf(a.r.state) - STATE_ORDER.indexOf(b.r.state) || (b.h.eur ?? 0) - (a.h.eur ?? 0));
  }, [book, own]);
  const inMk = rows.filter((x) => mk === 'ALL' || x.h.m === mk), heldRows = inMk.filter((x) => x.held);
  const count = (s: ThesisState) => heldRows.filter((x) => x.r.state === s).length, find = q.trim().toUpperCase();
  const shown = inMk.filter((x) => (find ? x.h.t.includes(find) || x.h.n.toUpperCase().includes(find) : !only || x.r.state === only || x.key === open));
  const mine = heldRows.filter((x) => x.r.own).length, bad = count('broken') + count('warn');

  return <div data-testid="thesis-page" style={{ padding: phone ? '14px 12px' : '20px 24px', color: C.t1, maxWidth: 1240, margin: '0 auto', display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 14 }}>
    <section style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'baseline' }}>
        <h1 style={{ margin: 0, fontSize: phone ? 21 : 24, fontWeight: 800, color: C.t0 }}>Why I own it</h1>
        {book && <b style={{ color: bad ? C.bad : book.failed.length ? C.warn : C.good }}>{bad ? `${bad} of ${heldRows.length} holdings need a look` : book.failed.length ? 'Nothing found, but the check is incomplete' : `No reason broke in ${heldRows.length} holdings`}</b>}
        <button type="button" onClick={() => setN((x) => x + 1)} style={{ ...btn, marginLeft: 'auto' }}>↻ Check again</button></div>
      <p style={{ margin: '6px 0 0', color: C.t2, fontSize: 14, lineHeight: 1.55 }}>Each holding has a reason and rules that would end it. They are checked against the newest results, guidance, debt and bankruptcy score. {book ? mine ? `${mine} of ${heldRows.length} reasons are your own words.` : 'All reasons are automatic so far: open a company to write your own.' : ''}</p>
      {book && book.failed.length > 0 && <div role="alert" style={{ marginTop: 8, color: C.warn }}>⚠ Not read just now: {book.failed.join(', ')}. Rules that need them cannot warn you until they answer.</div>}
      {book && book.left.length > 0 && <div style={{ marginTop: 6, color: C.dim, fontSize: 13 }}>Not covered, listed on another exchange: {book.left.join(', ')}.</div>}
      {err && <div role="alert" style={{ marginTop: 8, color: C.bad }}>{err}</div>}
    </section>
    {!book && !err && <div style={{ color: C.dim }}>Checking your holdings…</div>}
    {book && <section style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 12, padding: '14px 16px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
        {(['ALL', 'IN', 'US'] as const).map((m) => <button key={m} type="button" aria-pressed={mk === m} onClick={() => setMk(m)} style={{ ...btn, borderColor: mk === m ? C.cyan : C.line2, color: mk === m ? C.cyan : C.t2 }}>{m === 'ALL' ? 'Both' : m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</button>)}
        <input aria-label="Find a company" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a company" style={{ ...input, flex: '1 1 160px', maxWidth: 260 }} />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        {STATE_ORDER.filter((s) => count(s)).map((s) => <button key={s} type="button" aria-pressed={only === s} title={HELP[s]} onClick={() => setOnly(only === s ? null : s)} style={{ ...btn, borderColor: only === s ? C.cyan : C.line, background: only === s ? C.bg2 : 'transparent', fontWeight: 600 }}><b style={{ color: COLOR[s] }}>{count(s)}</b> {STATE_WORD[s]}</button>)}</div>
      {only && <div style={{ color: C.dim, fontSize: 13, marginBottom: 6 }}>{HELP[only]}</div>}
      {shown.map((x) => <Holding key={x.key} row={x} phone={phone} open={open === x.key} onOpen={() => setOpen(open === x.key ? null : x.key)} />)}
      {!shown.length && <div style={{ color: C.dim, padding: '12px 0' }}>{rows.length ? 'No company here.' : 'No holdings found.'}</div>}
      <p style={{ margin: '14px 0 0', color: C.dim, fontSize: 13, lineHeight: 1.55 }}>A rule breaks only on facts newer than the reason. What was already weak on the first day is shown, but does not warn. The starting limits (for example, sales growth under 15% for a fast grower) are simple round numbers, not tested on later prices; change them when you write your own reason. A broken reason is a prompt to look again, not an order to sell.</p>
    </section>}
  </div>;
}
