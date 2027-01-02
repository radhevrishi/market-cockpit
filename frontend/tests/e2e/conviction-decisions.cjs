// Run from frontend with esbuild and playwright-core on NODE_PATH.
// Exercise the actual results board, trend gate and transformation view offline.
const {chromium}=require('playwright-core');
const esbuild=require('esbuild');
const assert=require('node:assert/strict');
const {require:load}=require('tsx/cjs/api');
const {callTopics}=load('../../src/lib/transformation-call-evidence.ts',__filename);
const {reviewCall}=load('../../src/lib/call-review.ts',__filename);
const mocks={
 'next/dynamic':'import {lazy} from "react";export default loader=>lazy(loader)',
 'react-hot-toast':'export default {}',
 'CbMarkControl':'export const CbMarkControl=()=>null,useDecisionsMap=()=>({})',
 'cb-decisions':"export const cbMarkReader=()=>t=>({mark:null})",
 'use-kept':'import {useState} from "react"; export const useKept=(_,x)=>useState(x)',
 'CallLink':'export default ()=>null',
 'EntryPlan':'export default ()=>null',
 'useBookWatchlistSync':"export const readBook=async()=>({ok:true,items:[{t:'MENONBE'}]})",
 'useAskScope':'export const useAskScope=()=>{}',
};
const at='2026-11-18T10:00:00Z';
const rows=['MENONBE','ACE','BELOW','ACER'].map((t,i)=>({t,c:'Firm '+i,tier:'STRONG',ph:'READY',fd:i?'2026-11-12':'2026-10-29',
 mc:i?33000:4000,sg:i?19.1:55.6,pg:114.3,om:20,omp:16,pts:74,ok:'pass',sx:i?null:40,en:'UNKNOWN',q:'Q2 FY27'}));
