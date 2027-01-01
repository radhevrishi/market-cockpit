import {convictionParts,sumPts,type BookAnswer,type BookMarket} from './results-book';
import {withBookPrecision} from './results-filing-precision';

export interface BookSlot {
  answer:BookAnswer|null;
  restoring?:Promise<BookAnswer|null>;
}

// The list, Command Center and Call Review share the same per-market slot.
// On a cold process read and deserialize the saved season only once. If a
// background build finishes during the read, its newer answer always wins.
export async function restoreSeason(slot:BookSlot,market:BookMarket,read:()=>Promise<BookAnswer|null>){
  if(slot.answer)return slot.answer;
  if(slot.restoring)return slot.restoring;
  slot.restoring=Promise.resolve().then(read).then(saved=>{
    if(!slot.answer&&saved?.market===market&&saved.v&&Array.isArray(saved.rows)&&saved.rows.length){
      // Reprice cached component scores using the same evidence as a fresh pass.
      // Keep book identity when no migration is needed.
      const current=withBookPrecision(saved);
      let changed=false;
      const rows=current.rows.map(row=>{
        if(!row.cp?.length)return row;
        const cp=convictionParts(row,row.l,market),pts=sumPts(cp);
        if(pts===row.pts&&cp.every((part,i)=>part.pts===row.cp[i]?.pts&&part.lines.join()===row.cp[i]?.lines?.join()))return row;
        changed=true;
        return {...row,cp,pts};
      });
      slot.answer=changed?{...current,rows,v:current.v+'|criteria=3'}:current;
    }
    return slot.answer;
  }).catch(()=>slot.answer).finally(()=>{delete slot.restoring});
  return slot.restoring;
}
