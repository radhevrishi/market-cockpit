'use client';
// zzz1429 — below the Raise board: what happened after raises and cuts, which parts of the score told the difference, sectors, data checks.
import React from 'react';
import { R, box } from './gu-tokens';
import { sgn, tone, day } from './GuBoard';
import { STATUS_WORD, type SignalStatus } from '@/lib/signal-stats';
import type { GbCell, GbMarket, GbPayload } from '@/lib/guidance-board/types';

const ST: Record<SignalStatus, string> = { WORKS: R.green, NO_EDGE: R.dim, RETIRED: R.red, EARLY: R.amber };
const th: React.CSSProperties = { textAlign: 'left', fontSize: 11.5, color: R.dim, fontWeight: 700, padding: '6px 10px', borderBottom: `1px solid ${R.border}`, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '7px 10px', borderBottom: `1px solid ${R.border}`, fontSize: 13, verticalAlign: 'top' };
function Cell({ c }: { c: GbCell }) {
  if (!c.n) return <td style={{ ...td, color: R.faint }}>none yet</td>;
  if (c.n < 5) return <td style={{ ...td, color: R.faint }}>{c.n} {c.n === 1 ? 'case' : 'cases'}</td>;
  return <td style={{ ...td, whiteSpace: 'nowrap' }} title={c.iv ? `90% range of the middle result: ${sgn(c.iv.lo)} to ${sgn(c.iv.hi)}, from ${c.iv.blocks} separate months. ${STATUS_WORD[c.st]}.${c.halves ? ` Earlier and later half ${c.halves === 'both' ? 'agree' : 'do not agree'}.` : ''}` : STATUS_WORD[c.st]}><b style={{ color: tone(c.med) }}>{sgn(c.med)}</b> <span style={{ color: R.dim, fontSize: 12 }}>{c.hit}% up · {c.n}</span></td>;
}
const title = (m: GbMarket) => (m === 'US' ? 'USA' : 'India');
export function GuBoardStudy({ packs, onSector }: { packs: readonly GbPayload[]; onSector: (m: GbMarket, s: string) => void }) {
  return (
    <>{packs.map((p) => {
      const main = p.study.find((s) => s.id === 'raise')?.f[2], st = main?.st ?? 'EARLY', known = p.parts.filter((x) => x.ic != null);
      return (
        <section key={p.market} aria-label={`What happened afterwards, ${title(p.market)}`} style={box({ padding: '14px 16px' })}>
          <h3 style={{ margin: 0, fontSize: 15 }}>What happened afterwards: {title(p.market)} <span style={{ fontSize: 12.5, fontWeight: 700, color: ST[st] }}>{STATUS_WORD[st]}</span></h3>
          <p style={{ fontSize: 12.5, color: R.dim, margin: '4px 0 10px' }}>Since {day(p.from)}. Two-day move without the index; after that, the middle result against the {p.bench} minus trading costs. {st === 'EARLY' ? 'The record covers only a few months, one market mood. Read it as a first look, not as proof.' : ''}</p>
          <div className="gu-scroll"><table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={th}>Group</th><th style={th}>Two days</th><th style={th}>1 session after</th><th style={th}>5 sessions</th><th style={th}>20 sessions</th><th style={th}>60 sessions</th></tr></thead>
            <tbody>{p.study.map((s) => <tr key={s.id}><td style={td} title={s.help}>{s.name}</td><Cell c={s.react} />{s.f.map((c, i) => <Cell key={i} c={c} />)}</tr>)}</tbody>
          </table></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 20, marginTop: 14 }}>
            <div>
              <b style={{ fontSize: 13 }}>Which part of the score told the difference?</b>
              <p style={{ fontSize: 12, color: R.dim, margin: '2px 0 6px' }}>Order of the points against the order of the 20-session results. +1 = always right, 0 = no help, −1 = always wrong.</p>
              {known.length ? known.map((x) => <div key={x.k} style={{ fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 10, padding: '2px 0' }}><span>{x.name} <span style={{ color: R.dim, fontSize: 12 }}>({x.n})</span></span><span style={{ whiteSpace: 'nowrap' }}><b style={{ color: tone(x.ic) }}>{sgn(x.ic, '', 2)}</b> <span style={{ color: R.dim, fontSize: 12 }}>{sgn(x.lo, '', 1)} to {sgn(x.hi, '', 1)} · {STATUS_WORD[x.st]}</span></span></div>) : <div style={{ fontSize: 13, color: R.dim }}>Needs at least 10 raises with 20 sessions behind them.</div>}
            </div>
            <div>
              <b style={{ fontSize: 13 }}>Sectors, last 60 days</b>
              <p style={{ fontSize: 12, color: R.dim, margin: '2px 0 6px' }}>Companies that raised and cut. Whole market: {p.all.share}% raises.</p>
              {p.tide.filter((s) => s.up + s.down >= 2).slice(0, 12).map((s) => <div key={s.sec} style={{ fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 10, padding: '2px 0' }}><button type="button" onClick={() => onSector(p.market, s.sec)} style={{ background: 'none', border: 0, padding: 0, color: R.cyan, cursor: 'pointer', textAlign: 'left', fontSize: 13 }}>{s.sec}</button><span style={{ whiteSpace: 'nowrap' }}><span style={{ color: R.green }}>{s.up} up</span> · <span style={{ color: s.down ? R.red : R.dim }}>{s.down} down</span></span></div>)}
            </div>
            <div>
              <b style={{ fontSize: 13 }}>Data check</b>
              <div style={{ fontSize: 13, lineHeight: 1.55, marginTop: 4 }}>Repeats of the same news removed: {p.checks.repeats}. Old figures corrected: {p.checks.fixed}. Rows without a price: {p.checks.noPrice}. Analysts’ estimates found for {p.checks.estRead} of {p.checks.estAsked}.</div>
              {p.checks.rejected.length > 0 && <details style={{ marginTop: 6 }}><summary style={{ cursor: 'pointer', fontSize: 13, color: R.cyan }}>Thrown out as misread: {p.checks.rejected.length}</summary><ul style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: 260, overflow: 'auto' }}>{p.checks.rejected.map((x, i) => <li key={i} style={{ fontSize: 12.5, marginBottom: 4 }}><b>{x.t}</b> {day(x.d)}: {x.text}</li>)}</ul></details>}
            </div>
          </div>
        </section>
      );
    })}
    <p style={{ fontSize: 12, color: R.dim, margin: 0 }}>Information, not financial advice. Not covered, because no free source exists: private “whisper” numbers, option prices, and companies that have left the exchange.</p></>
  );
}
