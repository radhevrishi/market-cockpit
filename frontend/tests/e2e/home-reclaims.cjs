// Home alert state transitions against a controlled, synthetic market feed.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
async function run(){
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client';
 import Alerts from './src/app/(dashboard)/_home/EmaReclaims';
 const root=createRoot(document.querySelector('main'));
 const row={t:'M&M',n:'Demo',stage:'2A',px:105,chg:5,dcr:96,low:96,high:106,ema50:101,ema200:99,prior50:100,prior200:98,lines:[50,200],asOf:'2027-01-01T04:30:00Z'};
 const side={market:'IN',session:'2027-01-01',mode:'live',status:'ready',eligible:6,checked:6,rows:[row],checkedAt:'2027-01-01T04:31:00Z'};
 window.mode='live';
 window.fetch=async (url,opts)=>{
  if(window.mode==='failure'||!url.endsWith('market='+window.scope)||opts.cache!=='no-store')throw Error('offline');
  const mode=window.mode;
  const rows=mode==='fade'?[]:mode==='many'?[row,...['DEMO','TEST','D'].map(t=>({...row,t,lines:[50]}))]:[row];
  return Response.json({ok:true,markets:{IN:{...side,mode:mode==='confirmed'?'confirmed':'live',rows,status:['waiting','partial'].includes(mode)?mode:'ready'},US:{...side,market:'US',session:'2026-12-31',mode:'confirmed',rows:[]}}});
 };
 window.render=scope=>{window.scope=scope;root.render(<Alerts scope={scope} owned={(m,t)=>t==='M&M'}/>);};
 window.render('BOTH');`},write:false,bundle:true,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'links',setup(b){
 b.onResolve({filter:/^@\/components\/NavLink$/},()=>({path:'link',namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export default "a"'}));
 }}]});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 try{
  for(const width of [390,1366]){
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(4000);
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.setContent('<style>body{font:14px Arial;--mc-bullish:#007144;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-cyan:#1367c4;--mc-warn:#8a4100}</style><main></main>');
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   const box=page.locator('#home-ema-reclaims');
   const expect=async s=>box.getByText(s,{exact:false}).first().waitFor();
   const change=async s=>page.evaluate(m=>{window.mode=m;window.dispatchEvent(new Event('focus'))},s);
   await expect('Provisional · 1');
   assert.equal(await box.locator('li').count(),1);
   await expect('Reclaimed 50 EMA + 200 EMA');
   await expect('Held');
   assert.equal(await box.locator('a').getAttribute('href'),'/command-center?symbol=M%26M&market=IN');
   await box.getByText('Check levels').click();
   await expect('previous ₹100.00');
   await expect('previous ₹98.00');
   assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth));
   if(process.env.MC_SCREENSHOTS)await box.screenshot({path:process.env.MC_SCREENSHOTS+'/alerts-'+width+'.png'});
   await change('fade');await expect('No qualifying reclaim so far');
   assert.equal(await box.locator('li').count(),0);
   await change('partial');await expect('Partial coverage');
   await change('waiting');await expect('Waiting for current quotes');
   assert.equal(await box.locator('li').count(),0);
   await change('many');await box.getByRole('button',{name:'Show all 4'}).click();
   assert.equal(await box.locator('li').count(),4);
   await change('confirmed');await expect('Confirmed · 1');
   assert.equal(await box.locator('li').count(),1);
   await change('failure');await expect('Market data unavailable');
   assert.equal(await box.locator('li').count(),0);
   await page.evaluate(()=>{window.mode='live';window.render('US')});
   await expect('No qualifying reclaim at the close');
   assert.equal(await box.locator('[data-market=IN]').count(),0);
   assert.deepEqual(errors,[]);
   console.log(width,'passed · both lines, focus refresh, fade, partial, waiting, expand, confirmation, failure and US switch');
   await page.close();
  }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
