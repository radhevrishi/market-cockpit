import {CALL_SCAN_VERSION,scanCall,type CallScan} from './call-brief';
import {filingPdf,type Voice} from './call-evidence';
import type {StoredDoc} from './guidance-docs-store';
import type {BookMarket} from './results-book';
import {pdfAliases} from './call-discovery';

export type Recovered={scan?:CallScan;voice?:Voice;lines:string[]};
export function usefulScan(scan:CallScan|null|undefined):boolean{
 return scan?.version===CALL_SCAN_VERSION&&Array.isArray(scan.entries)&&scan.entries.some(e=>!!e?.text?.trim());
}
export function retainedText(doc:StoredDoc,text:string){
 if(!text.trim()||doc.kind!=='TRANSCRIPT'||text.includes('\n[…]\n')||doc.originalChars&&doc.originalChars>text.length)return;
 return text;
}

type ChunkSet={id:string;ticker:string;url:string;day:string;indexed:string;parts:string[]};
export function matchingChunks(doc:StoredDoc,x:ChunkSet){
 const indexed=Date.parse(x.indexed),collected=Date.parse(doc.collectedAt);
 if(!doc.ticker||x.ticker!==doc.ticker||x.id!==doc.docId||x.day!==doc.filedAt.slice(0,10)||
    !Number.isFinite(indexed)||!Number.isFinite(collected)||indexed<collected||
    !pdfAliases(filingPdf(doc.url)||doc.url).includes(filingPdf(x.url)||x.url)||!Array.isArray(x.parts))return;
 return x.parts.filter(t=>typeof t==='string').join('\n\n').slice(0,500000)||undefined;
}

// Read only previously indexed full public text for a still-active verified
// source. No semantic search, embedding requests, unindexed uploads or writes.
export async function retainedScans(market:BookMarket,documents:StoredDoc[],warning:Set<string>){
 const scans=new Map<string,CallScan>();
 if(!documents.length)return scans;
 try{
  const {dbQuery}=await import('./db');
  const docs=new Map(documents.map(d=>[d.docId,d]));
  const rows=await dbQuery<ChunkSet>(`
    SELECT d.doc_id AS id,d.ticker,d.url,to_char(d.filed_at,'YYYY-MM-DD') AS day,
           d.indexed_at::text AS indexed,array_agg(left(c.body,10000) ORDER BY c.seq) AS parts
    FROM search_doc d JOIN search_chunk c ON d.doc_id=c.doc_id AND c.market=d.market
       AND c.ticker=d.ticker AND c.kind=d.kind AND c.filed_at=d.filed_at
    WHERE d.market=$1 AND d.doc_id=ANY($2::text[]) AND d.source_level='full'
       AND d.kind='TRANSCRIPT' AND c.seq<72
    GROUP BY d.doc_id`,[market,[...docs.keys()]]);
  for(const x of rows){
   const doc=docs.get(x.id),text=doc&&matchingChunks(doc,x);
   if(!text)continue;
   const scan=scanCall(text);
   if(usefulScan(scan))scans.set(x.id,{...scan,limited:true});
  }
 }catch{warning.add('Archived full-text search unavailable. Open the source PDF to check missing passages.');}
 return scans;
}
