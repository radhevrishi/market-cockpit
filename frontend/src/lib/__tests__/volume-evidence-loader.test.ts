import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {readVolumeEvidence,type VolumeEvidence} from '../command-center/volume-evidence-loader';
import {chartApiUrl} from '../chart-load-cache';
const price={ok:true,market:'US',ticker:'ABC',requestedExchange:null,interval:'1d',basis:'price'};
const sym={t:'ABC',m:'US' as const};
test('technical evidence arrives before a slow earnings archive',async()=>{
 let finish:(v:unknown)=>void=()=>{};const delayed=new Promise(r=>{finish=r});
 let first:()=>void=()=>{};const published=new Promise<void>(r=>{first=r});const seen:VolumeEvidence[]=[];
 const done=readVolumeEvidence(sym,'2026-12-03',url=>{
  if(!url.includes('/chart/'))return delayed;
  assert.equal(url,chartApiUrl(sym.t,sym.m,undefined,'D','2y','price'));
  return Promise.resolve(price);
 },e=>{seen.push(e);first()});
 await published;assert.equal(seen.length,1);assert.deepEqual(seen[0].dates,[]);
 finish({ok:true,market:'US',tickers:['ABC'],earningsDates:[{ticker:'ABC',date:'2026-11-01'},{ticker:'ABC',date:'2026-11-01'},{ticker:'XYZ',date:'2026-11-02'},{ticker:'ABC',date:'2027-01-01'}]});await done;
 assert.deepEqual(seen[1].dates,['2026-11-01']);
});
test('failed archive preserves technical evidence; mismatched chart is rejected',async()=>{
 const seen:VolumeEvidence[]=[];
 await readVolumeEvidence(sym,'2026-12-03',async url=>{if(url.includes('/chart/'))return price;throw Error('archive unavailable')},e=>seen.push(e));
 assert.equal(seen.length,2);assert.equal(seen[1].archiveStatus,'Results archive unavailable');
 await assert.rejects(readVolumeEvidence(sym,'2026-12-03',async()=>({...price,market:'IN'}),()=>assert.fail('wrong stock published')),/listing mismatch/);
 await assert.rejects(readVolumeEvidence({t:'ABC',m:'IN',x:'BSE'},'2026-12-03',async()=>({...price,market:'IN',requestedExchange:'NSE'}),()=>assert.fail('wrong listing published')),/listing mismatch/);
});
test('a cancelled symbol never publishes late data',async()=>{
 let active=true;const seen:VolumeEvidence[]=[];
 await readVolumeEvidence(sym,'2026-12-03',async url=>{if(url.includes('/chart/')){active=false;return price}return null},e=>seen.push(e),()=>active);
 assert.equal(seen.length,0);
});
test('all chart workspaces mount the visible shared score, outside collapsed stock details',()=>{
 const read=(p:string)=>readFileSync(resolve(process.cwd(),'src',p),'utf8');
 const cc=read('components/command-center/CommandCenter.tsx');
 assert.match(cc,/<ChartCell[^>]*\bpro\b/);
 assert.ok(cc.indexOf("<VolumeQualityStrip")>cc.indexOf('className="mc-cc-nav"') && cc.indexOf("<VolumeQualityStrip")<cc.indexOf('<div id="mc-cc-stock-details"'));
 const workspace=read('components/charts/ChartWorkspace.tsx');
 assert.ok(workspace.indexOf('<VolumeQualityStrip')>workspace.indexOf('className="ct-bar"') && workspace.indexOf('<VolumeQualityStrip')<workspace.indexOf('className="ct-search"'));
 const grid=read('components/charts/MultiChart.tsx');
 assert.match(grid, /!pro&&!contract&&<VolumeQualityStrip[^>]*symbol=\{cell\}/);
 assert.ok(grid.indexOf("<VolumeQualityStrip")<grid.indexOf("<form onSubmit",grid.indexOf("mc-mcell-hd")));
 assert.ok(grid.indexOf("<VolumeQualityStrip")<grid.indexOf("</header>",grid.indexOf("mc-mcell-hd")));
 assert.match(grid,/grid-template-rows: auto auto auto 1fr; min-height: 340px/);   // zzz1369: + the anchored-VWAP row
 assert.doesNotMatch(grid,/data-volume-strip/);
 const strip=read('components/command-center/VolumeQualityStrip.tsx');
 assert.match(strip,/<b>Volume Score<\/b>/);
 assert.match(strip,/showModal\(\)/);
 assert.match(strip,/<dialog/);
 assert.doesNotMatch(strip,/<details/);
});
