import type { IntelRow } from './rank';

type State = Pick<IntelRow, 'key'|'score'|'list'|'families'|'vetoes'>;
export interface Movement {
  from: State['list'];
  score: number;
  gained: State['families'];
  lost: State['families'];
  newBlock: boolean;
  reason?: string;
  cleared: boolean;
  uncertain?: boolean;
}

// Compare only matched rows. A truncated snapshot is not a record of initiation or exit.
export function compareBuilds(current: State[], at: string, previous?: {rows: State[];at: string;sources?:{state:string}[]}|null, sources?:{state:string}[]) {
  if (!previous || !Array.isArray(previous.rows) || !(Date.parse(previous.at) < Date.parse(at))) return;
  const weak=(feeds?:{state:string}[])=>feeds?.filter(f=>f.state==='failed'||f.state==='stale').length??0;
  const uncertain=weak(previous.sources)>0||weak(sources)>0;
  const before = new Map(previous.rows.map(r => [r.key, r]));
  const moves: Record<string,Movement> = {};
  let matched = 0;
  for (const r of current) {
    const p = before.get(r.key);
    if (!p || !Array.isArray(p.families) || !Array.isArray(p.vetoes) || !Number.isFinite(p.score)) continue;
    matched++;
    const gained = r.families.filter(f=>!p.families.includes(f));
    const lost = p.families.filter(f=>!r.families.includes(f));
    const reason=r.vetoes.find(v=>!p.vetoes.includes(v));
    const newBlock=!!reason;
    const cleared = !!p.vetoes.length && !r.vetoes.length && r.list==='READY';
    if (r.list!==p.list || newBlock || cleared || gained.length || lost.length || p.score!==r.score)
      moves[r.key] = {from:p.list,score:p.score,gained,lost,newBlock,cleared,uncertain,reason};
  }
  return {at:previous.at,matched,moves,...(uncertain?{before:weak(previous.sources),after:weak(sources)}:{})};
}
export type BuildChanges = NonNullable<ReturnType<typeof compareBuilds>>;
export function changeFlags(r: State, move?: Movement) {
  return {
    ready: !!move && !move.uncertain && r.list==='READY' && move.from!=='READY',
    risk: !!move && (move.newBlock || (r.list==='REJECTED' && move.from!=='REJECTED') || (move.from==='READY' && r.list!=='READY') || !!move.lost.length),
    broader: !!move?.gained.length,
    any: !!move,
  };
}
