// Production Command Center with local, synthetic responses. Run from frontend.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {build}=require('esbuild');

async function run(){
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client';
   import CommandCenter from './src/components/command-center/CommandCenter';
   createRoot(document.querySelector('main')).render(<CommandCenter/>);`},
   bundle:true,jsx:'automatic',outfile:'command.js',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},
   plugins:[{name:'navigation',setup(b){
    b.onResolve({filter:/^next\/navigation$/},()=>({path:'nav',namespace:'mock'}));
    b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const useSearchParams=()=>new URLSearchParams(location.search),usePathname=()=>location.pathname,useRouter=()=>({});'}));
   }}]
 });
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [market,width] of [['IN',390],['US',1366]]){
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(8000);
   const errors=[],calls=[],chartRequests=[];
   page.on('pageerror',e=>errors.push(String(e)));
   const rows=['ACE','XYZ'].map(t=>({t,n:t+' Steel',sec:'Steel',ind:'Steel',px:50,chg:2,ema200:55,ema50:54,rsR:65,twSt:2,revQYoY:7}));
   const list={market,selected:'ACE',symbols:['ACE','XYZ'],from:'/portfolio',label:'Fixture',scroll:0,at:Date.now()};
   await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>*{box-sizing:border-box}body{--mc-bg-0:white;font:14px Arial;--mc-bg-1:#eff4fa;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77}</style><small>Controlled example · synthetic data</small><main></main>'});
    if(u.pathname.endsWith('/results-trend')&&u.searchParams.get('levels')==='1')return route.fulfill({json:{market,session:'2026-11-02',levels:[['ACE',50,55,null,40],['XYZ',50,55,null,50]]}});
    if(u.pathname.endsWith('/results-trend'))return route.fulfill({json:{market,at:'2026-11-02T00:00:00Z',rows:[['ACE',50,40],['XYZ',50,40]]}});
    if(u.pathname.endsWith('/selection'))return route.fulfill({json:list});
    if(u.pathname.endsWith('/stock-screener'))return route.fulfill({json:{ok:true,market,rows,builtAt:'2026-11-02T00:00:00Z'}});
    if(u.pathname.startsWith('/api/v1/chart/')){
      const ticker=u.pathname.split('/').pop();
      chartRequests.push(ticker);
      const points=Array.from({length:260},(_,i)=>50+Math.sin(i/5)+i/15);
      const bars={t:points.map((_,i)=>Date.UTC(2026,1,i+1)),o:points,h:points.map(x=>x+1),
        l:points.map(x=>x-1),c:points.map(x=>x+0.25),v:points.map(x=>Math.round(x*100))};
      return route.fulfill({json:{ok:true,ticker,market:u.searchParams.get('market'),requestedExchange:u.searchParams.get('exchange'),bars}});
    }
    if(u.pathname.endsWith('/results-calls')){
     const ticker=u.searchParams.get('ticker');
     calls.push([req.method(),u.searchParams.get('brief'),u.searchParams.get('market'),ticker]);
     return route.fulfill({json:{market,ticker,warnings:[],documents:[{day:'2026-10-15',kind:'TRANSCRIPT',url:'https://example.test/ace',
      scan:{entries:[{kind:'Reported',speaker:'CEO',topic:'Growth',text:'Sales grew 22% over last year.',ids:[],stages:[]}],lines:4,limited:false},excerptOnly:true}]}});
    }
    return route.fulfill({status:404,json:{ok:false}});
   });
   await page.goto('http://localhost/command-center?chartList=00000000-0000-0000-0000-000000000001');
   await page.addStyleTag({content:bundle.outputFiles.find(x=>x.path.endsWith('.css')).text});
   await page.addScriptTag({content:bundle.outputFiles.find(x=>x.path.endsWith('.js')).text});
   const panel=page.locator('.mc-cc-charts'),open=panel.getByRole('button',{name:'Full screen company'});
   const close=panel.getByRole('button',{name:'Exit full screen'});
   await open.waitFor();
   await panel.locator('[aria-controls="mc-cc-calls"]').click();
   const review=panel.getByRole('region',{name:'ACE call and transformations'});
   const tab=review.getByRole('navigation',{name:'Call review sections'}).getByRole('button',{name:'Transformations',exact:true});
   await tab.click();
   const chart=panel.locator('.mc-mgrid').first();
   await chart.locator('.mc-mcell-chart canvas').first().waitFor({state:'attached'});
   await chart.evaluate(el=>window.originalChart=el);
   const resized=()=>page.waitForFunction(()=>Array.from(window.originalChart.querySelectorAll('.mc-mcell-chart canvas'))
     .some(canvas=>canvas.clientWidth>innerWidth*.65 && canvas.clientHeight>120));
   const pageBefore=await page.evaluate(()=>window.scrollY);
   const chartCalls=chartRequests.filter(t=>t==='ACE').length;
   assert.ok(chartCalls>0,'ACE should have chart data');
   await open.click();
   await close.waitFor();
   const layout=async()=>{
    const [x,y,w,h,overflow]=await panel.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return [r.left,r.top,innerWidth-r.width,innerHeight-r.height,el.scrollWidth-el.clientWidth];
    });
    assert.deepEqual([x,y,w,h],[0,0,0,0]);
    assert.ok(overflow<=1,'horizontal overflow '+overflow);
   };
   await layout();await resized();
   assert.equal(await tab.getAttribute('aria-pressed'),'true');
   for(const selector of ['.mc-cc-nav','[data-testid="cc-forensic"]','.mc-cc-chart-fund','.mc-cc-brief','.mc-rt','.mc-mcell-chart']){
     await panel.locator(selector).first().waitFor({state:'attached'});
   }
   await panel.locator('.mc-cc-company-head').getByText('Chart',{exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('.mc-cc-charts').scrollTop>0);
   assert.ok(await chart.evaluate(el=>el===window.originalChart&&el.getBoundingClientRect().width>innerWidth*.85&&el.clientHeight>300));
   assert.ok(await close.evaluate(el=>el.getBoundingClientRect().top>=0&&el.getBoundingClientRect().bottom<95));
   await page.setViewportSize({width:width===390?1366:390,height:720});
   await layout();await resized();
   await page.setViewportSize({width,height:900});
   await panel.locator('.mc-cc-company-head').getByText('Overview').click();
   if(process.env.MC_SCREENSHOTS)await page.screenshot({path:process.env.MC_SCREENSHOTS+'/company-full-'+width+'.png'});
   await page.keyboard.press('Escape');
   await open.waitFor();
   assert.equal(await tab.getAttribute('aria-pressed'),'true');
   assert.ok(await open.evaluate(el=>el===document.activeElement&&document.body.style.overflow!=='hidden'));
   assert.ok(await chart.evaluate(el=>el===window.originalChart));
   assert.equal(calls.length,1);
   assert.equal(chartRequests.filter(t=>t==='ACE').length,chartCalls,'Entering full screen must reuse the chart');
   assert.ok(Math.abs((await page.evaluate(()=>window.scrollY))-pageBefore)<5,'return to the previous scroll position');
   await open.click();
   await panel.locator('.mc-cc-detail-toggle').click();
   await panel.locator('[aria-label="Research tools"] button').first().click();
   const child=page.getByRole('dialog',{name:'ACE seasonality'});
   await child.waitFor();
   assert.ok(await child.evaluate(el=>el.contains(document.elementFromPoint(innerWidth/2,innerHeight/2))));
   await page.keyboard.press('Escape');
   await child.waitFor({state:'detached'});
   await close.waitFor();
   await panel.getByText('Next ›',{exact:true}).click();
   await panel.locator('.mc-cc-company-head b').getByText('XYZ',{exact:true}).waitFor();
   await panel.getByText('‹ Prev',{exact:true}).click();
   await panel.locator('.mc-cc-company-head b').getByText('ACE',{exact:true}).waitFor();
   await close.click();
   await open.waitFor();
   assert.equal(await panel.locator('.mc-cc-detail-toggle').getAttribute('aria-expanded'),'true');
   if(width>1100){
    const option=page.getByRole('checkbox',{name:'Above 200 EMA or IPO VWAP'});
    const items=page.locator('.mc-cc-list tr[role=option]');
    await option.check();
    await items.getByText('IPO VWAP',{exact:true}).waitFor();
    assert.equal(await items.count(),1);
    assert.match(await items.innerText(),/ACE/);
    await option.uncheck();
    await items.nth(1).waitFor();
    assert.equal(await items.count(),2);
   }
   assert.deepEqual(errors,[]);
   console.log(width,'passed');
   await page.close();
  }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
