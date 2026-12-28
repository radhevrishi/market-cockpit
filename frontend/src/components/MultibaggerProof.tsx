'use client';
// zzz1473 / zzz1480 — "Tested with failed companies": what happened after each Multibagger grade, USA and India (lib/multibagger-proof).
import { useEffect, useState } from 'react';
import { headline, lossLine, signed, stateOf, winners, STATE_WORD, type MpBlock, type MpFile, type MpIn, type MpState } from '@/lib/multibagger-proof';

const COL: Record<MpState, string> = { BETTER: 'var(--mc-bullish)', WORSE: 'var(--mc-bearish)', NONE: 'var(--mc-text-2)', FEW: 'var(--mc-text-3)' };
const GRADES: [string, string][] = [['A', 'A+ and A'], ['B+', 'B+'], ['B', 'B'], ['C', 'C'], ['D', 'D'], ['all', 'All companies']];
const BANDS: [string, string][] = [['low', '80 and more (low)'], ['ok', '61 to 79'], ['weak', '41 to 60 (weak)'], ['danger', '40 and less (danger)']];
const mon = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const th = { padding: '4px 12px 4px 0', color: 'var(--mc-text-3)', fontWeight: 700, textAlign: 'right', whiteSpace: 'nowrap' } as const;
const td = { padding: '5px 12px 5px 0', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } as const;

