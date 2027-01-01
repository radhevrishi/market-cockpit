import {createHash} from 'node:crypto';
import type {BookMarket} from './results-book';
import {callIssuer,pdfAliases,type CallSource} from './call-discovery';
import {BRIEF_VERSION,currentBrief,type AutoBrief} from './call-auto-generate';
import index from './india-call-index.json';
import archive from './archived-call-briefs.json';
export {generateBrief,currentBrief,type AutoBrief} from './call-auto-generate';

// Same-day revisions and separate market listings never inherit one another's Q&A.
export function autoKey(market:BookMarket,d:CallSource){
 const identity=[market,d.ticker,d.docId,d.kind,d.filedAt,d.url];
 return 'call:brief:v'+BRIEF_VERSION+':'+createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}
const bySource=new Map(index.sources.map(d=>[JSON.stringify([d.ticker,d.day,d.url]),d.pdfSha256]));
const briefs=archive as unknown as Record<string,AutoBrief>;
export function storedBrief(market:BookMarket,d:CallSource):AutoBrief|undefined{
 if(market!=='IN'||d.kind!=='TRANSCRIPT')return;
 for(const url of pdfAliases(d.url)){
  const digest=bySource.get(JSON.stringify([callIssuer(market,d.ticker),d.filedAt.slice(0,10),url]));
  const item=digest?briefs[digest]:undefined;
  if(currentBrief(item))return item;
 }
 return undefined;
}
