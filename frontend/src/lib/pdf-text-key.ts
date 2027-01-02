import {createHash} from 'node:crypto';

// Keep cache-only consumers independent of the PDF parser and network logic.
export function pdfTextKey(url:string){
  return 'pdf-text:v2:'+createHash('sha256').update(url).digest('hex').slice(0,24);
}