const evidence=rows.map(({t,fd,q})=>({t,cash:.61,roce:22,accel:18.3,facts:[],callTopics:callTopics('IN',t,fd,q,[],Date.parse(at))}));
// A risk alone must be visible even when all other risk checks are clear.
Object.assign(evidence.find(x=>x.t==='ACER'),{cash:1,accel:0,callTopics:[{
 id:4,date:'2026-11-17',state:'risk',source:'Call p. 6',text:'Commercial production has been delayed.'
}]});
const reviews=rows.map(r=>reviewCall({...r,prevSalesYoy:12},'IN',r.t==='MENONBE'?[{kind:'TRANSCRIPT',day:'2026-11-03',url:'https://example.test/t.pdf',rows:[]}]:[]));
const log=['2026-11-03','2026-11-04'].map((d,i)=>({at:d+'T10:00Z',t:'MENONBE',c:'Firm 0',k:i?'added':'out',from:i?'MIXED':'STRONG',to:i?'STRONG':'MIXED',why:i?'Fresh change':'Older change'}));
async function run(){
 const bundle=await esbuild.build({
   stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import ResultsBoard from './src/components/results/ResultsBoard';
    createRoot(document.querySelector('main')).render(<ResultsBoard market="IN" mode="conviction"/>);`},
   bundle:true,jsx:'automatic',write:false,define:{'process.env':'{}'},plugins:[{name:'fixture',setup(b){
     b.onResolve({filter:/.*/},({path})=>{
       const key=path in mocks?path:path.split('/').pop();
       if(key in mocks)return {path:key,namespace:'mock'};
     });
     b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}));
   }}]
 });
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
 for(const width of [1366,390]){
  const page=await browser.newPage({viewport:{width,height:850}});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.setDefaultTimeout(10000);
  await page.clock.install({time:new Date(at)});
  let version='v1',reads=0,calendar;
  let boardRows=rows;
  await page.route('**/*',route=>{
   const url=new URL(route.request().url()),path=url.pathname.split('/').pop();
   const ok=data=>route.fulfill({json:{market:'IN',...data}});
   if(path==='watchlists')return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>*{box-sizing:border-box}body{font:14px Arial;--mc-bg-0:white;--mc-bg-1:#eff4fa;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77}</style><main></main>'});
   if(path==='results-book')return ok({rows:boardRows,v:version,log,unread:[],builtAt:at,pricesAt:at});
   if(path==='results-trend'&&url.searchParams.get('adr'))return ok({rows:[['ACE',3.24],['MENONBE',6]],at,session:'2026-11-18'});
   if(path==='results-trend'&&url.searchParams.get('stage'))return ok({rows:[['ACE',2],['MENONBE',2],['BELOW',2],['ACER',1]],week:'2026-11-13',at,unknown:0});
   if(path==='results-trend')return ok({rows:boardRows.map(r=>[r.t,r.t==='BELOW'?95:105,100]),at});
   if(path==='results-transformations'){
    reads++;
    if(reads===1)return route.fulfill({status:403,json:{error:'Unavailable'}});
    if(reads===2)version='v2';
    return ok({rows:evidence,at,v:version,warnings:[],checkedAt:at});
   }
   if(path==='results-calls')return ok({rows:reviews,at,version,warnings:[]});
   if(path==='calendar'){
    calendar=url.searchParams;
    return ok({by_date:{'2026-11-18':rows.map(({t})=>({ticker:t})),'2026-11-10':[{ticker:'OLD'}]}});
   }
   return route.abort();
  });
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const region=name=>page.getByRole('region',{name,exact:true});
  const checkWidth=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width+' '+page.url());
  const snap=async name=>{if(process.env.MC_SCREENSHOTS)await page.screenshot({path:process.env.MC_SCREENSHOTS+'/cb-'+name+width+'.png'})};
  try{
   await page.goto('http://localhost/watchlists?tab=conviction&view=analytics');
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   await page.getByText('Retry data',{exact:true}).waitFor();
   await page.clock.fastForward(65000);
   await region('Transformation decisions').waitFor();
   await page.waitForFunction(()=>document.querySelector('.tx-brief')?.innerText.includes('call patterns'));
   assert.equal(version,'v2');
   assert.equal(reads,3);
   await page.getByLabel('Review filter').selectOption('All');
   const briefs=page.locator('.tx-brief');
   const texts=await briefs.allInnerTexts();
   assert.equal(texts.length,3);
   assert.match(texts.find(t=>t.includes('MENONBE')),/5\/15 call patterns/);
   assert.match(texts.find(t=>t.includes('ACE\n')),/9\/15 call patterns/);
   assert.equal(await page.locator('.tx-strip button').count(),6);
   await snap('theses');await checkWidth();
   const warning=page.locator('#thesis-ACER');
   assert.equal(await warning.getAttribute('data-state'),'risk');
   assert.match(await warning.innerText(),/0\/15 call patterns · 0 reported · 0 planned · 1 risk/);
   await page.getByLabel('Review filter').selectOption('Call patterns');
   assert.equal(await warning.count(),0);
   await page.getByLabel('Review filter').selectOption('New disclosures');
   assert.equal(await warning.count(),1);
   await page.locator('.tx-extra > summary').click();
   await page.getByLabel('Risk',{exact:true}).selectOption('clear');
   assert.equal(await warning.count(),0);
   await page.getByLabel('Risk',{exact:true}).selectOption('flagged');
   assert.equal(await warning.count(),1);
   await checkWidth();
   await tab('Call review');
   await region('Call review priorities').waitFor();
   const missing=page.getByRole('button',{name:'Missing calls · 2'});
   assert.equal(await page.locator('.cv-ticker').count(),1);
   await missing.click();
   assert.equal(await page.locator('.cv-ticker').count(),2);
   assert.doesNotMatch(await page.locator('tbody').innerText(),/MENONBE|BELOW/);
   await checkWidth();
   await tab('Coming up');
   const upcoming=region('Upcoming results');
   await upcoming.waitFor();
   assert.equal(calendar.get('from'),'2026-11-18');assert.equal(calendar.get('to'),'2027-01-02');
   const size=page.getByLabel('Company size');
   if(!(await size.isVisible()))await page.getByRole('button',{name:'Filters',exact:true}).click();
   await size.selectOption({label:'Small and mid only'});
   assert.match(await upcoming.innerText(),/All dates · 1/);
   assert.match(await upcoming.innerText(),/Held · 1/);
   await checkWidth();
   await tab('What changed');
   await region('Grade changes').waitFor();
   assert.match(await page.locator('body').innerText(),/Fresh change/);
   assert.doesNotMatch(await page.locator('body').innerText(),/Older change/);
   await checkWidth();
   await tab('Does it work?');
   await region('Results against the index').waitFor();
   await checkWidth();
   await page.goto('http://localhost/watchlists?tab=conviction&view=analytics&ticker=ACE');
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   await page.waitForFunction(()=>document.querySelector('.tx-brief')?.innerText.includes('9/15'));
   assert.equal(await briefs.count(),1);
   await checkWidth();
   // The newest matching reports used to disappear under the collapsed
   // Extended/Fading groups. The most recent date is outside the list filters.
   boardRows=[
    {...rows[0],pts:97},
    {...rows[1],mc:3000,ph:'EXT',pts:40,fd:'2026-11-16'},
    {...rows[2],mc:3000,fd:'2026-11-17'},
    {...rows[3],mc:3000,ph:'FADE',pts:42,fd:'2026-11-16'},
    {...rows[1],t:'LARGE',fd:'2026-11-14'},
    {...rows[1],mc:3000,t:'OTHER',tier:'MIXED',fd:'2026-11-17'},
   ];
   await page.goto('http://localhost/watchlists?tab=conviction');
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   const order=region('Earnings dates');
   const tickers=()=>page.locator('.rb-tbl [id^="rb-"]').evaluateAll(els=>els.map(e=>e.id.slice(3)));
   await page.locator('#rb-MENONBE').waitFor();
   const ema=page.getByRole('checkbox',{name:'Above 200 EMA'});
   assert.ok(await ema.isChecked());
   await order.getByText('Newest first').click();
   assert.deepEqual(await tickers(),['ACER','ACE','MENONBE']);
   await order.getByText('Latest in your list · 16 Nov 2026').waitFor();
   await order.getByText(/Latest graded earnings · 17 Nov 2026/).click();
   assert.match(await order.innerText(),/BELOW[\s\S]*Outside EMA filter/);
   assert.match(await order.innerText(),/OTHER[\s\S]*MIXED/);
   assert.deepEqual(await tickers(),['ACER','ACE','MENONBE']);
   await checkWidth();await snap('date-order');
   await order.getByText(/Latest graded earnings · 17 Nov 2026/).click();
   await order.getByText('Oldest first').click();
   assert.deepEqual(await tickers(),['MENONBE','ACER','ACE']);
   await page.reload();
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   await page.locator('#rb-ACE').waitFor();
   assert.deepEqual(await tickers(),['MENONBE','ACER','ACE']);
   const search=page.locator('.rb-fil input[type=search]');
   await search.fill('ACE');
   await order.getByText('Newest first').click();
   assert.deepEqual(await tickers(),['ACER','ACE']);
   await search.fill('');
   await order.getByText('By setup',{exact:true}).click();
   await page.locator('.rb-sec').first().waitFor();
   assert.deepEqual(await tickers(),['MENONBE']);
   assert.ok(await ema.isChecked());
   await checkWidth();
   assert.deepEqual(errors,[]);
  }catch(e){console.error((await page.locator('body').innerText()).slice(0,2000));throw e}
  finally{await page.close()}
 }
 }finally{await browser.close()}
 console.log('Conviction decisions · 2 viewports, call evidence, retries, source versions, EMA, dates, size and company links passed');
}
run().catch(e=>{console.error(e);process.exitCode=1});
