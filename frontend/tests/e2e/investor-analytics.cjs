// Local production components and synthetic in-memory sources.
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
const assert=require('node:assert/strict');

async function run(){
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import India from './src/app/(dashboard)/portfolio/page';
 import {HoldingsTab} from './src/app/(dashboard)/us-portfolio-book/tabs';
 import {Transformations} from './src/components/conviction/Transformations';
 const rows=['ABC','XYZ'].map((t,i)=>({t,c:t+' Steel',tier:'STRONG',fd:'2026-10-10',sg:20,pg:30,pts:77,om:15,omp:10,pe:26,ph:'READY'}));
 const health={state:'ok',builtAt:'2026-10-12T10:12:00Z',reads:new Map(rows.map(({t})=>[t,{stage:2,exit:{status:t==='ABC'?'EXIT':'HOLD',line:48,at:'2026-10-12',exitDate:'2026-10-12'}}]))};
 const view={rows:rows.map(({t})=>({key:t,listing:'US',ticker:t,rawTicker:t,name:t+' Steel',sector:'Steel',quantity:10,price:50,avgPrice:42,weightPct:50,mvUsd:500,costUsd:420,pnlUsd:80,dayChangePct:1,dayChangeUsd:5,currency:'USD'})),cash:[],totals:{totalUsd:1000,weightsHoldingsPct:100,weightsCashPct:0}};
 localStorage.setItem('mc_portfolio_holdings',JSON.stringify(rows.map(({t})=>({symbol:t,quantity:10,entryPrice:42,weight:50,addedAt:'2026-07-01'}))));
 const mode=location.pathname.slice(1);
 createRoot(document.querySelector('main')).render(<QueryClientProvider client={new QueryClient()}>
  {mode==='IN'?<India/>:mode==='US'?<HoldingsTab view={view} health={health} onEdit={()=>{}} onRemove={()=>{}}/>:
  <Transformations market="IN" rows={rows} gate={{enabled:false}} isNew={()=>false} version="fixture" full={()=>null}/>}
 </QueryClientProvider>);`},outfile:'analytics.js',bundle:true,jsx:'automatic',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},
 plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/^next\/(navigation|dynamic)$/},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export default ()=>()=>null; export const useSearchParams=()=>new URLSearchParams(location.search),usePathname=()=>location.pathname,useRouter=()=>({});'}));
 }}]});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 try{
  for(const mode of ['analytics','US','IN']){
   const p=await browser.newPage({viewport:{width:1366,height:900}});
   p.setDefaultTimeout(18000);
   const errors=[];
   p.on('pageerror',e=>{errors.push(String(e));console.log(e.stack)});
   await p.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url());
    if(req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>*{box-sizing:border-box}body{font:14px Arial;--mc-bg-0:white;--mc-bg-1:#eff4fa;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77;--mc-info:#006e7e}</style><small>Illustrative company data · local fixture</small><main></main>'});
    const reply=json=>route.fulfill({json});
    if(u.pathname.endsWith('/results-transformations'))return reply({v:'fixture',warnings:[],at:'2026-11-12',eligible:0,waiting:0,reviewed:0,rows:['ABC','XYZ'].map((t,i)=>({
     t,cash:i?.42:1.04,roce:18,accel:5,url:null,dated:1,notices:[{id:5,date:'2026-11-10',source:'Filing',text:'Receipt of order',url:'https://example.test/notice'}],
     facts:i?[]:[{patterns:[2],date:'2026-10-08',text:'Net debt fell.',checks:[],stage:null,source:'Disclosure'}]
    }))});
    if(u.pathname.endsWith('/results-trend'))return reply({market:mode,at:'2026-11-02T00:00:00Z',rows:[['ABC',50,55],['XYZ',50,40]]});
    if(u.pathname.endsWith('/stock-screener'))return reply({rows:[{t:'ABC',twSt:2},{t:'XYZ',twSt:2}]});
    if(u.pathname.endsWith('/exit-rule'))return reply({results:{ABC:{status:'EXIT',refValue:48},XYZ:{status:'HOLD',refValue:48}}});
    if(u.pathname.endsWith('/quotes'))return reply({stocks:['ABC','XYZ'].map(ticker=>({ticker,price:50,change:1,sector:'Steel',indexGroup:'Mid'}))});
    if(u.pathname.endsWith('/company-library'))return reply({ok:true,market:mode,rows:[],missing:[],builtAt:'2026-11-01'});
    return route.fulfill({status:404,json:{ok:false}});
   });
   await p.goto('http://localhost/'+mode);
   for(const f of bundle.outputFiles)await (f.path.endsWith('.css')?p.addStyleTag({content:f.text}):p.addScriptTag({content:f.text}));
   if(mode==='analytics'){
    const story=p.locator('#thesis-ABC');
    await story.waitFor();
    assert.match(await story.innerText(),/Unconfirmed notice/);
    assert.match(await story.innerText(),/By filing · Debt → growth/);
    assert.match(await story.innerText(),/order value/);
    await story.locator('summary').first().click();
    assert.match(await story.innerText(),/Net debt fell/);
    await p.getByRole('button',{name:/Notice only/}).click();
    assert.equal(await story.count(),0);
    assert.match(await p.locator('#thesis-XYZ').innerText(),/CFO\/PAT 0\.42× needs \+0\.38× to reach 0\.8×/);
    await p.getByRole('button',{name:/Economics pass/}).click();
    await story.waitFor();
    assert.equal(await p.locator('#thesis-XYZ').count(),0);
   }else{
    const gate=p.getByRole('checkbox',{name:/Above 200 EMA/i});
    const table=mode==='US'?p.getByTestId('us-holdings'):p.locator('table').filter({has:p.locator('tr[data-ticker]')}).last();
    await gate.waitFor();
    await table.getByText('XYZ',{exact:true}).first().waitFor();
    assert(await gate.isChecked());
    assert.doesNotMatch(await table.innerText(),/ABC/);
    const risk=p.getByTestId('needs-a-look');
    await risk.getByText(/ABC · Sell signal/).first().waitFor();
    const before=await risk.innerText();
    await gate.uncheck();
    await table.getByText('ABC',{exact:true}).first().waitFor();
    assert.equal(await risk.innerText(),before);
    await gate.check();
    if(mode==='US')assert.match(await p.getByTestId('us-total-book').innerText(),/1,000/);
   }
   for(const width of [1366,390]){
    await p.setViewportSize({width,height:900});await p.waitForTimeout(100);
    if(process.env.MC_SCREENSHOTS)await p.screenshot({path:process.env.MC_SCREENSHOTS+'/analytics-'+mode+'-'+width+'.png',fullPage:true});
    if(mode==='analytics')assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');
   }
   assert.deepEqual(errors,[]);
   console.log(mode,'passed');
   await p.close();
  }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
