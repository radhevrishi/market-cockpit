// Run from frontend with esbuild and playwright-core on NODE_PATH, Chromium on PATH.
// Mount production components with controlled inputs. No application server or external requests.
const {chromium}=require('playwright-core');
const esbuild=require('esbuild');
const assert=require('node:assert/strict');
const mocks={
 'next/dynamic':'export default ()=>()=>null',
 'react-hot-toast':'export default {}',
 'CbMarkControl':'export const CbMarkControl=()=>null,useDecisionsMap=()=>({})',
 'cb-decisions':"export const cbMarkReader=()=>t=>({mark:['X0','X1'].includes(t)?'rejected':null})",
 'use-kept':'export {useState as state} from "react";import {useState} from "react"; export const useKept=(_,x)=>useState(x)',
 'review-fetch':'export const reviewGet=async()=>new Response(JSON.stringify(window.payload))',
 'Transformations':'export const useTrendGate=()=>({stage:{enabled:false},pass:t=>t!==window.excluded}),TrendControl=()=>null,Transformations=()=>null',
 'CallLink':'export default ()=>null',
 'EntryPlan':'export default ()=>null',
};
async function run(){
 const bundle=await esbuild.build({
   stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import ResultsBoard from './src/components/results/ResultsBoard';
    window.mount=(market,mode,large=false)=>{
      const rows=Array.from({length:61},(_,i)=>({t:'X'+i,c:'Fixture '+i,mc:3000,
        fd:i===60?'2026-11-11':'2026-11-09',pts:80-i,ph:'READY',ok:i===2?'fail':'pass',
        tier:i<3?'BLOCKBUSTER':i<15?'STRONG':'MIXED'}));
      if(large)rows.splice(0,rows.length,...Array.from({length:1050},(_,i)=>({
        t:i===10?'M&M':'AA'+i,c:'Firm '+i,sec:i%2?'IT':'Steel',mc:3000,fd:'2026-11-09',
        pts:i===1?50:90,sg:12,ph:'READY',ok:'pass',tier:'STRONG'
      })));
      window.payload={market,rows,builtAt:'2026-11-11T12:00Z',v:'v1',log:[],unread:[]};
      createRoot(document.querySelector('main')).render(<ResultsBoard market={market} mode={mode}/>);
    }`},
   define:{'process.env':'{}','process.env.NODE_ENV':'"production"'},bundle:true,jsx:'automatic',write:false,plugins:[{name:'fixture',setup(b){
     b.onResolve({filter:/.*/},({path})=>{
       const key=path in mocks?path:path.split('/').pop();
       if(key in mocks)return {path:key,namespace:'mock'};
     });
     b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}));
   }}]
 });
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox']});
 try{
   for(const market of ['IN','US'])for(const mode of ['conviction','opportunities']){
     const p=await browser.newPage({viewport:{width:390,height:844}});
     p.setDefaultTimeout(30000);
     p.on('pageerror',console.error);
     await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main><button id="outside">Other control</button>'}));
     await p.goto('http://localhost/fixture?original=1#keep');
     await p.addScriptTag({content:bundle.outputFiles[0].text});
     const key='mc:results:prefs:'+market+':'+mode;
     await p.evaluate(([market,mode,key])=>{
       localStorage.setItem(key,'{"crit":true,"top":true}');
       window.mount(market,mode);
     },[market,mode,key]);
     if(mode==='conviction'){
       assert.equal(await p.locator('.rb-bars').count(),0);
       await p.getByRole('button',{name:'Results by day',exact:true}).click();
     }
     // Global action counts exclude deliberate rejections. The calendar still
     // reports the full population before the user's list filters apply.
     await p.waitForFunction(()=>document.querySelectorAll('.rb-kpi button b')[1]?.textContent==='13');
     if(mode==='opportunities')await p.waitForFunction(()=>document.querySelector('.rb-kpi button b')?.textContent==='58');
     const bars=p.locator('.rb-bars button');
     await bars.first().waitFor();
     const started=Date.now();
     await bars.first().click();
     await p.getByText('9 Nov 2026 · 60 of 60 visible',{exact:true}).waitFor();
     assert.equal(await p.locator('.rb-r').count(),60);
     await p.getByRole('button',{name:'Apply list filters',exact:true}).click();
     await p.getByText('9 Nov 2026 · 12 of 60 visible',{exact:true}).waitFor();
     console.log(market, mode, 'day to matching rows (ms)',Date.now()-started);
     assert.equal(await p.locator('.rb-r').count(),12);
     assert.equal(await p.locator('#rb-X2').count(),0);
     await p.locator('#rb-X3 .rb-r').click();
     await p.getByText('Mark result reviewed',{exact:true}).click();
     await p.getByText(/No change to the reviewed result/).waitFor();
     await p.locator('#rb-X3 .rb-r').click();
     await p.mouse.move(1,1);
     await bars.last().focus();
     const preview=p.locator('.rb-map [aria-live]');
     await preview.filter({hasText:'11 Nov · 0/1 top grades'}).waitFor();
     await p.locator('#outside').focus();
     await preview.filter({hasText:'Select another date or choose All dates.'}).waitFor();
     await p.locator('.rb-map').getByText('9 Nov 2026 · 15/60 top grades').waitFor();
     await p.getByText('Show all grades for this date').click();
     assert.equal(await p.locator('#rb-X0').getByText(/rejected/).filter({visible:true}).count(),1);
     await bars.last().click();
     await p.getByText('11 Nov 2026 · 1 of 1 visible',{exact:true}).waitFor();
     await p.locator('#rb-X60').waitFor();
     assert.match(await p.locator('#rb-X60').innerText(),/MIXED/i);
     const pick=p.getByRole('combobox',{name:'Filing date',exact:true});
     await pick.selectOption('');
     await p.getByText(/All dates · 61 visible/).waitFor();
     await pick.selectOption('2026-11-09');
     assert.equal(await p.locator('.rb-r').count(),60);
     await pick.selectOption('2026-11-11');
     await p.getByRole('button',{name:'Apply list filters',exact:true}).click();
     await p.getByText('See the companies',{exact:true}).click();
     await p.locator('#rb-X60').waitFor();
     await p.getByText('Clear date',{exact:true}).click();
     assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),'{"crit":true,"top":true}');
     assert.equal(p.url(),'http://localhost/fixture?original=1#keep');
     await p.getByText('Show every grade across all dates',{exact:true}).click();
     await p.getByText(/All dates · 61 visible/).waitFor();
     await p.locator('.rb-fil input[type=search]').fill('X60');
     await p.locator('#rb-X60').waitFor();
     assert.equal(await p.locator('.rb-r').count(),1);
     await p.getByRole('button',{name:'Apply list filters',exact:true}).click();
     assert.equal(await p.locator('.rb-r').count(),12);
     assert.equal(await p.evaluate(m=>!!localStorage.getItem('mc:result-review:v1:'+m+':X3'),market),true);
     if(mode==='opportunities'){
       await p.locator('.rb-kpi button').first().click();
       await p.getByText('Restore saved filters',{exact:true}).waitFor();
       assert.equal(await p.locator('.rb-r').count(),58);
       assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),'{"crit":true,"top":true}');
       await p.getByText('Restore saved filters',{exact:true}).click();
       assert.equal(await p.locator('.rb-r').count(),12);
     }
     if(process.env.MC_SCREENSHOTS){
       for(const width of [390,768,1366,1920]){
         await p.setViewportSize({width,height:1000});
         await p.addStyleTag({content:'body{font:14px Arial;--mc-bg-1:#f6fafb;--mc-bg-0:white;--mc-text-0:#081728;--mc-text-1:#0c243b;--mc-text-3:#59708a;--mc-border-1:#d2dde6;--mc-accent:#007e77;--mc-info:#1769ad;--mc-bearish:#b83d35}button{font:inherit;background:none;border:none;color:inherit}'});
         await p.screenshot({path:process.env.MC_SCREENSHOTS+'/'+market+'-'+mode+'-'+width+'.png'});
         assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal page overflow');
       }
     }
     console.log(market,mode,'passed');
     await p.close();
   }
   // Production regression: the prior snapshot had an EMA for MEHTAHITEC.
   // The next one did not. The dated result must still be readable.
   const missing=await browser.newPage({viewport:{width:390,height:844}});
   await missing.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main/>'}));
   await missing.goto('http://localhost/watchlists?tab=conviction&d=2026-11-11');
   await missing.addScriptTag({content:bundle.outputFiles[0].text});
   await missing.evaluate(()=>{window.excluded='X60'; window.mount('IN','conviction')});
   await missing.locator('#rb-X60 [data-g="MIXED"]:visible').waitFor({timeout:8000});
   await missing.locator('[aria-label="Evidence for X60"]').getByText('200 EMA unavailable',{exact:true}).waitFor();
   await missing.locator('.rb-bars button').first().click();
   await missing.locator('#rb-X60').waitFor({state:'detached'});
   await missing.locator('.rb-bars button').last().click();
   await missing.locator('#rb-X60').waitFor();
   await missing.getByText('Apply list filters',{exact:true}).click();
   assert.equal(await missing.locator('#rb-X60').count(),0);
   await missing.getByText('See the companies').click();
   await missing.locator('#rb-X60').waitFor();
   await missing.getByText('Clear date',{exact:true}).click();
   assert.equal(await missing.locator('#rb-X60').count(),0);
   await missing.close();
   console.log('Missing EMA: dated filing labelled, hidden on return to ranking');
   const link=await browser.newPage({viewport:{width:390,height:844}});
   await link.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main/>'}));
   await link.goto('http://localhost/earnings-opportunities?ticker=X60&d=2026-11-11');
   await link.addScriptTag({content:bundle.outputFiles[0].text});
   await link.evaluate(()=>{window.excluded='X60'; window.mount('IN','opportunities')});
   const filing=link.getByRole('region',{name:'Linked earnings result'});
   await filing.waitFor({timeout:8000});
   assert.match(await filing.innerText(),/X60.*MIXED/);
   assert.match(await filing.innerText(),/11 Nov 2026.*Outside EMA filter/);
   assert.equal(await link.locator('.rb-r').count(),0);
   await link.close();
   console.log('Direct dated result outside EMA opened separately from the filtered list');
   const p=await browser.newPage({viewport:{width:1366,height:900}});
   await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main/>'}));
   await p.goto('http://localhost/large');
   await p.addScriptTag({content:bundle.outputFiles[0].text});
   await p.evaluate(()=>window.mount('IN','conviction',true));
   await p.locator('.rb-r').first().waitFor();
   await p.getByText('How ranking works',{exact:true}).click();
   await p.getByText('Follow-through 35',{exact:true}).waitFor();
   await p.getByLabel('Sort by',{exact:true}).selectOption('sg');
   assert.equal(await p.locator('.rb-r .rb-pt').first().innerText(),'90');
   const search=p.locator('.rb-fil input[type=search]');
   await search.fill('M&M');
   await p.locator('[id="rb-M&M"] .rb-r').waitFor();
   assert.equal(await p.locator('.rb-r').count(),1);
   await search.fill('NO-COMPANY');
   await p.locator('.rb-r').first().waitFor({state:'detached'});
   await p.close();
   console.log('IN 1050 rows, score tie and special ticker passed');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
