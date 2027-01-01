// Run from frontend with a directory of PDF-SHA256.txt extractions. Only
// fill gaps when the bytes match the text originally used to create the scan.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {readVoice,type Voice} from '../src/lib/call-evidence';
import {forwardedTranscript} from '../src/lib/exchange-call-proof';
const dir=process.argv[2];
if(!dir)throw Error('Provide the directory of verified PDF extracts');
const file='src/lib/india-call-evidence.json';
const raw=readFileSync(file,'utf8');
const data:Record<string,{voice?:Voice;scanTextSha256:string}>=JSON.parse(raw);
let count=0;
for(const [id,d] of Object.entries(data)){
 if(!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid PDF identifier');
 const text=readFileSync(join(dir,id+'.txt'),'utf8');
 if(createHash('sha256').update(text).digest('hex')!==d.scanTextSha256)throw Error('Text mismatch '+id);
 if(d.voice||forwardedTranscript(text))continue;
 const voice=readVoice(text);
 if(voice){d.voice=voice;count++}
}
if(count)writeFileSync(file,JSON.stringify(data,null,1)+(raw.endsWith('\n')?'\n':''));
console.log('Verified',Object.keys(data).length,'extractions and restored',count,'speaker records');
