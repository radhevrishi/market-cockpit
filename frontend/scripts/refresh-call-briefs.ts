// Rebuild historical briefs from the EXACT text used for the indexed scans.
// Usage: tsx scripts/refresh-call-briefs.ts <folder of pdfSha256.txt files>.
// Incoming documents use generateBrief directly before the retained text is shortened.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import index from '../src/lib/india-call-index.json';
import evidence from '../src/lib/india-call-evidence.json';
import type {CallScan} from '../src/lib/call-brief';
import {generateBrief,type AutoBrief} from '../src/lib/call-auto-generate';

const items=evidence as unknown as Record<string,{scanTextSha256:string;scan:CallScan}>;
const rows:Record<string,AutoBrief>={};
for(const item of index.sources){
 const id=item.pdfSha256;
 const raw=readFileSync(join(process.argv[2],id+'.txt'),'utf8');
 if(createHash('sha256').update(raw).digest('hex')!==items[id].scanTextSha256)throw Error('Mismatched transcript '+id);
 // An earnings section sliced from a larger filing no longer has reliable physical page numbers.
 const result=generateBrief('startAt' in item?raw.replace(/\f/g,'\n'):raw,items[id].scan);
 rows[id]=result;
 console.log(item.ticker,item.day,result.lead.length,result.points.length,result.questions.length);
}
writeFileSync('src/lib/archived-call-briefs.json','{\n'+Object.entries(rows).map(([k,v])=>JSON.stringify(k)+':'+JSON.stringify(v)).join(',\n')+'\n}\n');
