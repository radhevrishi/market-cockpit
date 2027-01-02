'use client';
// zzz1424 — what changed today, and the lists that fill themselves.
import { useTrendGate } from '@/components/conviction/Transformations';
import React, { useMemo, useState } from 'react';
import { T } from '@/components/dashboard/theme-rotation/tokens';
import type { RotationPayload, Signal } from '@/lib/rotation-engine/types';
import { tvText } from '@/lib/rotation-engine/view';
import { SMALL_MID } from '@/lib/rotation-engine/config';
import { Chip, copyText, day } from './bits';

const KIND: Record<Signal['kind'], string> = { ROTATION_UP: 'Groups moving up', NEW_RS: 'New in the top 5% by strength', TIGHT_BREAKOUT: 'Broke out of a tight base on volume', ROTATION_DOWN: 'Groups moving down', LEAD_BREADTH: 'Leading groups losing breadth', LEADER_BREAK: 'Leaders under their 50-day line' };
const ORDER = Object.keys(KIND) as Signal['kind'][];
const isGroup = (k: Signal['kind']) => k === 'ROTATION_UP' || k === 'ROTATION_DOWN' || k === 'LEAD_BREADTH';

export const FeedPanel = React.memo(function FeedPanel({ p, list, onGroup, onList }: { p: RotationPayload; list: string | null; onGroup: (id: string) => void; onList: (id: string | null) => void }) {
  const [d, setD] = useState(p.feed[0]?.d ?? ''), [small, setSmall] = useState(true), [note, setNote] = useState('');
  const feed = p.feed.find((x) => x.d === d) ?? p.feed[0];
  const gate = useTrendGate(p.market,'rotation');
  const shown = useMemo(() => ORDER.map((k) => ({ k, s: (feed?.sig || []).filter((x) => x.kind === k && (feed?.d !== p.session || isGroup(k) || gate.pass(x.ref)) && (!small || x.mc == null || x.mc <= SMALL_MID[p.market])), more: feed?.more[k] ?? 0 })), [feed, small, p.market, p.session, gate.pass]);
  const by = useMemo(() => new Map(p.stocks.map((x) => [x.t, x])), [p]);
  const t = p.track, enough = t.days >= 20;
  return (
    <div className="rot-foot">
      <section className="rot-panel" aria-label="Daily feed">
        <header><h2>What changed</h2>
          <select aria-label="Session" value={feed?.d ?? ''} onChange={(e) => setD(e.target.value)}>{p.feed.map((x) => <option key={x.d} value={x.d}>{day(x.d)}</option>)}</select>
          <Chip on={small} onClick={() => setSmall((v) => !v)}>Small + mid only</Chip></header>
        <div className="rot-feed">
          {shown.map(({ k, s, more }) => (
            <div key={k}><h3 style={{ color: k === 'ROTATION_UP' || k === 'NEW_RS' || k === 'TIGHT_BREAKOUT' ? T.up : T.warn }}>{KIND[k]} <small>{s.length}</small></h3>
              {s.length ? <ul>{s.map((x) => <li key={x.ref}>{isGroup(k) ? <button type="button" onClick={() => onGroup(x.ref)}>{x.name}</button> : <a href={`/charts?ticker=${encodeURIComponent(x.ref)}&market=${p.market}`} title={x.name}>{x.ref}</a>} <span>{x.text}</span></li>)}</ul> : <p>None shown.</p>}
              {more ? <p>{more} more, weaker ones left out.</p> : null}</div>
          ))}
        </div>
        <p className="rot-note">{feed?.d !== p.session ? 'Historical signals omit today’s EMA and Stage 2 filters.' : 'The leaders trend selection applies to company signals and automatic lists.'}</p>
      </section>
      <section className="rot-panel" aria-label="Automatic lists">
        <header><h2>Automatic lists</h2><span role="status" className="rot-say">{note}</span></header>
        {p.lists.map(l=>({...l,t:l.t.filter(gate.pass)})).map((l) => (
          <div key={l.id} className="rot-auto"><div><b>{l.name}</b> <small>{l.t.length}, all sizes</small><p>{l.rule}</p></div>
            <div><Chip on={list === l.id} onClick={() => onList(list === l.id ? null : l.id)}>Show</Chip>
              <Chip onClick={async () => { const ok = await copyText(tvText(l.t.flatMap((x) => by.get(x) ?? []), l.name, p.market)); setNote(ok ? `${l.t.length} copied` : 'Copy was blocked'); setTimeout(() => setNote(''), 2_500); }}>Copy</Chip></div></div>
        ))}
        <h3>Does the score work?</h3>
        <p className="rot-note">{t.days ? `Result about a month later against the middle stock of the same day, ${t.days} session${t.days === 1 ? '' : 's'} judged${enough ? '' : ': too few to say anything yet'}.` : 'Not proven. The page has started its own record; the first result comes about a month after the first stored session. The weights are a judgement, not a tested optimum.'}</p>
        {t.days ? <table className="rot-track"><thead><tr><th>Score</th><th>Cases</th><th>Average lead</th><th>Beat the middle</th></tr></thead><tbody>{t.bands.map((b) => <tr key={b.band}><td>{b.band}</td><td>{b.n}</td><td>{b.excess == null ? '—' : `${b.excess > 0 ? '+' : ''}${b.excess} points`}</td><td>{b.beat == null ? '—' : `${b.beat}%`}</td></tr>)}</tbody></table> : null}
        <details><summary>How the score is made, and what is left out</summary>
          <p className="rot-note">Relative strength 35 (rank over 1, 3, 6 and 12 months; returns below or equal to {p.benchName} keep 60% of their rank points. With no matched index return the rank alone is used), stage 20, footprint 20 ({p.market === 'IN' ? 'accumulation, up/down volume, breakout or quiet pullback, delivery' : 'accumulation, up/down volume, breakout or quiet pullback; the USA publishes no delivery figure'}), base 15 (distance from the 52-week high and tightness), growth 10 (sales and EPS, and whether they speed up). Stage 4 holds the score at 35, under the 200-day line at 50, Stage 3 at 60, a weakening Stage 2 at 65.</p>
          <p className="rot-note">{p.stocks.length.toLocaleString('en-GB')} stocks are judged. Left out: {p.left.illiquid.toLocaleString('en-GB')} too small or thinly traded, {p.left.stale} without a matching session price, {p.left.conflict} with conflicting prices. {p.left.noScore} have too little data for a score. {p.left.circuit} closed locked at a circuit limit.</p>
          {p.notes.map((x) => <p key={x} className="rot-note">{x}</p>)}</details>
      </section>
    </div>
  );
});
