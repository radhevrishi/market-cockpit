'use client';
// zzz1424 — the three layers on one screen: market → groups → leaders. Choosing a group filters the leaders in place.
import React, { useCallback } from 'react';
import type { Market } from '@/lib/theme-rotation/types';
import { RegimeBar } from './RegimeBar';
import { GroupPanel } from './GroupPanel';
import { LeadersTable } from './LeadersTable';
import { FeedPanel } from './FeedPanel';
import type { RotationPayload } from '@/lib/rotation-engine/types';

const Bones = () => <div className="rot-bones" role="status" aria-label="Loading"><i style={{ height: 58 }} /><div><i style={{ height: 620 }} /><i style={{ height: 620 }} /></div></div>;

export default function RotationCommand({ market, p, err, loading, group, onGroup, list, onList }: { market: Market; p: RotationPayload | null; err: string | null; loading: boolean; group: string | null; onGroup: (id: string | null) => void; list: string | null; onList: (id: string | null) => void }) {
  const pickGroup = useCallback((id: string | null) => { onList(null); onGroup(id); }, [onGroup, onList]);
  const pickList = useCallback((id: string | null) => { onGroup(null); onList(id); if (id) document.getElementById('rot-main')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [onGroup, onList]);
  const fromFeed = useCallback((id: string) => { pickGroup(id); document.getElementById('rot-main')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [pickGroup]);
  if (!p) return <>{err ? <p className="rot-err" role="alert">{err}{loading ? ' Trying again.' : ''}</p> : null}<Bones /></>;
  return (
    <>
      <RegimeBar p={p} />
      {err ? <p className="rot-err" role="alert">The latest refresh failed; the last good data is shown.</p> : null}
      <div className="rot-main" id="rot-main">
        <GroupPanel key={market} p={p} sel={group} onSel={pickGroup} />
        <LeadersTable p={p} market={market} group={group} onGroup={onGroup} list={list} onList={onList} />
      </div>
      <FeedPanel key={`f${market}`} p={p} list={list} onGroup={fromFeed} onList={pickList} />
    </>
  );
}