function Table({ b, rows, first, lost = 'Bankrupt' }: { b: MpBlock; rows: [string, string][]; first: string; lost?: string }) {
  return (
    <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}>
      <thead><tr>{[first, 'Result', 'Against middle', 'Lost half', lost, 'Tripled', 'Doubled', 'Cases'].map((h, i) => <th key={h} style={{ ...th, textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(([k, name]) => {
        const s = b[k], st = stateOf(s), all = k === 'all';
        return (
          <tr key={k} style={{ borderTop: '1px solid var(--mc-border-1)' }}>
            <td style={{ ...td, textAlign: 'left', fontWeight: 700 }}>{name}</td>
            <td style={{ ...td, color: COL[st], fontWeight: 700 }}>{!s || all ? '' : STATE_WORD[st]}</td>
            <td style={td}>{!s || all ? '' : <><b>{signed(s.ex)}</b>{s.lo != null && s.hi != null && <span style={{ color: 'var(--mc-text-3)', display: 'block', fontSize: '0.92em' }}>{signed(s.lo)} to {signed(s.hi)}</span>}</>}</td>
            {s ? <><td style={td}>{s.half.toFixed(0)}%</td><td style={td}>{s.bk.toFixed(1)}%</td><td style={td}>{s.x3.toFixed(1)}%</td><td style={td}>{s.dbl.toFixed(0)}%</td><td style={td}>{s.n.toLocaleString('en-GB')}</td></>
              : <td colSpan={5} style={{ ...td, color: 'var(--mc-text-3)' }}>under 30 cases</td>}
          </tr>
        );
      })}</tbody>
    </table></div>
  );
}

const p = { margin: '0 0 8px', maxWidth: 820 } as const, small = { ...p, color: 'var(--mc-text-3)' } as const, h4 = { margin: '14px 0 4px', fontSize: 13, fontWeight: 800, color: 'var(--mc-text-1)' } as const;
const num = (n: number) => n.toLocaleString('en-GB');
const Hidden = ({ all, old }: { all: MpBlock[string]; old: MpBlock[string] }) => all && old ? <p style={p}>A test with only the companies still listed today would hide losses: {old.half.toFixed(0)}% lost half or more there, {all.half.toFixed(0)}% when the companies that disappeared are counted too.</p> : null;
const Reading = () => <p style={small}>“Against middle” compares each case with the middle result of all graded companies bought in the same year, in points. The small range under it is where the true figure most likely lies. “Lost half” means half or more. A grade counts as better or worse only when the whole range is on one side of zero.</p>;

function India({ d, h, at }: { d: MpIn; h: '1' | '3' | '5'; at: string }) {
  const { all, listed } = d.h[h], g = d.g;
  return (
    <>
      {g && <>
        <p style={p}>The live grade rules were run again on the accounts and prices known each 30 September, {g.from.slice(0, 4)} to {g.to.slice(0, 4)}, over {num(g.companies)} Indian companies worth ₹100 to ₹30,000 crore. They are a random sample of all companies traded at that time. {num(g.left)} of them are no longer traded today. Most other companies that disappeared were worth less than ₹100 crore and are not graded here.</p>
        <Table b={g.h[h].grades} rows={GRADES} first="Grade" lost="Struck off" />
        <p style={{ ...p, marginTop: 10 }}><b>{winners(g.h[h].grades)} {lossLine(g.h[h].loss)}</b></p>
        <Hidden all={g.h[h].grades.all} old={g.h[h].listed.all} />
        <h4 style={h4}>The forensic score over the same companies</h4>
        <Table b={g.h[h].danger} rows={BANDS} first="Forensic score" lost="Struck off" />
      </>}
      <h4 style={h4}>All Indian companies, without grades</h4>
      <p style={p}>{num(d.companies)} companies from the exchange’s own daily price files since {d.from}, {num(d.left)} of them no longer traded.</p>
      <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead><tr>{['Bought on 30 June', 'Middle', 'Lost half', 'Tripled', 'Doubled', 'Cases'].map((x, i) => <th key={x} style={{ ...th, textAlign: i ? 'right' : 'left' }}>{x}</th>)}</tr></thead>
        <tbody>{([['With the companies that disappeared', all], ['Only companies still listed today', listed]] as const).map(([name, s]) => (
          <tr key={name} style={{ borderTop: '1px solid var(--mc-border-1)' }}><td style={{ ...td, textAlign: 'left', fontWeight: 700, whiteSpace: 'normal', minWidth: 130 }}>{name}</td><td style={td}>{signed(s.med)}%</td><td style={td}>{s.half.toFixed(0)}%</td><td style={td}>{s.x3.toFixed(1)}%</td><td style={td}>{s.dbl.toFixed(0)}%</td><td style={td}>{num(s.n)}</td></tr>
        ))}</tbody>
      </table></div>
      <p style={{ margin: '8px 0', maxWidth: 820 }}>So every India test that uses only today’s companies looks too good by about {(listed.med - all.med).toFixed(0)} points after {h} year{h === '1' ? '' : 's'}.</p>
      {g && <>
        <h4 style={h4}>How to read this</h4>
        <Reading />
        <p style={small}>Quarterly results of past years are not available, so the last full year stands in for the latest quarter. Checked on {num(g.agree.n)} companies where both were known: {g.agree.same}% got the same grade, {g.agree.near}% the same or one step away. {h === '5' ? 'After five years the result of grade B changes with that stand-in, so do not rely on it. ' : ''}Dividends and trading costs are not counted. A share that was struck off or came back with new shares counts as a total loss, one that simply stopped trading is counted 55% below its last price, a bought company keeps its last price. Shareholding is known from 2017 on. Pledged shares and expense details of the past are not known. Banks and lenders are left out. Accounts: public company pages of screener.in. Test date: {at}.</p>
      </>}
    </>
  );
}

export default function MultibaggerProof({ market }: { market: 'IN' | 'US' }) {
  const [f, setF] = useState<MpFile | null>(null), [open, setOpen] = useState(false), [h, setH] = useState<'1' | '3' | '5'>('3');
  useEffect(() => { let on = true; import('@/data/multibagger-proof.json').then((j) => on && setF(j.default as unknown as MpFile)).catch(() => {}); return () => { on = false; }; }, []);
  if (!f) return null;
  const u = f.us, H = u.h[h];
  return (
    <details data-testid="multibagger-proof" onToggle={(e) => setOpen(e.currentTarget.open)} style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--mc-text-2)', margin: '6px 0', minWidth: 0, maxWidth: '100%' }}>
      <summary style={{ cursor: 'pointer' }}><b>Tested with failed companies.</b> {headline(f, market)}</summary>
      {open && <div style={{ padding: '6px 0 4px 14px' }}>
        <div role="group" aria-label="Years after the grade" style={{ display: 'flex', gap: 6, margin: '0 0 8px', flexWrap: 'wrap' }}>
          {(['1', '3', '5'] as const).map((y) => <button key={y} type="button" aria-pressed={h === y} onClick={() => setH(y)} style={{ fontSize: 12.5, fontWeight: 700, padding: '5px 12px', borderRadius: 7, cursor: 'pointer', color: h === y ? 'var(--mc-text-1)' : 'var(--mc-text-3)', background: h === y ? 'var(--mc-bg-3)' : 'transparent', border: '1px solid var(--mc-border-1)' }}>After {y} year{y === '1' ? '' : 's'}</button>)}
        </div>
        {market === 'IN' && f.in ? <India d={f.in} h={h} at={f.at} /> : <>
        <p style={p}>The live grade rules were run again as on past dates, {mon(u.from)} to {mon(u.to)}, over {u.companies.toLocaleString('en-GB')} US companies worth $20 million to $10 billion. {u.bankrupt.toLocaleString('en-GB')} of them went bankrupt, and only {u.listed.toLocaleString('en-GB')} are still listed today.</p>
        <Table b={H.grades} rows={GRADES} first="Grade" />
        <p style={{ ...p, marginTop: 10 }}><b>{winners(H.grades)}</b></p>
        <Hidden all={H.grades.all} old={H.listed.all} />
        <h4 style={h4}>The forensic score over the same companies</h4>
        <Table b={H.danger} rows={BANDS} first="Forensic score" />
        <h4 style={h4}>How to read this</h4>
        <Reading />
        <p style={small}>Prices come once a year from the market value each company states in its yearly report, corrected for new shares. Dividends and trading costs are not counted. A bankruptcy counts as a total loss. A company that stopped reporting without a buyer is counted 55% below its last value. A bought company keeps its last value, so the takeover gain is missing. Other assumptions (total loss when a company goes silent, or 25% more for bought companies) gave the same better / worse results. Analyst ratings and short price moves were not known for the past, so past grades are close to the live ones, not identical. Banks and property trusts are left out. Test date: {f.at}.</p>
        </>}
      </div>}
    </details>
  );
}
