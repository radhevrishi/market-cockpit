// Offline browser verification of the shared result checks and ranking movement filters.
const {build}=require('esbuild'),{chromium}=require('playwright-core'),assert=require('node:assert/strict');
async function run(){
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client';
 import Lens from '@/components/results/EarningsLens';
 import Ranking from './src/app/(dashboard)/intelligence/page';
 import {compareBuilds} from '@/lib/intelligence/movement';
 const one={key:'IN:M&M',ticker:'M&M',company:'Test',market:'IN',score:45,list:'READY',familyCount:2,families:['SETUP','EARNINGS'],vetoes:[],warnings:[],quality:[],hubs:[],evidence:[]};
 const two={...one,ticker:'OLD',key:'IN:OLD',score:25,list:'WATCH',families:['SETUP'],vetoes:['Event']};
 const at='2027-01-01T09:00:00Z',rows=[one,two];
 const changes=compareBuilds(rows,at,{at:'2027-01-01T07:00:00Z',rows:[{...two,key:one.key},{...one,key:two.key}]});
 window.fetch=async()=>Response.json({ok:true,last:{at,rows,changes}});
 const sample=[{t:'M&M',q:'Q2 FY27',sg:20,pg:14,eg:-5,fd:'2026-12-29'},{t:'REC',turn:'profit'},{t:'NULL'},...Array.from({length:7},(_,i)=>({t:'G'+i,q:'Q2 FY27',sg:12,pg:24,cash:1.2}))];
 createRoot(document.querySelector('main')).render(<><Lens rows={sample} market="IN"/><Ranking/></>);
 `},bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'}});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 try{
  for(const width of [375,1366]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.setDefaultTimeout(7500);
   await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<style>body{font:14px Arial;--mc-text-1:#143145;--mc-text-2:#3b4c58;--mc-border-1:#c7cdd7;--mc-border-2:#c7cdd7;--mc-cyan:#007975}</style><main></main>'}));
   await page.goto('http://localhost/ideas');await page.addScriptTag({content:bundle.outputFiles[0].text});
   const lens=page.getByTestId('earnings-lens');
   await lens.locator('summary').click();
   assert.match(await lens.innerText(),/1 conflict in 10/);
   assert.match(await lens.innerText(),/Reconcile the share count/);
   assert.equal(await lens.getByText('Dated result →').getAttribute('href'),'/earnings-opportunities?ticker=M%26M&d=2026-12-29');
   await lens.getByText('Compare with M&M').click();
   await lens.getByText(/Growth with cash/).click();
   await lens.getByText(/Show more/).click();assert.equal(await lens.locator('a').count(),7);
   assert.match(await lens.innerText(),/Sales -8 pp · PAT \+10 pp/);
   await lens.getByText('Clear comparison').click();
   assert.doesNotMatch(await lens.innerText(),/Growth vs/);
   assert(await lens.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   if(process.env.MC_SCREENSHOTS)await lens.screenshot({path:process.env.MC_SCREENSHOTS+'/checks-'+width+'.png'});
   await lens.getByText(/Needs evidence/).click();assert.doesNotMatch(await lens.innerText(),/PAT 0%/);
   await lens.getByText(/Back in profit/).click();assert.match(await lens.innerText(),/one-off gains/);
   const detail=page.getByTestId('idea-changes');
   await detail.locator('summary').click();await detail.getByText(/Newly ready/).click();
   const cards=page.locator('[id^="intel-"]');
   assert.equal(await cards.count(),1);assert.match(await cards.innerText(),/WATCH → READY/);
   await detail.getByText(/Lost support/).click();assert.match(await cards.innerText(),/New block · Event/);
   await page.getByText(/Clear change filter/).click();assert.equal(await cards.count(),2);
   assert.deepEqual(errors,[]);await page.close();console.log(width,'passed');
  }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
