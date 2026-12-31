// Controlled fixture, actual consolidated quarterly data, no network requests.
const {chromium}=require('playwright-core'),esbuild=require('esbuild'),assert=require('node:assert/strict');
(async()=>{
const code=`import {createRoot} from 'react-dom/client';
import {rowFromIndia,listItem} from './src/lib/results-book';
import {scanCall} from './src/lib/call-brief';
import CallLink from './src/components/results/CallLink';
const row=rowFromIndia({ticker:'MENONBE',quarter:'Q2 FY27',filing_date:'2026-10-29',sales_yoy_pct:55.6,net_profit_yoy_pct:114.3},'STRONG','2026-10-29');
const text='EBITDA has increased by 103.8% then PBT by 123%, PAT by 117%, and similarly EPS also has -- there is a growth of 117% over last year with cash and bank balance including mutual funds is INR 25.69 crores- plus.';
window.brief={market:'IN',ticker:row.t,result:listItem({...row,miss:[],pts:74,ph:'READY'}),warnings:[],
 documents:['2026-11-03','2026-07-12'].map(day=>({day,url:day==='2026-11-03'?'https://nsearchives.nseindia.in/corporate/MENONBE_03112026153958_TRANCESCRIPT.pdf':'https://example.org/'+day,kind:'TRANSCRIPT',scan:scanCall(day==='2026-07-12'?'We expect sales growth of 31% for FY27. It will range between 20% to 22%, always there.':text)}))};
createRoot(document.querySelector('main')).render(<CallLink market="IN" ticker={row.t} defaultOpen/>);`;
const js=await esbuild.build({stdin:{contents:code,resolveDir:process.cwd(),loader:'tsx'},jsx:'automatic',bundle:true,write:false,plugins:[{name:'mocks',setup(b){
 b.onResolve({filter:/review-fetch/},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const reviewGet=async()=>({ok:true,json:async()=>window.brief})'}))
}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
 const p=await browser.newPage({offline:true});
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(5000);
 await p.setContent('<style>body{font:14px Arial;--mc-bg-1:#eff4fa;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77}a{color:#075b9e}button{padding:5px;font:inherit}</style><b>Quarterly filing · controlled grade and transcript fixture</b><main></main>');
 await p.addScriptTag({content:js.outputFiles[0].text});
 const panel=p.getByTestId('filing-reconciliation');
 await panel.locator('summary').click();
 const body=await panel.innerText();
 for(const x of ['9,833.06 vs 6,251.36','1,474.12 vs 678.94','₹98 Cr vs ₹63 Cr','₹15 Cr vs ₹7 Cr','+57.3%','+117.1%','+57.2%','+122.7%','+55.6%','+114.3%','Call PAT +117% matches','2026-09-30','2025-09-30'])assert(body.includes(x),x+' missing in '+body);
 assert.match(await panel.getByText('Q1 filing',{exact:false}).getAttribute('href'),/16072026124946_Filing_Outcome\.pdf#page=5$/);
 assert.match(await panel.getByText('NSE filing',{exact:false}).getAttribute('href'),/signed\.pdf#page=7$/);
 assert.equal(await p.getByText(/Growth rates differ/).count(),0);
 for(const width of [390,1366]){
   await p.setViewportSize({width,height:1100});
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
   if(process.env.MC_SCREENSHOTS)await p.screenshot({path:process.env.MC_SCREENSHOTS+'/precision-'+width+'.png',fullPage:true});
 }
 assert.match(body,/Q1 \+36.6% → Q2 \+57.3% · \+20.7 pp/);
 const notes=p.getByRole('region',{name:'Reviewed operating milestones'});
 await notes.locator('summary').click();
 for(const term of ['38 parts','8–10%','₹360 Cr','₹131 Cr','₹157 Cr','₹189.26 Cr','₹190.12 Cr','₹194.93 Cr','₹500 Cr'])assert((await notes.innerText()).includes(term),term);
 assert.equal(await notes.locator('a[href$="#page=18"]').count(),2);
 const history=p.locator('details').filter({hasText:'Earlier guidance to check'});
 await history.locator('summary').click();
 assert.match(await history.innerText(),/2026-07-12[\s\S]*31% for FY27/);
 assert.doesNotMatch(await history.innerText(),/It will range/);
 await p.getByText('Call · 2026-07-12').click();
 await p.getByText(/Predates latest result/).waitFor();
 assert(!(await panel.innerText()).includes('Call PAT'));
 assert.equal(await notes.count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS · exact quarter, whole-crore grade arithmetic, rounded call PAT, NSE page, earlier call isolation · 390/1366');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
