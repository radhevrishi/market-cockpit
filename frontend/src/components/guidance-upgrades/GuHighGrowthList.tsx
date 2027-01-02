'use client';
import {AdrBadge} from '@/components/AdrBadge';
// zzz849 — the SHORT compact active high-growth list: rank, company, guidance, period, forensic score, Details.
import { LevelMatch } from '@/components/SnapshotTrendFilter';
import type { useGuidanceLevels } from './GuidanceLevels';
import React, { useState } from 'react';
import type { HighGrowthRow } from '@/lib/guidance-upgrades-format';
import { PERIOD_UNCLEAR_HINT, PERIOD_UNCLEAR_LABEL, eventTags } from '@/lib/guidance-upgrades-format';
import type { GgCompany } from '@/lib/growth-guidance-types';
import { plainGuide } from '@/lib/gu-plain-text';
import { R, box, tint } from './gu-tokens';
import { Chip, Unconfirmed, BasisLine, btn } from './GuBits';
import type { GuHgGroupRow, GuUniverseRecord } from '@/lib/guidance-universe-types';
import { COHORT_HINT, COHORT_LABEL, COHORT_ORDER, basisText, groupRowText, rowBadge, type CohortRows } from './gu-ui';
import { GuCompanyDetail } from './GuCompanyDetail';
import { GuForensicChip, useGuForensic } from './GuForensic';

const TONE = { green: R.green, red: R.red, amber: R.amber } as const;
const SHORT = 10;
type Levels = ReturnType<typeof useGuidanceLevels>;

// A ticker alone is ambiguous across exchanges. Missing identities can only
// appear when the price filter is off, including on old cached snapshots.
export function priceEligible(levels: Pick<Levels,'active'|'pass'>, market?:string, ticker?:string|null) {
  return !levels.active || ((market==='IN'||market==='US') && !!ticker && levels.pass(market,ticker));
}
export function trendListState(levels:Levels, market?:string|null) {
  if(!levels.active)return '';
  if(levels.loading)return 'Checking trend filters…';
  if(levels.failed.length && (!market || market==='ALL' || levels.failed.includes(market)))
    return levels.failed.join(', ')+(levels.stageActive?' trend data unavailable. Retry above or clear the relevant filter.':' closing prices unavailable. Retry above or clear the price filter.');
  return '';
}
function PriceLabel({levels,m,t}:{levels?:Levels;m:string;t?:string|null}){
  return (m==='IN'||m==='US') && t ? <> <AdrBadge label ticker={t} market={m}/>{levels?.active&&<LevelMatch levels={levels} m={m} t={t}/>}</> : null;
}


export function GuHighGrowthList({ levels, rows, showMarket, onFull, emptyText }: { levels?:Levels; rows: HighGrowthRow[]; showMarket?: boolean; onFull?: (c: GgCompany) => void; emptyText: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const forensic = useGuForensic(React.useMemo(() => rows.map((h) => ({ market: h.market, ticker: h.rec?.record.ticker })), [rows]));
  if (!rows.length) return <div style={{ fontSize: 13, color: R.dim }}>{emptyText}</div>;
  const list = all ? rows : rows.slice(0, SHORT);
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
        {list.map((h, i) => {
          const isOpen = open === h.key;
          const tags = h.rec ? eventTags(h.rec) : [];
          return (
            <li key={h.key} className="gu-card" style={box({ padding: '6px 10px' })}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 14 }}>
                <span style={{ color: R.dim, minWidth: 22 }}>{i + 1}.</span>
                <b>{h.company}<PriceLabel levels={levels} m={h.market} t={h.rec?.record.ticker}/></b>
                <span>{plainGuide(h.guidance)}</span>
                <span style={{ fontSize: 12.5, color: R.dim }}>{h.period || ''}{showMarket && h.market ? ` · ${h.market === 'IN' ? 'India' : h.market === 'US' ? 'USA' : ''}` : ''}</span>
                {h.periodUnclear && <span title={PERIOD_UNCLEAR_HINT}><Chip color={R.grey} dashed>{PERIOD_UNCLEAR_LABEL}</Chip></span>}
                {h.rec?.record.ticker && <GuForensicChip f={forensic(h.market, h.rec.record.ticker)} />}
                {tags.map((t) => <Chip key={t.label} color={TONE[t.tone]} title={t.tip}>{t.label}</Chip>)}
                <span style={{ marginLeft: 'auto' }}>
                  {h.rec
                    ? <button type="button" className="gu-noprint" style={btn()} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : h.key)}>{isOpen ? 'Hide' : 'Details'}</button>
                    : <span style={{ fontSize: 12, color: R.dim }}>Details in the universe below</span>}
                </span>
              </div>
              {isOpen && h.rec && <GuCompanyDetail r={h.rec} onFull={onFull} />}
            </li>
          );
        })}
      </ol>
      {rows.length > SHORT && <div className="gu-noprint"><button type="button" style={btn()} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button></div>}
    </div>
  );
}


