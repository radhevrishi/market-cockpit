// Local, isolated decision summary. No brokerage or external provider calls.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
async function run(){
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client';
 import Reclaims from './src/app/(dashboard)/_home/HomeIpoReclaims';
 import Overview from './src/app/(dashboard)/_home/InvestorOverview';
 const root=createRoot(document.querySelector('main'));
 const book={n:3,priced:3,compared:3,day:100,prevValue:5000};
 const now=Date.now();
 window.view=(scope,complete)=>root.render(<><Reclaims scope={scope}/><Overview scope={scope} book={{IN:book,US:book}} priceAt={{IN:now,US:now}}
 complete={{IN:complete,US:complete}} now={new Date(now)} ready={true} incomplete={false} actions={[{m:'IN',sym:'DEMO',kind:'Trim',head:'Check concentration'}]}
 soon={[{m:'IN',sym:'SECOND',days:6},{m:'IN',sym:'FIRST',days:1}]} ideas={[{m:'IN',sym:'M&M',entry:'Support',entryRisk:4.5,sources:['A','B']}]}
 ideaAt={new Date(now).toISOString()} onActions={()=>document.title='reviewed'}/></>);
 window.view('BOTH',true);
 `},bundle:true,jsx:'automatic',write:false,outdir:'out',platform:'browser',define:{'process.env.NODE_ENV':'"production"'}});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 try{
 for(const width of [390,768,1366]){
  const page=await browser.newPage({viewport:{width,height:950}});
  page.setDefaultTimeout(7500);
  let broken=false; const requests=[];
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<style>*{box-sizing:border-box}body{font-family:Arial;--mc-cyan:#006456;--mc-border-1:#adbac0;--mc-border-2:#b8c5d0;--mc-bg-2:#f8fafc;--mc-text-1:#102438;--mc-text-3:#485f72}</style><main></main>'});
   if(url.searchParams.get('view')==='jobs')return route.fulfill({json:{ok:true,scheduler:true,jobs:[{name:'bets-in',last:'2026-06-15T16:00:00Z',ok:false}]}});
   if(url.searchParams.get('view')!=='pulse')return route.abort();
   if(broken)return route.fulfill({status:503,body:'Unavailable'});
   const market=url.searchParams.get('market');requests.push(market);
   const sessionReclaims=[{t:market==='IN'?'KARAMTARA':'USIPO',day:'2027-01-01',previous:'2026-12-31',anchor:'2026-09-17',
     close:385.9,vwap:369.48157,pct:4.443,previousClose:351.15,previousVwap:369.443,source:market==='IN'?'Yahoo daily + NSE':'Yahoo daily'}];
   return route.fulfill({json:{ok:true,market,session:'2027-01-01',sessionReclaims,observed:250,above:120,checked:200,active:market==='US'?10:20,total:300,latest:{ticker:'DEMO',day:'2026-06-15',pct:2.4},leading:{name:'Industrials',above:18,observed:22}}});
  });
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.css')).text});
  await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
  const summary=page.locator('section[aria-label="Investor overview"]');
  await summary.getByText('10 IPO reclaims',{exact:false}).waitFor();
  const ipo=page.getByTestId('home-ipo-reclaims');
  await ipo.getByRole('link',{name:/KARAMTARA/}).waitFor();
  await ipo.getByRole('link',{name:/USIPO/}).waitFor();
  assert.deepEqual(requests.sort(),['IN','US'],'Only one pulse request per market');
  assert.equal(await ipo.getByRole('link',{name:/KARAMTARA/}).getAttribute('href'),'/command-center?market=IN&screen=ipo-vwap-cross&symbol=KARAMTARA');
  assert.equal(await ipo.getByRole('link',{name:/30 days/}).first().getAttribute('href'),'/command-center?market=IN&screen=ipo-vwap-cross');
  await ipo.locator('summary').first().click();
  for(const s of ['₹385.90','₹369.48','₹351.15','₹369.44','+4.44%'])assert.ok((await ipo.innerText()).includes(s),s);
  if(process.env.MC_SCREENSHOTS)await ipo.screenshot({path:process.env.MC_SCREENSHOTS+'/ipo-'+width+'.png'});
  const text=await summary.innerText();
  for(const s of ['20 IPO reclaims','48% above EMA 200','+2.00% vs prior close','FIRST · tomorrow','stop 4.5% below'])assert.ok(text.includes(s),s);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.ok((await summary.getByRole('link',{name:/M&M/}).getAttribute('href')).includes('symbol=M%26M'));
  await summary.getByRole('button').click();assert.equal(await page.title(),'reviewed');
  if(process.env.MC_SCREENSHOTS)await summary.screenshot({path:process.env.MC_SCREENSHOTS+'/home-'+width+'.png'});
  await page.evaluate(()=>window.view('IN',false));
  await summary.getByText('3/3 priced',{exact:false}).waitFor();
  assert.ok(!(await summary.innerText()).includes('10 IPO reclaims'));
  assert.ok(!(await ipo.innerText()).includes('USIPO'));
  broken=true;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await summary.getByText('Retrying',{exact:false}).waitFor();
  assert.ok((await summary.innerText()).includes('20 IPO reclaims'));
  assert.ok(!(await ipo.innerText()).includes('KARAMTARA'));
  broken=false;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await summary.getByText('Retrying',{exact:false}).waitFor({state:'hidden'});
  await summary.locator('summary').click();
  await summary.getByText('Scheduler online',{exact:false}).waitFor();
  assert.ok((await summary.innerText()).includes('Last run failed'));
  await page.close();
  console.log('Passed',width,'scope, price coverage, actions, event, evidence, retained data and recovery');
 }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
