// Offline fixture. Run from frontend with esbuild, playwright-core and CHROMIUM available.
const es=require('esbuild'),fs=require('fs');const F=process.cwd(), D=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'rotation-charts-'));
const out=process.env.QA_EVIDENCE_DIR;
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
await es.build({stdin:{loader:'tsx',resolveDir:F,contents:`import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import W,{useWatchlistStore} from '@/components/charts/WatchlistPanel'
import RotationCommand from '@/components/rotation/RotationCommand'
import '@/components/rotation/rotation.css'
import ChartWorkspace from '@/components/charts/ChartWorkspace'
import {groupStats} from '@/lib/rotation-engine/groups'
import {CHART_WATCHLISTS_KEY} from '@/lib/chart-watchlist'
const P=new URLSearchParams(location.search)
let n=+(P.get('n')||'5')
const rows=Array.from({length:n},(_,i)=>({m:'IN',t:['ZEE','M&M','ACE','RELIANCE','MACPOWER'][i]||'SYM'+i}))
if(!localStorage.getItem(CHART_WATCHLISTS_KEY))localStorage.setItem(CHART_WATCHLISTS_KEY,JSON.stringify({activeId:'demo',bookAuto:['IN','US'],lists:[{id:'demo',name:'Demo',sections:[{id:'one',name:'One',items:rows,collapsed:false}]}]}))
function Watch(){const [store,update]=useWatchlistStore();const [t,set]=useState('');return <div style={{maxWidth:350,height:640}}><W store={store} update={update} currentKey={t} onPick={(m,t)=>set(m+':'+t)}/></div>}
let names=['Solar','Software','Pharma','Hardware','Health','Finance','Tech','Financials','Energy'];
const stocks=Array.from({length:n},(_,i)=>({t:'IN'+i,n:'Firm '+i,mc:1000,adv:200,px:140,chg:0,s:70,cov:100,fl:[],th:'T'+(i%3),ind:'ind:'+names[3+i%3],sectorEstimated:true,sec:'sec:'+['Tech','Financials','Energy'][i%3],x1:i%3===2?null:i%3===0?5:-5,x3:i%3===2?null:i%3===0?8:-10,x6:i/2,x12:-10,rs:80,rs1:60,rs4:42,v50:5,st:2,priceDate:'2026-12-30',p:{rs:[1,2],stage:[1,2],inst:[1,2],base:[1,2],growth:[1,2]}}))
const groups=names.map((name,i)=>groupStats(i>5?'sec:'+name:i>2?'ind:'+name:'T'+i,name,'',i>5?'sector':i>2?'industry':'theme','category',stocks.filter((s,j)=>j%3===i%3).map(s=>({s,row:{}})),null))
const p={market:'IN',session:'2026-12-30',indexClose:'2026-12-30',builtAt:'2026-12-30T12:00:00Z',benchName:'Nifty 50',left:{stale:1,illiquid:0,conflict:0,noScore:0,circuit:0},groups,stocks,lists:[],bar:{state:'UNKNOWN',label:'Unknown',votes:[],benches:[]},feed:[],notes:[],track:{days:0,bands:[]}}
function Group(){const [list,change]=useState(null);const [sel,set]=useState(null);return <div className="rot"><output>{sel||'all'}</output><RotationCommand p={p} market="india" list={list} onList={change} group={sel} onGroup={set}/></div>}
const s=P.get('s')
createRoot(document.getElementById('root')).render(s==='group'?<Group/>:s==='error'?<RotationCommand p={null} loading={false} err="Error" onRetry={()=>document.title="Retrying"}/>:s==='chart'?<ChartWorkspace/>:<Watch/>)
`},bundle:true,minify:true,jsx:'automatic',outfile:D+'/fixture.js',nodePaths:[F+'/node_modules'],alias:{'@':F+'/src'},define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'mock',setup(b){
 b.onResolve({filter:/^next\/(dynamic|navigation)$/},a=>({path:a.path,namespace:'m'}))
 b.onLoad({filter:/.*/,namespace:'m'},({path})=>({contents:path==='next/dynamic'?'export default ()=>()=>null':'export const useRouter=()=>({push:()=>{}});export const useSearchParams=()=>new URLSearchParams(location.search);export const usePathname=()=>location.pathname'}))
}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox','--disable-gpu']})
try {
for(const [width,scheme] of [[390,'light'],[768,'dark'],[1366,'light']]){
 const p=await browser.newPage({viewport:{width,height:860},colorScheme:scheme})
 const errors=[],warnings=[],requests=[];p.setDefaultTimeout(14000);p.on('pageerror',e=>{errors.push(e.stack.slice(0,320));console.log(e.message)});p.on('console',e=>{if(['warning','error'].includes(e.type()))warnings.push(e.text().slice(0,160))})
 const bars={};for(const [k,v] of Object.entries({c:100,o:99,h:101,l:98,v:12000,t:0}))bars[k]=Array.from({length:300},(_,i)=>k==='t'?Date.UTC(2025,9,1+i):v+i)
 await p.route('**/*',r=>{
 let u=new URL(r.request().url()),q=u.pathname
 if(q==='/main.js')return r.fulfill({path:D+'/fixture.js',contentType:'application/javascript'})
 if(q==='/main.css')return r.fulfill({path:D+'/fixture.css',contentType:'text/css'})
 if(q.includes('/results-trend'))return r.fulfill({json:{market:'IN',at:'2026-12-30',rows:Array.from({length:15},(_,i)=>['IN'+i,i===13?90:110,100])}})
 if(q.startsWith('/api/')){requests.push(q+u.search.slice(0,60));return r.fulfill({json:q.includes('/chart/')?{ok:true,market:'IN',ticker:'ACE',interval:u.searchParams.get('interval'),basis:u.searchParams.get('basis')||'price',asOf:'2026-07-26T14:00:00Z',lastBarAt:'2026-07-27',bars,currency:'INR',provenance:{quoteAt:'2026-07-26T12:00:00Z',source:'QA',priceBasis:'split adjusted'}}:q.includes('quotes')?{ok:true,quotes:{}}:{ok:false}})}
 return r.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>:root{color-scheme:'+scheme+';--mc-bg-0:Canvas;--mc-bg-1:Canvas;--mc-text-0:CanvasText;--mc-text-1:CanvasText;--mc-text-2:CanvasText;--mc-text-3:GrayText;--tc-faint:GrayText;--tc-text:CanvasText;--tc-dim:CanvasText;--mc-bg-2:Canvas;--mc-border-1:ButtonBorder;--mc-border-2:ButtonBorder;--mc-accent:LinkText;--tc-accent:LinkText}*{box-sizing:border-box}body{margin:0;font:14px Arial}</style><link rel="stylesheet" href="/main.css"><div id="root"></div><script>window.process={env:{}}</script><script src="/main.js"></script>'})})

 async function go(s,n=15){
   const t=Date.now();
   await p.goto('https://mock.test/?t=ACE&m=IN&s='+s+'&n='+n);
   await p.locator('#root > *:visible').first().waitFor();
   const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   console.log(width,scheme,s,n,'render ms',Date.now()-t,'overflow',overflow);
   assert.equal(overflow,0);
 }
 const screenshot=async name=>{if(out)await p.screenshot({path:out+'/after-'+name+width+'.png'})};
 const button=name=>p.getByRole('button',{name,exact:true});
 await go('watch',5);
 const sort=p.getByRole('button',{name:/^Symbol/}).first();
 await sort.click();
 await button('Actions for M&M').click();
 await p.getByRole('menuitem',{name:'Add note'}).click();
 const note=p.getByLabel('Note for M&M');
 await note.fill('Review EBITDA & margin');
 await button('Save note').click();
 await button('Edit note for M&M').waitFor();
 await p.reload();
 await sort.waitFor();
 assert.match(await sort.innerText(),/▲/);
 assert.equal(await button('Edit note for M&M').getAttribute('title'),'Review EBITDA & margin');
 const search=p.getByLabel('Search watchlist');
 await search.fill('EBITDA');
 assert.equal(await p.getByRole('grid').getAttribute('aria-rowcount'),'1');
 await search.fill('');
 await button('Add a symbol').click();
 await p.getByLabel('Symbol to add').fill('TCS');
 await p.getByLabel('Symbol to add').press('Enter');
 await button('Actions for TCS').click();
 await p.getByRole('menuitem',{name:'Remove TCS'}).click();
 await button('Actions for TCS').waitFor({state:'detached'});
 await button('Retry').waitFor();
 const count=()=>requests.filter(v=>v.includes('chart-quotes')).length;
 const before=count();
 await button('Retry').click();
 await button('Retry').waitFor();
 assert.ok(count()>before);
 await screenshot('watch');
 await go('group');
 const rowNames=p.locator('.rot-gr[aria-selected] .rot-name');
 await p.locator('.rot-gr[aria-selected]').first().press('Enter');
 assert.equal(await p.locator('output').innerText(),'T0');
 await button('Industries').click();
 assert.equal(await p.locator('output').innerText(),'all');
 await button('Quadrant').click();
 assert.match(await rowNames.last().innerText(),/Finance/);
 await button('Sectors').click();
 assert.match(await p.getByLabel('Sector coverage').innerText(),/Estimated sectors.*15\/15 classified/);
 for(const period of ['1M','3M','12M','6M']){
   await button(period).click();
   assert.equal(await button(period).getAttribute('aria-pressed'),'true');
 }
 assert.match(await rowNames.first().innerText(),/Energy/);
 const stockRead=p.locator('[aria-label="Stock momentum"]');
 await stockRead.waitFor();
 assert.equal(await p.getByLabel('Above 200 EMA').isChecked(),true);
 assert.match(await stockRead.innerText(),/14\/14 measured/);
 assert.match(await stockRead.innerText(),/IN14 \+7.0 pp/);
 await rowNames.first().click();
 assert.equal(await p.locator('output').innerText(),'sec:Energy');
 assert.match(await stockRead.innerText(),/5\/5 measured/);
 await button('Market-wide').click();
 await p.getByLabel('Above 200 EMA').uncheck();
 assert.match(await stockRead.innerText(),/15\/15 measured/);
 await p.locator('#root').evaluate(()=>window.scrollTo(0,0));
 await screenshot('group');
 for(const control of await p.locator('.rot-head button').all())await control.click();
 await go('error');
 assert.equal(await p.locator('.rot-bones').count(),0);
 await button('Retry').click();
 assert.equal(await p.title(),'Retrying');
 await p.evaluate(()=>localStorage.clear());
 await go('watch',1001);
 assert.equal(await p.getByRole('grid').getAttribute('aria-rowcount'),'1000');
 assert.ok(await p.locator('.mcwl-row').count()<100);
 await p.locator('.mcwl-row').first().press('End');
 await p.locator('[data-key="IN:SYM999"][aria-selected="true"]').waitFor();
 await p.locator('[data-key="IN:SYM999"]').press('ArrowUp');
 await p.locator('[data-key="IN:SYM998"][aria-selected="true"]').waitFor();
 await p.locator('[data-key="IN:SYM998"]').press('Home');
 await p.locator('[data-key="IN:ZEE"][aria-selected="true"]').waitFor();
 await sort.click();
 await p.locator('[data-key="IN:ZEE"][aria-selected="true"]').press('Home');
 await p.locator('[data-key="IN:ACE"][aria-selected="true"]').waitFor();
 await search.fill('SYM998');
 await button('Actions for SYM998').waitFor();
 await p.evaluate(()=>localStorage.clear());
 await go('chart');
 await p.locator('canvas').first().waitFor({state:'attached'});
 await p.getByText('QA',{exact:true}).first().waitFor({state:'attached'});
 for(const key of ['W','M','D','TR'])await p.locator('button').filter({hasText:new RegExp('^'+key+'$')}).first().click();
 await p.getByText('TR · 0 dividends',{exact:true}).waitFor();
 await screenshot('chart');
 console.log('requests',requests.length,'errors',errors,'warnings',warnings);
 assert.deepEqual(errors,[]);
 assert.deepEqual(warnings,[]);
 await p.close();
}
}finally{await browser.close()}
})().finally(()=>fs.rmSync(D,{recursive:true,force:true})).catch(err=>{console.error(err);process.exitCode=1});
