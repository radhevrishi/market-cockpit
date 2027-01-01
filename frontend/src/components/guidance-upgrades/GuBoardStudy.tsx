'use client';
// zzz1429 — below the Raise board: historical announcement factors and returns, recent sectors and coverage.
import React from 'react';
import { R, box } from './gu-tokens';
import { sgn, tone } from './GuBoard';
import type { SignalStatus } from '@/lib/signal-stats';
import { BENCH } from '@/lib/guidance-board/config';

const STATUS_WORD:Record<SignalStatus,string>={WORKS:'Positive association',NO_EDGE:'Inconclusive',RETIRED:'Negative association',EARLY:'Too early to judge'};
import type { GbCell, GbMarket, GbPayload } from '@/lib/guidance-board/types';

const ST: Record<SignalStatus, string> = { WORKS: R.green, NO_EDGE: R.dim, RETIRED: R.red, EARLY: R.amber };
const th: React.CSSProperties = { textAlign: 'left', fontSize: 11.5, color: R.dim, fontWeight: 700, padding: '6px 10px', borderBottom: `1px solid ${R.border}`, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '7px 10px', borderBottom: `1px solid ${R.border}`, fontSize: 13, verticalAlign: 'top' };
function Cell({ c }: { c: GbCell }) {
  if (!c.n) return <td style={{ ...td, color: R.faint }}>none yet</td>;
  if (c.n < 5) return <td style={{ ...td, color: R.faint }}>{c.n} {c.n === 1 ? 'case' : 'cases'}</td>;
  return <td style={{ ...td, whiteSpace: 'nowrap' }} title={c.iv ? `Estimated 90% interval · ${sgn(c.iv.lo)} to ${sgn(c.iv.hi)}, from ${c.iv.blocks} four-week blocks. ${STATUS_WORD[c.st]}.${c.halves ? ` Earlier and later half ${c.halves === 'both' ? 'agree' : 'do not agree'}.` : ''}` : STATUS_WORD[c.st]}><b style={{ color: tone(c.med) }}>{sgn(c.med)}</b> <span style={{ color: R.dim, fontSize: 12 }}>{c.hit}% ahead · n={c.n}</span></td>;
}
const title = (m: GbMarket) => (m === 'US' ? 'USA' : 'India');
export function GuBoardStudy({ packs, onSector }: { packs: readonly GbPayload[]; onSector: (m: GbMarket, s: string) => void }) {
  return (
    <>{packs.map((p) => {
      if(!p.parts.some(x=>x.k==='revision'))return <p key={p.market}>The {title(p.market)} announcement study will update with the next board refresh.</p>;
      const main = p.study.find((s) => s.id === 'raise')?.f[2], st = main?.st ?? 'EARLY';
      return (
        <section key={p.market} aria-label={`What happened afterwards, ${title(p.market)}`} style={box({ padding: '14px 16px' })}>
          <h3 style={{ margin: 0, fontSize: 15 }}>After guidance changes · {title(p.market)}</h3>
          <div style={{fontSize:13,marginTop:4}}>
            {main&&main.n>=5?<><b>Raises after 20 sessions</b> · Median {sgn(main.med,' pp')} vs benchmark · {main.hit}% ahead · {main.n} results · <b style={{color:ST[st]}}>{STATUS_WORD[st]}</b></>:'Fewer than five comparable raises have 20 sessions of follow-up.'}
          </div>
          <p style={{fontSize:12.5,color:R.dim,margin:'4px 0 10px'}}>Since {p.from} · {p.bench}. The first two sessions show the beta-adjusted reaction. Later columns start at the second close and show median excess return after {BENCH[p.market].cost}% costs, share ahead and sample size.</p>
          <p style={{fontSize:12.5,margin:'4px 0 10px'}}>This study groups disclosures by what management announced that day. <b>It does not validate today’s full priority score.</b> Current valuations, earnings, later delivery and price reactions cannot determine the groups.</p>
          {!p.study.length&&<p>No comparable announcements with completed price reactions yet.</p>}
          <div className="gu-scroll"><table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={th}>Group</th><th style={th}>Two days</th><th style={th}>1 session after</th><th style={th}>5 sessions</th><th style={th}>20 sessions</th><th style={th}>60 sessions</th></tr></thead>
            <tbody>{p.study.map((s) => <tr key={s.id}><td style={td} title={s.help}>{s.name}</td><Cell c={s.react} />{s.f.map((c, i) => <Cell key={i} c={c} />)}</tr>)}</tbody>
          </table></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: 20, marginTop: 14 }}>
            <div>
              <b style={{ fontSize: 13 }}>Which announcement factors tracked returns?</b>
              <p style={{fontSize:12,color:R.dim,margin:'2px 0 6px'}}>Rank correlation with 20-session excess returns. Positive values mean higher points tended to accompany better relative performance.</p>
              {p.parts.map(x=><div key={x.k} style={{fontSize:13,display:'flex',flexWrap:'wrap',justifyContent:'space-between',gap:4,padding:'4px 0'}}>
                <span>{x.name} <span style={{color:R.dim,fontSize:12}}>· n={x.n}</span></span>
                {x.ic==null?<span style={{color:R.dim}}>{x.n<10?'Need 10 outcomes':'Insufficient variation'}</span>:<span>
                  <b style={{color:tone(x.ic)}}>{sgn(x.ic,'',2)}</b>
                  {x.lo!=null&&x.hi!=null&&<span style={{color:R.dim,fontSize:12}}> ({sgn(x.lo,'',2)} to {sgn(x.hi,'',2)})</span>}
                  <span style={{color:ST[x.st],fontSize:12}}> · {STATUS_WORD[x.st]}</span>
                </span>}
              </div>)}
              <details style={{fontSize:12,color:R.dim,marginTop:6,lineHeight:1.55}}>
                <summary style={{cursor:'pointer',color:R.cyan}}>Method and limitations</summary>
                Fixed thresholds keep older events in the same group when new filings arrive. Revision earns up to 25 points at 10% for amounts or 3 percentage points for rates. Margin earns up to 5 at 100 basis points. Order guidance earns 10 for a raise, 5 for unchanged and 0 for a cut. Missing comparisons are excluded. Dual raises also appear in the size groups.
                <p>Approximate 90% correlation intervals omit one four-week block at a time to measure sensitivity. Findings remain preliminary below 30 observations or 12 blocks. Results may overlap and depend on available price histories and benchmark selection. Benchmark selection uses company size at price refresh. It can differ from size on the announcement date. Filing times and data availability cannot always be reconstructed.</p>
              </details>
            </div>
            <div>
              <b style={{ fontSize: 13 }}>Sectors, last 60 days</b>
              <p style={{ fontSize: 12, color: R.dim, margin: '2px 0 6px' }}>Companies raising or cutting targets. Market share of raises · {p.all.share}% raises.</p>
              {p.tide.filter((s) => s.up + s.down >= 2).slice(0, 12).map((s) => <div key={s.sec} style={{ fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 10, padding: '2px 0' }}><button type="button" onClick={() => onSector(p.market, s.sec)} style={{ background: 'none', border: 0, padding: 0, color: R.cyan, cursor: 'pointer', textAlign: 'left', fontSize: 13 }}>{s.sec}</button><span style={{ whiteSpace: 'nowrap' }}><span style={{ color: R.green }}>{s.up} up</span> · <span style={{ color: s.down ? R.red : R.dim }}>{s.down} down</span></span></div>)}
            </div>
            <div>
              <b style={{ fontSize: 13 }}>Data check</b>
              <div style={{ fontSize: 13, lineHeight: 1.55, marginTop: 4 }}>Repeated disclosures removed · {p.checks.repeats}. Old figures corrected · {p.checks.fixed}. Non-initial rows without a price · {p.checks.noPrice}. Analysts’ estimates found for {p.checks.estRead} of {p.checks.estAsked}.</div>
              {p.checks.rejected.length > 0 && <details style={{ marginTop: 6 }}><summary style={{ cursor: 'pointer', fontSize: 13, color: R.cyan }}>Rejected comparisons · {p.checks.rejected.length}</summary><ul style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: 260, overflow: 'auto' }}>{p.checks.rejected.map((x, i) => <li key={i} style={{ fontSize: 12.5, marginBottom: 4 }}><b>{x.t}</b> {x.d} · {x.text}</li>)}</ul></details>}
            </div>
          </div>
        </section>
      );
    })}
    <p style={{ fontSize: 12, color: R.dim, margin: 0 }}>For research only. Missing or delisted companies can bias the sample.</p></>
  );
}
