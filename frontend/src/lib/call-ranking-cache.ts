import {createHash} from 'node:crypto';
import type {BookAnswer} from './results-book';
import {symbolKey} from './transformation-rank';

// A quote refresh changes book.v, but does not change call evidence. Include
// every row field used by build / reviewCall and the order of the ranking.
// Hash once per immutable market snapshot, not once per tab or filter change.
const fingerprints=new WeakMap<BookAnswer['rows'],string>();
export function rankingVersion(book:BookAnswer){
 let digest=fingerprints.get(book.rows);
 if(!digest){
  const hash=createHash('sha256');
  for(const r of book.rows)hash.update(JSON.stringify([r.t,r.fd,r.q,r.sg,r.sq,r.gd,r.gl,r.guidanceSource,r.url,r.callPrint,r.reportedSales,r.filingPrecision,r.prevSalesYoy,r.prevSalesSource,r.salesBasis,r.salesEvidence]));
  digest=hash.digest('hex');
  fingerprints.set(book.rows,digest);
 }
 return book.market+':'+digest;
}

// Only shape a completed ranking. A filtered response never becomes the
// market cache. Empty input deliberately selects zero companies.
export function requestedSymbols(raw:string|null){
 if(raw===null)return null;
 const names=raw.split(',');
 if(names.length>1000||raw.length>32000)throw new RangeError('Too many symbols');
 return new Set(names.map(symbolKey).filter(Boolean));
}
export function selectRanking<T extends {t:string}>(rows:T[],wanted:Set<string>|null){
 return wanted?rows.filter(r=>wanted.has(symbolKey(r.t))):rows;
}