const metricName = (m: string) => (m === 'PAT' ? 'PAT' : m ? m.charAt(0) + m.slice(1).toLowerCase() : '');

/** zzz853: rows of one section, split by cohort. Annual, multi-year CAGR and quarterly are never mixed into one ranking. */
export function GuGroupList({ levels, cohorts, showMarket, findRecord, onFull, emptyText, limit = SHORT }: {
  levels?:Levels; cohorts: CohortRows; showMarket?: boolean; findRecord?: (entityKey: string) => GuUniverseRecord | null; onFull?: (c: GgCompany) => void; emptyText: string; limit?: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState<Record<string, boolean>>({});
  const names = React.useMemo(() => COHORT_ORDER.flatMap((c) => cohorts[c].map((h) => ({ market: h.market, ticker: findRecord?.(h.entityKey)?.record.ticker }))), [cohorts, findRecord]);
  const forensic = useGuForensic(names);
  const present = COHORT_ORDER.filter((c) => cohorts[c].length > 0);
  if (!present.length) return <div style={{ fontSize: 13, color: R.dim }}>{emptyText}</div>;
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {present.map((c) => {
        const rows: GuHgGroupRow[] = cohorts[c];
        const list = all[c] ? rows : rows.slice(0, limit);
        return (
          <div key={c} role="group" aria-label={COHORT_LABEL[c]} style={{ display: 'grid', gap: 4 }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.4, color: R.dim, textTransform: 'uppercase' }} title={COHORT_HINT[c]}>{COHORT_LABEL[c]} <span style={{ fontWeight: 600 }}>({rows.length})</span> <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>— {COHORT_HINT[c]}</span></div>
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
              {list.map((h, i) => {
                const key = `${c}:${h.id}`;
                const rec = findRecord ? findRecord(h.entityKey) : null;
                const isOpen = open === key;
                const b = rowBadge(h);
                return (
                  <li key={key} className="gu-card" style={box({ padding: '8px 12px', borderLeft: `3px solid ${R.green}` })}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 14 }}>
                      <span style={{ minWidth: 24, height: 24, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 800, color: R.dim, background: tint(R.grey, 12) }}>{i + 1}</span>
                      <b style={{ fontSize: 14.5 }}>{h.company}<PriceLabel levels={levels} m={h.market} t={h.ticker || rec?.record.ticker}/></b>
                      <span style={{ fontWeight: 800, color: R.green }}>{plainGuide(groupRowText(h))}</span>
                      <span style={{ fontSize: 12.5, color: R.dim }}>{h.headline?.periodNormalized || h.headline?.period || ''}{showMarket ? ` · ${h.market === 'IN' ? 'India' : h.market === 'US' ? 'USA' : ''}` : ''}</span>
                      <Unconfirmed b={b} />
                      {rec?.record.ticker && <GuForensicChip f={forensic(h.market, rec.record.ticker)} />}
                      {rec && <span style={{ marginLeft: 'auto' }}><button type="button" className="gu-noprint" style={btn()} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>{isOpen ? 'Hide' : 'Details'}</button></span>}
                    </div>
                    {(isOpen || !rec) && <div style={{ display: 'grid', gap: 1, marginTop: 4, paddingLeft: 32 }}>
                      {(h.metrics || []).map((m, j) => (
                        <div key={j} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'baseline' }}>
                          <span style={{ fontSize: 12, fontWeight: 700, minWidth: 54 }}>{metricName(m.metric)}</span>
                          <BasisLine t={basisText(m)} />
                        </div>
                      ))}
                    </div>}
                    {isOpen && rec && <GuCompanyDetail r={rec} onFull={onFull} />}
                  </li>
                );
              })}
            </ol>
            {rows.length > limit && <div className="gu-noprint"><button type="button" style={btn()} onClick={() => setAll((v) => ({ ...v, [c]: !v[c] }))}>{all[c] ? 'Show fewer' : `Show all ${rows.length}`}</button></div>}
          </div>
        );
      })}
    </div>
  );
}
