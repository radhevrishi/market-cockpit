// Production Command Center with local, synthetic responses. Run from frontend.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {build}=require('esbuild');

const ask = require('../../src/lib/india-call-index.json').sources.find(d=>d.ticker==='ASKAUTOLTD'&&d.day==='2026-11-09');
const review = require('../../src/lib/reviewed-call-notes.json').find(d=>d.pdfSha256===ask.pdfSha256);
const signals = require('../../src/lib/reviewed-call-signals.json').find(d=>d.pdfSha256===ask.pdfSha256).signals;
const generated = require('../../src/lib/archived-call-briefs.json');
const scan = require('../../src/lib/india-call-evidence.json')[ask.pdfSha256].scan;
async function run(){
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client';
   import CommandCenter from './src/components/command-center/CommandCenter';
   import {patterns} from './src/lib/patterns';
   window.names=patterns;
   createRoot(document.querySelector('main')).render(<CommandCenter/>);`},
   bundle:true,jsx:'automatic',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},
   plugins:[{name:'navigation',setup(b){
    b.onResolve({filter:/^next\/navigation$/},()=>({path:'nav',namespace:'mock'}));
    b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const useSearchParams=()=>new URLSearchParams(location.search),usePathname=()=>location.pathname,useRouter=()=>({});'}));
   }}]
 });
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 try{
  for(const [market,width] of [['IN',390],['US',1366]]){
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(15000);
   const errors=[],calls=[];
   page.on('pageerror',e=>errors.push(String(e)));
   const rows=['ABC','XYZ'].map(t=>({t,n:t+' Steel',sec:'Steel',ind:'Steel',px:50,chg:2,ema200:55,ema50:54,rsR:65,twSt:2,revQYoY:7}));
   const list={market,selected:'ABC',symbols:['ABC','XYZ'],from:'/portfolio',label:'Fixture',scroll:0,at:Date.now()};
   await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>body{font:14px Arial;--mc-bg-1:#eff4fa;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77}</style><small>Controlled example · synthetic data</small><main></main>'});
    if(u.pathname.endsWith('/results-trend'))return route.fulfill({json:{market,at:'2026-11-02T00:00:00Z',rows:[['ABC',50,55],['XYZ',50,40]]}});
    if(u.pathname.endsWith('/selection'))return route.fulfill({json:list});
    if(u.pathname.endsWith('/stock-screener'))return route.fulfill({json:{ok:true,market,rows,builtAt:'2026-11-02T00:00:00Z'}});
    if(u.pathname.endsWith('/results-calls')){
     const ticker=u.searchParams.get('ticker');
     calls.push([req.method(),u.searchParams.get('brief'),u.searchParams.get('market'),ticker]);
     if(ticker==='KNSA'||ticker==='KNSAB')return route.fulfill({json:{market:'US',ticker,warnings:[],
      result:{t:ticker,c:'Kiniksa Pharmaceuticals',tier:'STRONG',pts:78,q:'Q3 FY26',fd:'2026-10-27',sg:58.1},
      resultReview:{earned:13,assessed:20,risks:[],factors:[{name:'Acceleration',points:13,available:20,notes:['Sales YoY 55.4% → 58.1%']}]},
      documents:[{day:'2026-10-27',kind:'RESULTS_RELEASE',issuerTicker:'KNSA',url:'https://example.test/filing',scan:{entries:[],lines:0,limited:true},excerptOnly:true,
        release:{lead:['Revenue rose to $286.0 million.'],points:[{title:'Profitability',body:'Net income was $47.3 million.',kind:'Reported'}]}}]}});
     if(ticker==='HARSHA'){
      const documents=require('../../src/lib/india-call-index.json').sources.filter(x=>x.ticker===ticker).map(x=>{
       const notes=require('../../src/lib/reviewed-call-notes.json').find(y=>x.pdfSha256===y.pdfSha256);
       const score=x.day==='2026-11-06'?{earned:18,assessed:41,risks:['Sales slowing'],
         factors:['Acceleration','Beat & guide','Analysts','Management','Delivery'].map((name,i)=>({name,points:[1,0,3,14,0][i],available:[20,0,6,15,0][i],max:[30,25,20,15,10][i],notes:[]}))}:undefined;
       return {day:x.day,url:x.url,kind:'TRANSCRIPT',score,notes,automated:generated[x.pdfSha256],scan:require('../../src/lib/india-call-evidence.json')[x.pdfSha256].scan,excerptOnly:false};
      }).sort((a,b)=>b.day.localeCompare(a.day));
      return route.fulfill({json:{market:'IN',ticker,warnings:[],documents,result:{t:ticker,c:'Harsha Engineers International Ltd',q:'Q2 FY27',fd:'2026-11-03'}}});
     }
     if(ticker==='MACPOWER'){
      const d=require('../../src/lib/india-call-index.json').sources.find(s=>s.ticker===ticker&&s.day==='2026-10-30');
      const notes=require('../../src/lib/reviewed-call-notes.json').find(s=>s.pdfSha256===d.pdfSha256);
      const original=require('../../src/lib/india-call-evidence.json')[d.pdfSha256].scan;
      return route.fulfill({json:{market:"IN",ticker,warnings:[],documents:[{day:d.day,url:d.url,kind:'TRANSCRIPT',
       notes,automated:generated[d.pdfSha256],scan:original,excerptOnly:false}]}});
     }
     if(ticker==='NEWCO')return route.fulfill({json:{market,ticker,warnings:[],documents:[
      {day:ask.day,url:'https://example.test/first',kind:'TRANSCRIPT',automated:generated[ask.pdfSha256],scan,excerptOnly:false},
      {day:'2025-01-20',url:'https://example.test/early',kind:'TRANSCRIPT',scan:{entries:[],lines:0,limited:true},excerptOnly:true}
     ]}});
     if(ticker==='ASKAUTOLTD')return route.fulfill({json:{
      market:'IN',ticker,warnings:[],
      result:{t:ticker,c:'ASK Automotive Ltd',sec:'Auto Ancillary',q:'Q2 FY27',fd:'2026-11-03'},
      documents:[{day:ask.day,url:ask.url,kind:'TRANSCRIPT',notes:review,scan,signals,excerptOnly:false}]
     }});
     const entries=[
       {kind:'Reported',speaker:'CFO',topic:'Profitability',text:'EBITDA grew by 29% in the September quarter.',ids:[],stages:[]},
       {kind:'Reported',speaker:'CEO',topic:'Execution',text:'We commissioned the East plant.',ids:[4],stages:[3]},
       {kind:'Risk',speaker:'CEO',topic:'Execution',text:'A contract worth USD 5 million was cancelled.',ids:[],stages:[]},
       {kind:'Outlook',speaker:'CFO',topic:'Execution',text:'We expect 12% sales growth.',ids:[],stages:[]}
     ];
     if(ticker==='TEST'){
      const claims=[
       {kind:'Reported',speaker:'CFO',topic:'Profitability',text:'PAT increased by 117% YoY.',ids:[],stages:[]},
       {kind:'Outlook',speaker:'CEO',topic:'Sales',text:'We expect FY27 growth above 30%, and US exports are growing rapidly.',ids:[10],stages:[]},
       {kind:'Outlook',speaker:'CEO',topic:'Sales',text:'If orders continue, FY28 could grow above 30%.',ids:[],stages:[]}
      ];
      return route.fulfill({json:{market,ticker,warnings:[],result:{t:ticker,tier:'STRONG',q:'Q2 FY27',fd:'2026-10-28',pts:78,pg:114.3},documents:[
       {day:'2026-10',kind:'TRANSCRIPT',url:'https://example.test/oct',scan:{entries:claims,lines:3,limited:false},excerptOnly:true},
       {day:'2026-10-29',kind:'TRANSCRIPT',url:'https://example.test/other',periodMismatch:true,scan:{entries:[],lines:5,limited:false},excerptOnly:true}
      ]}});
     }
     const documents=ticker==='ABC'?[{day:'2026-10-15',kind:'TRANSCRIPT',url:'https://example.test/abc',scan:{entries,lines:4,limited:false},excerptOnly:true,canRead:false}]:[];
     return route.fulfill({json:{market,ticker,warnings:[],documents}});
    }
    return route.fulfill({status:404,json:{ok:false}});
   });
   await page.goto('http://localhost/command-center?chartList=00000000-0000-0000-0000-000000000001');
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   const toggle=page.locator('.mc-cc-nav button[aria-controls="mc-cc-calls"]');
   await page.locator('.mc-cc-detail-toggle').waitFor();
   assert.equal(await toggle.count(),1,'Call review must be available in stock navigation');
   assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   assert.deepEqual(calls,[]);
   const gate=page.getByRole('checkbox',{name:/Above 200 EMA/i});
   const listRows=page.locator('.mc-cc-list [data-i]');
   await listRows.first().waitFor();
   assert(await gate.isChecked());
   assert.equal(await listRows.count(),1);
   assert.match(await listRows.first().innerText(),/XYZ/);
   await gate.uncheck();
   await listRows.nth(1).waitFor();
   assert.equal(await listRows.count(),2);
   await gate.check();
   await toggle.focus();await page.keyboard.press('Enter');
   const panel=page.getByRole('region',{name:'ABC call and transformations'});
   const tab=(area,name)=>area.getByRole('navigation',{name:'Call review sections'}).getByRole('button',{name,exact:true});
   await panel.getByText('Key takeaways',{exact:true}).waitFor();
   await tab(panel,'Transformations').click();
   await panel.getByText(/1 of 15 transformation patterns/).waitFor();
   assert.equal(await toggle.getAttribute('aria-expanded'),'true');
   assert.equal(await page.locator('.mc-cc-detail-toggle').getAttribute('aria-expanded'),'false');
   await tab(panel,'All').click();
   const copy=await panel.innerText();
   for(const expected of ['No current graded result','EBITDA grew by 29%','CFO','September quarter','cancelled','12%','Retained excerpts only'])assert(copy.includes(expected),expected);
   const checks=panel.getByRole('list',{name:'Transformation patterns'});
   const names=await page.evaluate(()=>window.names);
   assert.equal(await checks.getByRole('listitem').count(),15);
   const labels=await checks.innerText();
   for(const name of names)assert(labels.includes(name),name);
   assert.equal(await checks.getByText('No match in excerpts',{exact:true}).count(),14);
   const match=checks.locator('summary').filter({hasText:'Capacity inflection'});
   await match.focus();await page.keyboard.press('Enter');
   assert.match(await checks.innerText(),/commissioned the East plant/);
   assert.match(await checks.innerText(),/Facility ready/);
   assert.match(await checks.innerText(),/Verify next/);
   assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth),'panel must fit');
   if(process.env.MC_SCREENSHOTS)await panel.screenshot({path:process.env.MC_SCREENSHOTS+'/command-call-'+width+'.png'});
   await page.getByText('Next ›',{exact:true}).click();
   const other=page.getByRole('region',{name:'XYZ call and transformations'});
   await other.getByText(/No indexed call/).waitFor();
   assert.doesNotMatch(await other.innerText(),/East plant|29%|0 of 15/);
   assert.equal(await other.getByText('Unavailable',{exact:true}).count(),15);
   assert.deepEqual(calls,[['GET','1',market,'ABC'],['GET','1',market,'XYZ']]);
   await toggle.click();
   assert.equal(await other.count(),0);
   const launch=async params=>{
    await page.goto('http://localhost/command-center?view=calls&'+params);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
   };
   const saved=await page.evaluate(()=>localStorage.getItem('mc:command-center:v1'));
   assert(saved);
   await launch('market='+market+'&ticker=TEST');
   const direct=page.getByRole('region',{name:'TEST call and transformations'});
   await tab(direct,'All').click();
   await direct.getByText('Lead · verify',{exact:true}).waitFor();
   const text=await direct.innerText();
   for(const expected of ['month only, no exact filing date','comparison unverified','114.3%','117%','FY27 growth above 30%','If orders continue, FY28','Export inflection','no delivery points','Incomplete scan'])assert(text.includes(expected),expected);
   assert.doesNotMatch(text,/Predates latest result/);
   assert.equal(await page.evaluate(()=>localStorage.getItem('mc:command-center:v1')),saved);
   if(process.env.MC_SCREENSHOTS)await direct.screenshot({path:process.env.MC_SCREENSHOTS+'/command-growth-'+width+'.png'});
   await direct.getByLabel('Select disclosure').selectOption('https://example.test/other');
   assert.equal(await tab(direct,'Summary').getAttribute('aria-pressed'),'true');
   assert.match(await direct.innerText(),/different reporting period/);
   assert.doesNotMatch(await direct.innerText(),/0 of 15|comparison unverified|117%/);
   await launch('market=IN&ticker=TEST&exchange=BSE');
   await page.getByRole('alert').waitFor();
   assert.equal(calls.length,3,'unsupported venue must not load NSE data');
   await launch('market=IN&ticker=ASKAUTOLTD');
   const askPanel=page.getByRole('region',{name:'ASKAUTOLTD call and transformations'});
   const summary=askPanel.getByRole('region',{name:'Call summary'});
   await summary.waitFor();
   assert.deepEqual(await summary.locator('li > strong').allTextContents(),['Growth','Margins','Growth drivers','Order book','Capacity']);
   assert.equal(await summary.locator('.rd-lead').innerText(),review.lead.join(' '));
   for(const expected of ['4 Nov 2026','29.5%','16.5%','11.8%','13.5%','₹240','₹700','FY28'])assert((await askPanel.innerText()).includes(expected),expected);
   for(const p of review.points)for(const pageNumber of [p.page,...(p.extraPages||[])])assert(await summary.locator('a[href="'+ask.url+'#page='+pageNumber+'"]').count());
   assert(await askPanel.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth),'ASK reader clipped');
   if(process.env.MC_SCREENSHOTS)await askPanel.screenshot({path:process.env.MC_SCREENSHOTS+'/ASK-'+width+'.png'});
   await tab(askPanel,'Q&A').click();
   assert.equal(await askPanel.locator('article').count(),3);
   await tab(askPanel,'Transformations').click();
   assert.equal(await askPanel.getByRole('listitem').count(),15);
   for(const name of ['Capacity inflection','Customer inflection'])assert((await askPanel.innerText()).includes(name));
   assert((await askPanel.innerText()).includes('4 of 15 transformation patterns'));
   await tab(askPanel,'Numbers').click();
   await askPanel.getByText('Read the figures in context').waitFor();
   await tab(askPanel,'Sources').click();
   await askPanel.getByText('Source passages',{exact:true}).waitFor();
   await tab(askPanel,'Summary').click();
   await summary.waitFor();
   assert.equal(calls.filter(r=>r[3]==='ASKAUTOLTD').length,1,'section changes must not refetch the call');
   await launch('market='+market+'&ticker=NEWCO');
   const auto=page.getByRole('region',{name:'NEWCO call and transformations'});
   const autoSummary=auto.getByRole('region',{name:'Call summary'});
   await autoSummary.waitFor();
   assert.deepEqual((await autoSummary.locator('li > strong').allTextContents()).slice(0,5),['Growth','Margins','Growth drivers','Order book','Capacity']);
   await auto.getByRole('button',{name:'Read selected Q&A ›'}).click();
   assert.equal(await auto.locator('article').count(),generated[ask.pdfSha256].questions.length);
   await auto.getByText(/Automatically selected/).waitFor();
   assert.ok(await auto.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   await auto.getByLabel('Select disclosure').selectOption('https://example.test/early');
   assert.equal(await tab(auto,'Q&A').count(),0);
   assert.equal(await auto.locator('article').count(),0);
   assert.equal(calls.filter(r=>r[3]==='NEWCO').length,1);
   await launch('market=IN&ticker=HARSHA');
   const harsha=page.getByRole('region',{name:'HARSHA call and transformations'});
   await harsha.getByRole('button',{name:/Concall score · 18 \/ 41 assessed/}).click();
   const panelScore=harsha.getByLabel('Concall score breakdown');
   assert.match(await panelScore.innerText(),/59 unassessed/);
   assert.match(await panelScore.innerText(),/Next-quarter revenue guidance/);
   assert.match(await panelScore.innerText(),/EPS vs analyst consensus/);
   assert.match(await panelScore.innerText(),/Earlier target matched to this result/);
   assert.match(await panelScore.innerText(),/Sales slowing/);
   assert.match(await panelScore.innerText(),/14 \/ 15/);
   await panelScore.locator('summary').first().click();
   assert.match(await panelScore.innerText(),/10 points lack comparable evidence/);
   assert.ok(await harsha.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth));
   if(process.env.MC_SCREENSHOTS)await harsha.locator('.rd-title').screenshot({path:process.env.MC_SCREENSHOTS+'/harsha-'+width+'.png'});
   await harsha.getByLabel('Select disclosure').selectOption({index:1});
   await harsha.getByRole('button',{name:/Concall score · Unscored/}).waitFor();
   assert.equal(await panelScore.count(),0);
   assert.match(await harsha.innerText(),/Historical call/);
   assert.doesNotMatch(await harsha.innerText(),/18 \/ 41 assessed/);
   await launch('market=IN&ticker=MACPOWER');
   const mac=page.getByRole('region',{name:'MACPOWER call and transformations'});
   const orders=mac.getByRole('region',{name:'Call summary'}).locator('li').filter({hasText:'Order book'});
   await orders.waitFor();
   assert.match(await orders.innerText(),/₹476 crore in orders, another ₹939 crore in bids/);
   await tab(mac,'Q&A').click();
   await mac.getByText(/Rupesh Mehta/).first().waitFor();
   await launch('market=US&ticker=KNSA');
   const knsa=page.getByRole('region',{name:'KNSA call and transformations'});
   await knsa.getByText(/Sales trend · 13 \/ 20/).waitFor();
   assert.match(await knsa.innerText(),/STRONG/);
   assert.match(await knsa.innerText(),/47.3 million/);
   assert.match(await knsa.innerText(),/No indexed call/);
   assert.doesNotMatch(await knsa.innerText(),/Concall score|No separate takeaway|Retained excerpts only|Incomplete scan|Issuer filing under/);
   await knsa.locator('.rd-result summary').click();
   assert.match(await knsa.innerText(),/55.4%/);
   assert.ok(await knsa.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await launch('market=US&ticker=KNSAB');
   const linked=page.getByRole('region',{name:'KNSAB call and transformations'});
   await linked.getByText('Issuer filing under KNSA').waitFor();
   assert.match(await linked.innerText(),/Price and grade stay with KNSAB/);
   assert.match(await linked.innerText(),/No indexed call/);
   assert.doesNotMatch(await linked.innerText(),/Concall score|Retained excerpts only|Incomplete scan/);
   assert.deepEqual(errors,[]);
   console.log(market,width,'navigation, ungraded call, numbers, 15 patterns, keyboard, issuer switch, missing source and request counts passed');
   await page.close();
  }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
