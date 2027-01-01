import type {FocusRow} from './gu-focus';

type Market='IN'|'US'|'ALL';
type Gate=(r:FocusRow)=>boolean;

// Each issuer belongs in one bucket, even if it passes both A and B,
// or misses several filters. Held statements never become eligible here.
export function focusCounts(rows:readonly FocusRow[],market:Market,price:Gate,smallOnly:boolean,
  shownA:readonly FocusRow[],shownB:readonly FocusRow[],why:(r:FocusRow)=>string){
  const shown=new Set([...shownA,...shownB].map(r=>r.key));
  const universe=new Map(rows.filter(r=>market==='ALL'||market===r.market).map(r=>[r.key,r]));
  const hidden:{row:FocusRow;gate:'price'|'size'|'list';reason:string}[]=[];
  let missedPrice=0,missedSize=0;
  for(const row of universe.values()){
    if(shown.has(row.key))continue;
    if(!price(row)){missedPrice++;hidden.push({row,gate:'price',reason:why(row)});}
    else if(smallOnly&&row.size==='LARGE'){missedSize++;hidden.push({row,gate:'size',reason:'Large cap · '+(row.capText||'outside small and mid caps')});}
    else hidden.push({row,gate:'list',reason:why(row)});
  }
  return {total:universe.size,afterPrice:universe.size-missedPrice,afterSize:universe.size-missedPrice-missedSize,
    matching:universe.size-hidden.length,hidden};
}
