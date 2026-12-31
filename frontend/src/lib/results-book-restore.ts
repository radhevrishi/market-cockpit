import type {BookAnswer,BookMarket} from './results-book';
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
      slot.answer=withBookPrecision(saved);
    }
    return slot.answer;
  }).catch(()=>slot.answer).finally(()=>{delete slot.restoring});
  return slot.restoring;
}
