// From frontend with playwright-core and esbuild. Synthetic trades, no live writes.
const {chromium}=require('playwright-core'),esbuild=require('esbuild'),assert=require('node:assert/strict');
(async()=>{
const code=`import {createRoot} from 'react-dom/client';
import Tab from './src/components/tradebook/TradebookTab';
window.mutations=0;window.req=[];window.files=[];
const row=(from,to)=>({from,to,startValue:80,invested:20,withdrawn:10,endValue:109,dividends:1,gain:20,simple:.23,xirr:.24,indexPrices:{from:'2025-03-31',to:'2026-03-31',opening:20000,closing:17500},bench:{gain:12,borrowed:from==='2025-04-01'},annualised:true});
window.fetch=async(url,o)=>{
 window.req.push(url);
 const json=x=>Response.json({ok:true,...x});
 if(url==='/api/v1/tradebook')return json({files:window.remoteFiles||[]});
 if(url.endsWith('/upload')){
 const b=JSON.parse(o.body),duplicateFile=window.files.includes(b.file.hash);
 if(!b.last||b.trades.length!==1||b.offset!==0||!b.uploadId)throw Error('wrong upload');
 window.files.push(b.file.hash);
 return json({added:duplicateFile?0:1,duplicateFile,received:1});
 }
 if(url.includes('analytics=1')){
 if(window.failRead)return Response.json({ok:false,error:'Metadata changed, analytics offline'},{status:503});
 const stale=!url.includes('force=1');
 if(window.rejectRefresh&&!stale)return Response.json({ok:false,error:'Synthetic failure'},{status:503});
 return json({stale,summary:{},files:window.remoteFiles||[],holdings:[],tradedSymbols:[{symbol:'TEST',isin:'SYM:TEST'}],unmatchedIsins:[],ledgerPositions:[],tradeCount:1,priceDate:stale?'2024-01-01':'2026-07-01',growth:[],trailing:[],builtAt:Date.now(),byFy:[row('2025-04-01','2026-03-31'),row('2026-04-01','2026-07-01')],byYear:[row('2025-01-01','2025-12-31'),row('2026-01-01','2026-07-01')]});
 }
 throw Error('unexpected URL')
};
createRoot(document.querySelector('main')).render(<Tab holdings={[{symbol:'TEST',quantity:1,entryPrice:20}]} portfolioVersion={1} onApply={async()=>++window.mutations}/>);`;
const js=await esbuild.build({stdin:{contents:code,resolveDir:process.cwd(),loader:'tsx'},jsx:'automatic',bundle:true,write:false});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
for(const width of [390,1366]){
 const p=await browser.newPage({viewport:{width,height:900}});
 p.setDefaultTimeout(2800);const errors=[];p.on('pageerror',e=>{errors.push(String(e));console.log(e.message)});
 await p.route('**/*',r=>r.request().url()==='https://synthetic.test/'?r.fulfill({contentType:'text/html',body:'<style>body{font:14px Arial}</style><main></main>'}):r.abort());
 await p.clock.install();
 await p.goto('https://synthetic.test/');
 await p.addScriptTag({content:js.outputFiles[0].text});
 const upload=()=>p.locator('input[type=file]').first().setInputFiles({name:'controlled.csv',mimeType:'text/csv',buffer:Buffer.from('Symbol,ISIN,Trade Date,Exchange,Segment,Trade Type,Quantity,Price,Trade ID,Order ID\nTEST,,2025-01-01,NSE,EQ,buy,1,100,11,101')});
 await upload();
 const section=p.getByTestId('annual-returns');
 try{await section.waitFor()}catch(e){console.log(await p.locator('body').innerText());throw e}
 assert.equal(await section.locator('summary').count(),4);
 await p.getByLabel('Full years only').check();
 assert.equal(await section.locator('summary').count(),2);
 for(const label of ['FY26','2025']){
 const d=section.locator('details').filter({hasText:label}).filter({has:p.locator('summary').filter({hasText:label})});
 const row=d.locator('summary');
 assert.equal((await row.innerText()).includes('borrowing required'),label==='FY26');
 assert.equal(await row.getByTestId('index-price-return').innerText(),'-12.5%');
 assert.equal(await row.getByTestId('index-matched-return').innerText(),'+12.0%');
 assert.equal(await row.getByTestId('index-gap').innerText(),'+8.0 pp');
 await row.click();
 const txt=await d.innerText();
 for(const x of ['+20.0%','+23.0%','+24.0%','₹20 ÷ ₹100 = +20.00%','+8.0 pp'])assert(txt.includes(x),x+txt);
 }
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.tb-year-row')].every(e=>e.scrollWidth<=e.clientWidth+1)));
 await upload();await p.getByText(/Already uploaded/).waitFor();
 await p.waitForFunction(()=>window.req.length===6);
 await p.getByText(/Valuation through 2026-07-01/).waitFor();
 const state=await p.evaluate(()=>[window.mutations,window.req.map(x=>x.split('tradebook')[1]),new Set(window.files).size]);
 assert.deepEqual(state,[0,['','/upload','?analytics=1&force=1','/upload','?analytics=1','?analytics=1&force=1'],1]);
 // The server explicitly invalidates the displayed snapshot before a forced read fails.
 await p.evaluate(()=>{window.rejectRefresh=true});
 await upload();
 await p.getByText(/Synthetic failure/).waitFor();
 assert.equal(await section.count(),0,'a known stale valuation remained visible after refresh failed');
 assert.equal(await p.getByRole('button',{name:'Update portfolio from tradebook'}).count(),0);
 await p.evaluate(()=>{window.rejectRefresh=false});
 await p.getByRole('button',{name:'Retry valuation'}).click();
 await section.waitFor();
 assert.equal(await p.evaluate(()=>window.mutations),0);
 // A different tab uploads a file. The next poll discovers the new ledger,
 // but its first analytics request fails before it can return a stale flag.
 const apply=p.locator('button').filter({hasText:'Update portfolio from tradebook'});
 assert.equal(await apply.count(),1);
 await p.evaluate(()=>{
   window.remoteFiles=[{hash:'another-upload',at:Date.now()}];
   window.failRead=true;
 });
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await p.clock.fastForward(11*60000);
 await p.getByText(/Metadata changed, analytics offline/).waitFor();
 assert.equal(await section.count(),0,'old ledger still displayed after cross-tab upload');
 assert.equal(await apply.count(),0,'old ledger could still change holdings');
 await p.evaluate(()=>{window.failRead=false});
 await p.getByRole('button',{name:'Retry valuation'}).click();
 await section.waitFor();
 assert.equal(await apply.count(),1);
 assert.equal(await p.evaluate(()=>window.mutations),0);
 assert.deepEqual(errors,[]);console.log(width,'passed');await p.close();
}
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
