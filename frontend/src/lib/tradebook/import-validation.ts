import {tradeIdentity,type Trade} from './core';
export const MAX_TRADEBOOK_BATCH=5000;
export const TRADEBOOK_UPLOAD_CHUNK_SIZE = 2000;
export const MAX_TRADEBOOK_FILE_ROWS = 100_000;
const bounded=(v:unknown,n:number,empty=false):v is string=>typeof v==='string'&&v.length<=n&&(empty||v.trim().length>0);
const validDay=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function validateTradebookBatch(body:unknown){
 const b=body as {file?:Record<string,unknown>;trades?:unknown;last?:unknown}|null;
 const f=b?.file;
 if(!f||!bounded(f.hash,80)||!bounded(f.name,200,true)||!Array.isArray(b?.trades)||b.trades.length<1||b.trades.length>MAX_TRADEBOOK_BATCH||typeof b.last!=='boolean'||typeof f.rows!=='number'||!Number.isSafeInteger(f.rows)||f.rows<b.trades.length||!(f.from==null||validDay(f.from))||!(f.to==null||validDay(f.to))||(typeof f.from==='string'&&typeof f.to==='string'&&f.from>f.to))throw Error('Invalid tradebook batch metadata.');
 const trades:Trade[]=b.trades.map((raw,i)=>{
  const t=raw as Trade|null;
  if(!t||!bounded(t.key,300)||!bounded(t.isin,60)||!bounded(t.symbol,30)||!validDay(t.date)||!bounded(t.exchange,8)||!bounded(t.segment,8)||(t.side!=='buy'&&t.side!=='sell')||typeof t.qty!=='number'||!Number.isFinite(t.qty)||t.qty<=0||typeof t.price!=='number'||!Number.isFinite(t.price)||t.price<=0||!Number.isFinite(t.qty*t.price)||!bounded(t.orderId,40,true)||!bounded(t.tradeId,40,true)||!(t.time===null||bounded(t.time,30))||t.key!==tradeIdentity(t)||(typeof f.from==='string'&&t.date<f.from)||(typeof f.to==='string'&&t.date>f.to))throw Error('Invalid tradebook row '+(i+1)+'. No batch changes saved.');
  const { key, isin, symbol, date, exchange, segment, side, qty, price, orderId, tradeId, time } = t;
  return { key, isin, symbol, date, exchange, segment, side, qty, price, orderId, tradeId, time };
 });
 return {file:{hash:f.hash,name:f.name,from:(f.from??null) as string|null,to:(f.to??null) as string|null,rows:f.rows},trades,last:b.last};
}

export function validateTradebookUpload(body: unknown) {
  const batch = validateTradebookBatch(body);
  const { uploadId, offset } = body as { uploadId?: unknown; offset?: unknown };
  if (uploadId === undefined && offset === undefined && batch.last && batch.file.rows === batch.trades.length) {
    return { ...batch, uploadId: null, offset: 0 };
  }
  if (
    typeof uploadId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uploadId) ||
    typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 ||
    offset >= batch.file.rows || offset % TRADEBOOK_UPLOAD_CHUNK_SIZE !== 0 ||
    batch.file.rows > MAX_TRADEBOOK_FILE_ROWS ||
    batch.trades.length !== Math.min(TRADEBOOK_UPLOAD_CHUNK_SIZE, batch.file.rows - offset) ||
    batch.last !== (offset + batch.trades.length === batch.file.rows)
  ) {
    throw Error('Invalid tradebook upload sequence. Reload the page and retry the file.');
  }
  return { ...batch, uploadId, offset };
}
