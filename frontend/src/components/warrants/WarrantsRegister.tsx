'use client';
// zzz1331 — 🎟️ Warrants: one row per company warrant / preferential issue, with where it is (board → approval →
// allotment → conversion), whether the price is above the warrant price ("in the money"), the money paid and still to
// come, the 18-month deadline and a plain verdict. Data: /api/v1/concall-intel/warrant-feed (NSE + BSE filings, PDFs
// read for issue price / allottees), grouped by lib/warrant-register.
import { PhoneMore } from '@/components/PhoneMore';
import ListRecord from '@/components/ListRecord';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { PhoneFold } from '@/components/PhoneFold';
import { usePhone } from '@/lib/use-phone';
import { buildWarrantRegister, STAGE_LABEL, VERDICT_LABEL, type IssueVerdict, type RegisterFiling, type WarrantIssue, type WarrantStage } from '@/lib/warrant-register';

const C = { bg: 'var(--mc-bg-1)', bg2: 'var(--mc-bg-2)', border: 'var(--mc-border-1)', border2: 'var(--mc-border-2)', text: 'var(--mc-text-1)', text2: 'var(--mc-text-2)', muted: 'var(--mc-text-3)', dim: 'var(--mc-text-4)', green: 'var(--mc-bullish)', red: 'var(--mc-bearish)', amber: 'var(--mc-warn)', cyan: 'var(--mc-cyan)' };
const VCOL: Record<IssueVerdict, string> = { STRONG: C.green, GOOD: C.cyan, WATCH: C.amber, WEAK: C.muted, RISK: C.red };
const STAGES: WarrantStage[] = ['PROPOSED', 'APPROVED', 'IN_PRINCIPLE', 'ALLOTTED', 'CONVERTED', 'LAPSED'];
const LS = 'mc:warrants:v1';

