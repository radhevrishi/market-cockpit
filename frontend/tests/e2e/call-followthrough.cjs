// Run from frontend with esbuild and playwright-core on NODE_PATH. Controlled data only.
const {chromium}=require('playwright-core'),esbuild=require('esbuild'),assert=require('node:assert/strict');
(async()=>{
const code=`import {createRoot} from 'react-dom/client';
import {reviewCall} from './src/lib/call-review';
import {scanCall} from './src/lib/call-brief';
import CallReview from './src/components/results/CallReview';
import CallLink from './src/components/results/CallLink';
const row={t:'TEST',c:'Controlled issuer',fd:'2026-10-29',q:'Q2 FY27',pts:74,tier:'BLOCKBUSTER',sq:[100,100,100,120,137.3,155.6],sg:55.6,ph:'READY'};
const url='https://example.org/call.pdf';
const text='EBITDA has increased by 103.8% then PBT by 123%, PAT by 117%, and similarly EPS also has -- there is a growth of 117% over last year with cash and bank balance including mutual funds is INR 25.69 crores- plus.';
const docs=[{day:'2026-11-03',kind:'TRANSCRIPT',rows:[],url,voice:{analysts:{praise:2,concern:0,quote:'Congratulations'},management:{facts:10,confidence:1,risks:0,quote:text}}}];
const records=[1,2,3,4].map(i=>({day:'2026-08-0'+i,url,text:'Annual plan '+i+' · 20% growth'}));
window.companyRecords=[{date:'2026-08',status:'NOT_COMPARABLE',line:'A 50 crore capital project is planned.',url,
 outcome:'Q1 target 50 crore → Q2 actual 2.89 crore'}];
window.payload={market:'IN',version:'a',at:'2026-11-11',warnings:[],rows:[reviewCall(row,'IN',docs,[],records)]};
window.brief={market:'IN',ticker:'TEST',result:row,warnings:[],documents:[{day:'2026-11-03',url,kind:'TRANSCRIPT',scan:scanCall(text+' We commissioned a new plant. We will invest 15 crore in capacity. The contract was cancelled.')},{day:'2026-07-12',url:'https://example.org/prior',kind:'TRANSCRIPT',scan:scanCall('Our sales grew by 32% last quarter.')} ]};
const root=createRoot(document.querySelector('main'));
window.mount=(command)=>root.render(command?<CallLink key="cc" market="IN" ticker="TEST" defaultOpen/>:<CallReview market="IN" rows={[row]} version="a" isNew={()=>false}/>);
window.mount(false);`;
const js=await esbuild.build({stdin:{contents:code,resolveDir:process.cwd(),loader:'tsx'},jsx:'automatic',bundle:true,write:false,plugins:[{name:'mocks',setup(b){
 b.onResolve({filter:/useBookWatchlistSync|review-fetch/},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const reviewGet=async url=>({ok:true,json:async()=>url.includes("history")?{history:window.companyRecords}:url.includes("brief=1")?window.brief:window.payload}),readBook=async()=>({ok:true,items:[]})'}))
}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
 const p=await browser.newPage({offline:true});
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(15000);
 await p.setContent('<style>body{font:14px Arial;--mc-bg-0:white;--mc-bg-1:#eff4fa;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77} summary{padding:5px}a{color:#075b9e}button{padding:5px;font:inherit}</style><b>Controlled example · synthetic records and operating events</b><main></main>');
 await p.addScriptTag({content:js.outputFiles[0].text});
 await p.locator('.cv-ticker').waitFor();
 const check=async name=>{
   for(const width of [390,768,1366,1920]){
     await p.setViewportSize({width,height:900});
     assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow '+width);
     if(process.env.MC_SCREENSHOTS)await p.screenshot({path:process.env.MC_SCREENSHOTS+'/'+name+'-'+width+'.png',fullPage:true});
   }
 };
 const body=await p.locator('tbody').innerText();
 for(const x of ['20 / 20','18.3 pp','4 prior records','Unscored','20% growth'])assert(body.includes(x),x);
 await check('ranking');
 await p.locator('[aria-label="Call views"]').getByText('Promises').click();
 await p.getByText(/0 scored · 1 for follow-up/).waitFor();
 await p.locator('.cv-ticker').click();
 await p.getByText(/Target timeline · unscored/).waitFor();
 const more=p.locator('.cv-reader').getByText(/Additional company records · 1 unscored/);
 await more.waitFor();
 const project=p.getByText('A 50 crore capital project is planned.');
 assert.equal(await project.isVisible(),false);
 await more.click();
 await project.waitFor();
 const reader=await p.locator('.cv-reader').innerText();
 assert.match(reader,/No comparable outcome/);
 assert.doesNotMatch(reader,/Q2 actual 2.89 crore/);
 await check('promises');
 await p.evaluate(()=>window.mount(true));
 const panel=p.locator('section[aria-label="TEST call and transformations"]');
 await panel.getByText(/1 of 15 transformation patterns/).waitFor();
 const summary=await panel.innerText();
 for(const x of ['103.8%','123%','117%','25.69','Capacity inflection','cancelled','15 crore'])assert(summary.includes(x),x);
 await check('call');
 await panel.getByText('Call · 2026-07-12').click();
 assert.match(await panel.innerText(),/32%/);
 assert.doesNotMatch(await panel.innerText(),/103.8%/);
 assert.deepEqual(errors,[]);
 console.log('Factor scores, 4 pending records, unmatched outcome suppressed, 5 financial figures, separate risk and plan, pattern, previous call, four widths passed');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
