import type {GuidanceEvent, GuReviewItem} from '../guidance-upgrades-types';
import {fromEvent,fromFirst} from './normalise';
import type {GbRecord} from './types';

// The UI response limits its review queue, and large saved lists are also
// shortened. Keep the remaining board inputs with the SAME atomic snapshot.
// Never promote a rejected event or an unresolved claim to a first target.
export type Overflow={events:GbRecord[];firsts:GbRecord[]};
export function boardOverflow(events:GuidanceEvent[],queue:GuReviewItem[],saved:{events:unknown[];reviewQueue?:unknown[]},at:string):Overflow|undefined{
  const skipped=events.slice(saved.events.length),tail=queue.slice(saved.reviewQueue?.length??0);
  if(!skipped.length&&!tail.length)return;
  const valid=(r:GbRecord|null):r is GbRecord=>!!r;
  const extra={events:skipped.map(e=>fromEvent(e,at)).filter(valid),firsts:tail.filter(q=>q.status==='first_guidance').map(q=>fromFirst(q,at)).filter(valid)};
  return extra.events.length||extra.firsts.length?extra:undefined;
}