const cr = (v: number | null) => (v == null ? '—' : `₹${v >= 100 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(1)} Cr`);
const rs = (v: number | null) => (v == null ? '—' : `₹${v >= 1000 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(v >= 100 ? 0 : 1)}`);
const pct = (v: number | null, sign = true) => (v == null ? '—' : `${sign && v > 0 ? '+' : ''}${v.toFixed(0)}%`);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : '—');
const chip = (on: boolean, col = C.cyan): React.CSSProperties => ({ fontSize: 12, fontWeight: on ? 900 : 700, padding: '3px 10px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${on ? col : C.border2}`, color: on ? col : C.text2, background: on ? `color-mix(in srgb, ${col} 12%, transparent)` : 'transparent' });
const th: React.CSSProperties = { padding: '7px 8px', fontSize: 11.5, color: C.dim, fontWeight: 800, textAlign: 'right', whiteSpace: 'nowrap', borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, background: C.bg };
const td: React.CSSProperties = { padding: '7px 8px', fontSize: 13, textAlign: 'right', borderBottom: `1px solid ${C.border}`, verticalAlign: 'top' };

type View = 'register' | 'money' | 'learn';
interface Prefs { days: number; verdicts: IssueVerdict[]; stages: WarrantStage[]; promoterOnly: boolean; itmOnly: boolean; warrantsOnly: boolean; smallMid: boolean }
// zzz1360: the owner's small/mid line (India ₹30,000 Cr). A company with no known market value stays in the list.
const SMALL_MID_MAX_CR = 30_000;
const DEF: Prefs = { days: 180, verdicts: [], stages: [], promoterOnly: false, itmOnly: false, warrantsOnly: true, smallMid: true };

export default function WarrantsRegister() {
  const [view, setView] = useState<View>('register');
  const [p, setP] = useState<Prefs>(DEF);
  const [raw, setRaw] = useState<{ filings: RegisterFiling[]; generated_at?: string; count_total?: number; count_unchecked?: number; building?: boolean; error?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [showUnread, setShowUnread] = useState(false);
  const phone = usePhone();
  const [sort, setSort] = useState<'verdict' | 'itm' | 'size' | 'deadline' | 'recent'>('verdict');

  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(LS) || 'null'); if (s) setP({ ...DEF, ...s }); } catch {} }, []);
  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify(p)); } catch {} }, [p]);

  // only the newest request may write (switching 45 → 180 days quickly must not show the older window); an error keeps the
  // last good table; a cold window answers "building" and is asked again until it is ready (at most 6 times)
  const reqId = useRef(0);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const load = useCallback(async (days: number, attempt = 0) => {
    const id = ++reqId.current;
    if (retry.current) { clearTimeout(retry.current); retry.current = null; }
    setLoading(true);
    try {
      const r = await fetch(`/api/v1/concall-intel/warrant-feed?days=${days}&threshold=0`, { cache: 'no-store', signal: AbortSignal.timeout(45_000) });
      if (id !== reqId.current) return;
      if (!r.ok) { setRaw((prev) => ({ ...(prev || { filings: [] }), error: `The filings could not be loaded (HTTP ${r.status}) — showing the last good list.` })); return; }
      const j = await r.json();
      if (id !== reqId.current) return;
      // a "building" answer for a new window must not wipe the list already on screen
      setRaw((prev) => (j?.building && prev?.filings?.length && !j.filings?.length ? { ...prev, building: true, error: undefined } : j));
      if (j?.building && attempt < 6) retry.current = setTimeout(() => load(days, attempt + 1), 25_000);
    } catch (e: any) {
      if (id !== reqId.current) return;
      setRaw((prev) => ({ ...(prev || { filings: [] }), error: e?.name === 'TimeoutError' ? 'The filings are still being read — try again in a minute.' : String(e?.message || e) }));
    } finally { if (id === reqId.current) setLoading(false); }
  }, []);
  useEffect(() => { load(p.days); }, [p.days, load]);
  useEffect(() => () => { if (retry.current) clearTimeout(retry.current); }, []);

  const all = useMemo(() => buildWarrantRegister(raw?.filings || []), [raw]);
  // market value (₹ Cr) from the stock-screener snapshot, slim answer, 80 names a call
  const [mcap, setMcap] = useState<Record<string, number>>({});
  const symKey = useMemo(() => Array.from(new Set(all.map((x) => x.symbol))).sort().join(','), [all]);
  useEffect(() => {
    if (!symKey) return;
    const syms = symKey.split(',').filter((t) => !(t in mcap));
    if (!syms.length) return;
    let live = true;
    const parts: string[][] = [];
    for (let i = 0; i < syms.length; i += 80) parts.push(syms.slice(i, i + 80));
    Promise.all(parts.map((c) => fetch(`/api/v1/stock-screener?market=IN&tickers=${encodeURIComponent(c.join(','))}`, { signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null)))
      .then((answers) => {
        if (!live) return;
        const add: Record<string, number> = {};
        for (const j of answers) for (const r of (j?.rows || [])) if (r?.t && typeof r.mc === 'number' && r.mc > 0) add[String(r.t).toUpperCase()] = r.mc;
        if (Object.keys(add).length) setMcap((m) => ({ ...m, ...add }));
      });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symKey]);
  const isLarge = useCallback((sym: string) => (mcap[sym] ?? 0) > SMALL_MID_MAX_CR, [mcap]);
  const largeCount = useMemo(() => all.filter((x) => !x.sharesOnly && isLarge(x.symbol)).length, [all, isLarge]);
  const rows = useMemo(() => {
    const qq = q.trim().toUpperCase();
    let r = all.filter((x) =>
      (!p.warrantsOnly || !x.sharesOnly) &&
      (!p.verdicts.length || p.verdicts.includes(x.verdict)) &&
      (!p.stages.length || p.stages.includes(x.stage)) &&
      (!p.promoterOnly || x.promoter) &&
      (!p.smallMid || !isLarge(x.symbol)) &&
      (!p.itmOnly || (x.inTheMoneyPct ?? -1) >= 0) &&
      (!qq || x.symbol.includes(qq) || x.company.toUpperCase().includes(qq)));
    const n = (v: number | null, d = -Infinity) => (v == null ? d : v);
    if (sort === 'itm') r = [...r].sort((a, b) => n(b.inTheMoneyPct) - n(a.inTheMoneyPct));
    if (sort === 'size') r = [...r].sort((a, b) => n(b.sizeCr) - n(a.sizeCr));
    if (sort === 'deadline') r = [...r].sort((a, b) => n(a.daysLeft, Infinity) - n(b.daysLeft, Infinity));
    if (sort === 'recent') r = [...r].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
    return r;
  }, [all, p, q, sort, isLarge]);

  // zzz1438 — an issue whose price or size could not be read has no verdict to compare; it used to fill most of the list as "Watch".
  const read = useMemo(() => rows.filter((x) => x.issuePrice != null), [rows]);
  const unread = useMemo(() => rows.filter((x) => x.issuePrice == null), [rows]);
  const shown = showUnread ? [...read, ...unread] : read;

  const stats = useMemo(() => {
    const w = all.filter((x) => !x.sharesOnly);
    const by = (v: IssueVerdict) => w.filter((x) => x.verdict === v).length;
    return {
      issues: w.length, sharesOnly: all.length - w.length, strong: by('STRONG'), good: by('GOOD'), risk: by('RISK'),
      promoter: w.filter((x) => x.promoter).length,
      itm: w.filter((x) => (x.inTheMoneyPct ?? -1) >= 0).length,
      toCome: w.reduce((a, x) => a + (x.daysLeft != null && x.daysLeft < 0 ? 0 : x.balanceCr || 0), 0),   // a passed deadline is not money to come
      soon: w.filter((x) => x.daysLeft != null && x.daysLeft <= 120 && x.daysLeft >= 0).length,
    };
  }, [all]);

  const emptyText = loading ? 'Loading…' : unread.length ? 'No issue with readable terms matches these filters.' : all.length ? 'No issue matches these filters.' : 'No warrant filings in this window yet.';

  const toggle = <K extends 'verdicts' | 'stages'>(k: K, v: Prefs[K][number]) => setP((s) => ({ ...s, [k]: (s[k] as any[]).includes(v) ? (s[k] as any[]).filter((x) => x !== v) : [...(s[k] as any[]), v] }));

  return (
    <div style={{ padding: phone ? '14px 12px' : '18px 22px', color: C.text, maxWidth: 1400, margin: '0 auto', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 900 }}>🎟️ Warrants</h1>
        <div style={{ fontSize: 13, color: C.muted, marginTop: 3, lineHeight: 1.5 }}>
          Every preferential warrant issue on NSE / BSE, one row per company: where it is, whether today&apos;s price is above the warrant price, the money paid and still to come, and the conversion deadline.
          A buyer pays 25% now and 75% within 18 months — they only pay the rest if the share is worth more than the warrant price.
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {([['register', '📋 Register'], ['money', '💰 Money coming in'], ['learn', '📚 How to read it']] as const).map(([id, l]) => <button key={id} type="button" onClick={() => setView(id)} style={{ ...chip(view === id), fontSize: 13, padding: '5px 12px' }}>{l}</button>)}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: C.dim }}>Window</span>
        {[45, 90, 180].map((d) => <button key={d} type="button" onClick={() => setP((s) => ({ ...s, days: d }))} style={chip(p.days === d)}>{d} days</button>)}
        <button type="button" onClick={() => load(p.days)} disabled={loading} style={chip(false)}>{loading ? 'Loading…' : '↻ Refresh'}</button>
      </div>

      <ListRecord market="IN" ids={['wr:good', 'wr:risk']} />

      {/* summary strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        {[
          ['Warrant issues', String(stats.issues), C.text, `${raw?.count_total?.toLocaleString('en-IN') ?? '—'} filings read${stats.sharesOnly ? ` · ${stats.sharesOnly} share-only preferential` : ''}`],
          ['★ Strong / Good', `${stats.strong} / ${stats.good}`, C.green, 'Promoter money, priced at / above market, in the money'],
          ['Promoter-backed', String(stats.promoter), C.cyan, 'Promoter group pays for warrants'],
          ['In the money', String(stats.itm), C.green, 'Price above the warrant price today'],
          ['Money still to come', cr(stats.toCome), C.cyan, '75% balance due on conversion'],
          ['Red flags', `${stats.risk}`, C.red, `${stats.soon} with ≤120 days to convert`],
        ].map(([l, v, col, sub]) => (
          <div key={l} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 10px', background: C.bg }}>
            <div style={{ fontSize: 11, color: C.dim, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.4 }}>{l}</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: col }}>{v}</div>
            <div style={{ fontSize: 11.5, color: C.muted }}>{sub}</div>
          </div>
        ))}
      </div>

      {raw?.building && <div style={{ fontSize: 13, color: C.amber }}>Reading the {p.days}-day filings for the first time — this page asks again by itself in 25 seconds.</div>}
      {raw?.error && <div style={{ fontSize: 13, color: C.red }}>⚠ {raw.error}</div>}

      {view === 'register' && (
        <>
          <PhoneFold label="Filters and sort" note={`${read.length} issues`}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: C.dim, fontWeight: 800 }}>Verdict</span>
            {(['STRONG', 'GOOD', 'WATCH', 'WEAK', 'RISK'] as IssueVerdict[]).map((v) => <button key={v} type="button" onClick={() => toggle('verdicts', v)} style={chip(p.verdicts.includes(v), VCOL[v])}>{VERDICT_LABEL[v]}</button>)}
            <span style={{ fontSize: 12, color: C.dim, fontWeight: 800, marginLeft: 8 }}>Stage</span>
            {STAGES.map((s) => <button key={s} type="button" onClick={() => toggle('stages', s)} style={chip(p.stages.includes(s))}>{STAGE_LABEL[s]}</button>)}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" onClick={() => setP((s) => ({ ...s, smallMid: !s.smallMid }))} style={chip(p.smallMid)} title="Leaves out companies worth more than ₹30,000 Cr (from our stock-screener data). A company with no known value stays in.">Small + mid only{largeCount ? ` (${largeCount} large hidden)` : ''}</button>
            <button type="button" onClick={() => setP((s) => ({ ...s, promoterOnly: !s.promoterOnly }))} style={chip(p.promoterOnly)}>Promoter-backed only</button>
            <button type="button" onClick={() => setP((s) => ({ ...s, itmOnly: !s.itmOnly }))} style={chip(p.itmOnly)}>In the money only</button>
            <button type="button" onClick={() => setP((s) => ({ ...s, warrantsOnly: !s.warrantsOnly }))} style={chip(!p.warrantsOnly)}>Include share-only preferential issues</button>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search company" style={{ fontSize: 13, padding: '4px 10px', borderRadius: 6, border: `1px solid ${C.border2}`, background: C.bg2, color: C.text, minWidth: 180 }} />
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 12, color: C.dim }}>Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as any)} style={{ fontSize: 12.5, padding: '3px 6px', background: C.bg2, color: C.text, border: `1px solid ${C.border2}`, borderRadius: 6 }}>
              <option value="verdict">Verdict, then score</option><option value="itm">Most in the money</option><option value="size">Largest issue</option><option value="deadline">Nearest deadline</option><option value="recent">Newest filing</option>
            </select>
          </div>
          </PhoneFold>

          {phone ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <PhoneMore items={shown}>{(part) => part.map((x) => <IssueCard key={x.symbol} x={x} open={open === x.symbol} onToggle={() => setOpen(open === x.symbol ? null : x.symbol)} />)}</PhoneMore>
              {!shown.length && <div style={{ padding: 20, textAlign: 'center', color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8 }}>{emptyText}</div>}
            </div>
          ) : (
          <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 8, maxHeight: '72vh' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={{ ...th, textAlign: 'left' }}>Company</th>
                <th style={{ ...th, textAlign: 'left' }} title="Score 0–100: promoter money 30, in the money 25, priced vs market 15, stage 10, business momentum 10, use of money 10. Red flags override.">Verdict</th>
                <th style={{ ...th, textAlign: 'left' }}>Stage</th>
                <th style={th} title="Price per warrant (= per share on conversion)">Warrant price</th>
                <th style={th}>Price now</th>
                <th style={th} title="Price now ÷ warrant price − 1. Above 0: holders gain by converting.">In the money</th>
                <th style={th}>Issue size</th>
                <th style={th} title="25% paid at allotment · 75% still to come on conversion">Paid · to come</th>
                <th style={th} title="Allotment + 18 months (SEBI ICDR Reg 162)">Convert by</th>
                <th style={{ ...th, textAlign: 'left' }}>Who · use</th>
                <th style={th}>Last filing</th>
              </tr></thead>
              <tbody>
                {shown.map((x) => <IssueRow key={x.symbol} x={x} open={open === x.symbol} onToggle={() => setOpen(open === x.symbol ? null : x.symbol)} />)}
                {!shown.length && <tr><td colSpan={11} style={{ ...td, textAlign: 'center', color: C.muted, padding: 24 }}>{emptyText}</td></tr>}
              </tbody>
            </table>
          </div>
          )}
          {unread.length > 0 && (
            <button type="button" data-testid="warrants-unread" onClick={() => setShowUnread((v) => !v)} style={{ ...chip(showUnread), justifySelf: 'start', borderRadius: 8, padding: '8px 12px', textAlign: 'left', minHeight: 40 }}>
              {showUnread ? '▾ Hide' : '▸ Show'} {unread.length} more where the filing does not state the warrant price (or it could not be read)
            </button>
          )}
          <div style={{ fontSize: 11.5, color: C.dim, lineHeight: 1.5 }}>
            {shown.length} of {all.length} shown. Source: NSE / BSE filings{raw?.generated_at ? `, read ${new Date(raw.generated_at).toLocaleString('en-IN')}` : ''}. Issue price, allottees and use of money come from the filing PDFs; the newest filings are read first, so an older row can show “—”.
            {raw?.count_unchecked ? ` ${raw.count_unchecked} board-meeting outcomes were not opened in this pass and may hide more issues.` : ''} Not advice: check the filing before acting.
          </div>
        </>
      )}

      {view === 'money' && <MoneyView all={all} />}
      {view === 'learn' && <LearnView />}
    </div>
  );
}

function IssueRow({ x, open, onToggle }: { x: WarrantIssue; open: boolean; onToggle: () => void }) {
  const itmCol = x.inTheMoneyPct == null ? C.muted : x.inTheMoneyPct >= 10 ? C.green : x.inTheMoneyPct >= 0 ? C.cyan : C.red;
  const dlCol = x.daysLeft == null ? C.muted : x.daysLeft <= 120 ? C.amber : C.text2;
  return (
    <>
      <tr onClick={onToggle} style={{ cursor: 'pointer', background: open ? C.bg2 : undefined }}>
        <td style={{ ...td, textAlign: 'left', maxWidth: 240 }}>
          <Link href={`/charts?ticker=${encodeURIComponent(x.symbol)}&market=IN`} onClick={(e) => e.stopPropagation()} style={{ color: C.text, fontWeight: 900, textDecoration: 'none' }}>{x.symbol}</Link>
          <div style={{ fontSize: 11.5, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.company}{x.sharesOnly ? ' · shares only' : ''}</div>
        </td>
        <td style={{ ...td, textAlign: 'left', whiteSpace: 'nowrap' }}><span style={{ color: VCOL[x.verdict], fontWeight: 900 }}>{VERDICT_LABEL[x.verdict]}</span> <span style={{ color: C.dim, fontSize: 11.5 }}>{x.incomplete ? '' : x.score}</span>{x.incomplete && <div style={{ fontSize: 11, color: C.muted }}>terms not read yet</div>}</td>
        <td style={{ ...td, textAlign: 'left', whiteSpace: 'nowrap', fontSize: 12.5 }}>{STAGE_LABEL[x.stage]}</td>
        <td style={td}>{rs(x.issuePrice)}</td>
        <td style={td}>{rs(x.cmp)}</td>
        <td style={{ ...td, color: itmCol, fontWeight: 800 }}>{pct(x.inTheMoneyPct)}</td>
        <td style={td}>{cr(x.sizeCr)}{x.sizeConflict && <div style={{ fontSize: 11, color: C.amber }}>check: warrants × price = {cr(x.sizeConflict.worked)}</div>}</td>
        <td style={{ ...td, fontSize: 12.5 }}>{x.upfrontCr != null ? `${cr(x.upfrontCr)} · ${cr(x.balanceCr)}` : '—'}</td>
        <td style={{ ...td, color: dlCol, whiteSpace: 'nowrap' }}>{x.deadline ? <>{day(x.deadline)}<div style={{ fontSize: 11 }}>{x.daysLeft == null ? '' : x.daysLeft >= 0 ? `${x.daysLeft} days` : 'deadline passed'}</div></> : '—'}</td>
        <td style={{ ...td, textAlign: 'left', fontSize: 12.5 }}>{x.promoter ? <span style={{ color: C.green, fontWeight: 800 }}>Promoter{x.promoterPct != null ? ` ${Math.round(x.promoterPct)}%` : ''}</span> : x.externalInvestor ? 'Investor' : <span style={{ color: C.muted }}>Not named</span>}<div style={{ color: C.muted, fontSize: 11.5 }}>{x.capitalUse === 'UNKNOWN' ? '' : x.capitalUse.replace(/_/g, ' ').toLowerCase()}</div></td>
        <td style={{ ...td, whiteSpace: 'nowrap', fontSize: 12.5 }}>{day(x.lastSeen)}</td>
      </tr>
      {open && (
        <tr><td colSpan={11} style={{ ...td, textAlign: 'left', background: C.bg2 }}>
          <IssueDetail x={x} />
        </td></tr>
      )}
    </>
  );
}

function IssueDetail({ x }: { x: WarrantIssue }) {
  return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 16 }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 900, color: C.dim, marginBottom: 4 }}>WHY THIS VERDICT</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.55 }}>{x.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>
                {x.warrants ? `${x.warrants.toLocaleString('en-IN')} warrants. ` : ''}
                {x.sharesConverted ? `${x.sharesConverted.toLocaleString('en-IN')} shares already converted. ` : ''}
                {x.perf90dPct != null ? `Share ${pct(x.perf90dPct)} in 90 days, ${x.offHighPct != null ? `${Math.abs(x.offHighPct).toFixed(0)}% under its 52-week high` : ''}.` : ''}
              </div>
              {x.redFlags.length > 0 && <div style={{ fontSize: 12.5, color: C.red, marginTop: 6 }}>⚠ {x.redFlags.join(' · ')}</div>}
            </div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 900, color: C.dim, marginBottom: 4 }}>FILINGS</div>
              {x.timeline.map((e, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, fontSize: 12.5, padding: '2px 0' }}>
                  <span style={{ color: C.dim, minWidth: 70 }}>{day(e.date)}</span>
                  <span style={{ color: C.cyan, minWidth: 140, fontWeight: 800 }}>{e.stage ? STAGE_LABEL[e.stage] : 'Related'}</span>
                  {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ color: C.text2 }}>{(e.detail || e.subject).slice(0, 170)}</a> : <span style={{ color: C.text2 }}>{(e.detail || e.subject).slice(0, 170)}</span>}
                </div>
              ))}
            </div>
          </div>
  );
}

// zzz1438 — phone: the eleven-column table needed four screens of sideways scrolling.
function IssueCard({ x, open, onToggle }: { x: WarrantIssue; open: boolean; onToggle: () => void }) {
  const itmCol = x.inTheMoneyPct == null ? C.muted : x.inTheMoneyPct >= 0 ? C.green : C.red;
  const cell = (l: string, v: React.ReactNode, col = C.text) => <div><div style={{ fontSize: 11.5, color: C.muted }}>{l}</div><div style={{ fontSize: 14, fontWeight: 800, color: col }}>{v}</div></div>;
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, background: C.bg }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <Link href={`/charts?ticker=${encodeURIComponent(x.symbol)}&market=IN`} style={{ color: C.text, fontWeight: 900, fontSize: 16, textDecoration: 'none' }}>{x.symbol}</Link>
          <div style={{ fontSize: 12.5, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.company}</div>
        </div>
        <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
          <div style={{ color: VCOL[x.verdict], fontWeight: 900, fontSize: 14 }}>{x.issuePrice == null ? 'Price not stated' : `${VERDICT_LABEL[x.verdict]} ${x.score}`}</div>
          <div style={{ fontSize: 12.5, color: C.text2 }}>{STAGE_LABEL[x.stage]}</div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px 8px', marginTop: 10 }}>
        {cell('Warrant price', rs(x.issuePrice))}{cell('Price now', rs(x.cmp))}{cell('In the money', pct(x.inTheMoneyPct), itmCol)}
        {cell(x.sizeConflict ? 'Issue size (filing)' : 'Issue size', cr(x.sizeCr))}{x.sizeConflict && cell('Warrants × price', cr(x.sizeConflict.worked), C.amber)}{cell('Still to come', cr(x.balanceCr))}{cell('Convert by', day(x.deadline), x.daysLeft != null && x.daysLeft <= 120 ? C.amber : C.text)}
      </div>
      <button type="button" onClick={onToggle} aria-expanded={open} style={{ marginTop: 10, width: '100%', minHeight: 40, border: `1px solid ${C.border2}`, borderRadius: 8, background: 'transparent', color: C.text2, font: 'inherit', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>{open ? 'Close' : `${x.promoter ? 'Promoter pays · ' : ''}Why and filings`}</button>
      {open && <div style={{ marginTop: 10, overflowWrap: 'anywhere' }}><IssueDetail x={x} /></div>}
    </div>
  );
}

function MoneyView({ all }: { all: WarrantIssue[] }) {
  const paid = all.filter((x) => !x.sharesOnly && (x.stage === 'ALLOTTED' || x.stage === 'CONVERTED') && x.balanceCr != null).sort((a, b) => (b.balanceCr || 0) - (a.balanceCr || 0));
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.55 }}>Issues already allotted: the 75% balance the company receives when holders convert. In the money and close to the deadline usually means the cash arrives soon; under water means it may never come. Issues where the filing does not say how much was converted, or where its total does not fit warrants × price, are left out.</div>
      <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 8 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Company', 'Still to come', 'Paid so far', 'In the money', 'Days left', 'Converted shares', 'Verdict'].map((h, i) => <th key={h} style={{ ...th, textAlign: i === 0 || i === 6 ? 'left' : 'right' }}>{h}</th>)}</tr></thead>
          <tbody>
            {paid.map((x) => (
              <tr key={x.symbol}>
                <td style={{ ...td, textAlign: 'left', fontWeight: 900 }}>{x.symbol} <span style={{ color: C.muted, fontWeight: 400, fontSize: 12 }}>{x.company}</span></td>
                <td style={{ ...td, color: C.cyan, fontWeight: 800 }}>{cr(x.balanceCr)}</td>
                <td style={td}>{cr(x.upfrontCr)}</td>
                <td style={{ ...td, color: (x.inTheMoneyPct ?? 0) >= 0 ? C.green : C.red }}>{pct(x.inTheMoneyPct)}</td>
                <td style={{ ...td, color: x.daysLeft != null && x.daysLeft <= 120 ? C.amber : C.text2 }}>{x.daysLeft ?? '—'}</td>
                <td style={td}>{x.sharesConverted?.toLocaleString('en-IN') ?? '—'}</td>
                <td style={{ ...td, textAlign: 'left', color: VCOL[x.verdict], fontWeight: 900 }}>{VERDICT_LABEL[x.verdict]}</td>
              </tr>
            ))}
            {!paid.length && <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: C.muted }}>No allotted issue with a known size in this window — try 180 days.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LearnView() {
  const box: React.CSSProperties = { border: `1px solid ${C.border}`, borderRadius: 8, padding: '10px 14px', background: C.bg, fontSize: 13.5, lineHeight: 1.6 };
  return (
    <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
      <div style={box}><b>What a warrant is.</b> A right to buy new shares later at a price fixed today. The buyer pays at least 25% now and the other 75% when converting, within 18 months. If they do not convert, the 25% is lost. The price cannot be below a SEBI formula floor (average price of recent weeks).</div>
      <div style={box}><b>Why promoters matter.</b> When the promoter group pays cash for warrants, the people who know the business best are putting in their own money at today&apos;s price. Third-party-only issues are weaker; a deep discount to the market is a warning.</div>
      <div style={box}><b>In the money.</b> Warrant price ₹100, share now ₹130 → +30% in the money: the holder gains ₹30 a share by converting, so the 75% balance will very likely be paid. Share at ₹80 → −20%: the holder may walk away, and the company does not get the cash.</div>
      <div style={box}><b>Worked example.</b> 1 crore warrants at ₹100 = ₹100 Cr issue. At allotment the company gets ₹25 Cr. Over the next 18 months it gets the other ₹75 Cr as holders convert. If 40 lakh are converted, ₹30 Cr has come in and ₹45 Cr is still to come.</div>
      <div style={box}><b>The stages.</b> Board proposes → shareholders approve (EGM or postal ballot) → the exchange gives in-principle approval → warrants are allotted (25% paid) → conversions (75% paid, often in parts) → or lapse.</div>
      <div style={box}><b>The verdict.</b> Score out of 100: promoter money 30, in the money 25, priced vs market 15, how far along 10, business momentum 10, use of money (new capacity best) 10. A red flag (lapsed, under water near the deadline, governance) overrides the score. It is a starting point, not a call: open the filing.</div>
    </div>
  );
}
