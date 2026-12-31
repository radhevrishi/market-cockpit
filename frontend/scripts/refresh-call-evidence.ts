// Rebuild the public filing extracts with Node 22 + tsx. Supply a directory of
// verified PDFs named <pdfSha256>.pdf, or let the script read from the index.
// No network in the app, no portfolio inputs, no model calls. Run from frontend.
import {readFileSync,writeFileSync} from 'node:fs';
import JSZip from 'jszip';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import index from '../src/lib/india-call-index.json';
import {scanCall} from '../src/lib/call-brief';
import {readVoice} from '../src/lib/call-evidence';

async function main(){
 const input=process.argv[2];
 const rows:Record<string,unknown>={};
 for(const item of index.sources){
  let pdf=input?readFileSync(input+'/'+item.pdfSha256+'.pdf'):Buffer.from(await (await fetch(item.url,{signal:AbortSignal.timeout(30000)})).arrayBuffer());
  if(!input&&'zipSha256' in item){
   if(createHash('sha256').update(pdf).digest('hex')!==item.zipSha256)throw Error('Archive changed. Review '+item.ticker);
   const archive=await JSZip.loadAsync(pdf);
   const files=archive.file(/\.pdf$/i);
   if(files.length!==1)throw Error('Expected one transcript per archive');
   pdf=Buffer.from(await files[0].async('uint8array'));
  }
  const digest=createHash('sha256').update(pdf).digest('hex');
  if(item.pdfSha256!==digest)throw Error('Document changed. Review '+item.ticker+' '+item.day);
  let raw=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8',maxBuffer:8000000});
  if('startAt' in item&&typeof item.startAt==='string'){
   const at=raw.indexOf(item.startAt);
   if(at<0)throw Error('Missing earnings section '+item.ticker);
   raw=raw.slice(at);
  }
  if(raw.length<10000||!/(?:moderator|questions?|operator|management)/i.test(raw))throw Error('No call dialogue for '+item.ticker);
  const scan=scanCall(raw);
  if(!scan.entries.length)throw Error('No retained passages for '+item.ticker);
  rows[digest]={scanTextSha256:createHash('sha256').update(raw).digest('hex'),scan,voice:readVoice(raw)};
  console.log(item.ticker,item.day,scan.entries.length,'passages',new Set(scan.entries.flatMap(x=>x.ids)).size,'patterns');
 }
 writeFileSync('src/lib/india-call-evidence.json',JSON.stringify(rows,null,1)+'\n');
}
main().catch(e=>{console.error(e);process.exitCode=1});
