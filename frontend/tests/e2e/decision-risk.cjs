// Isolated UI exercise: no application session, writes or real accounts.
const { chromium }=require('playwright-core');
const esbuild=require('esbuild');
const assert=require('node:assert/strict');

(async()=>{
 const result=esbuild.buildSync({bundle:true,jsx:'automatic',write:false,outdir:'out',platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client';
import Book from './src/components/decision-risk/BookRisk';
import Capital from './src/components/decision-risk/CapitalTrial';
import Alerts from './src/components/decision-risk/AlertReview';
import {lastCompletedSession,prevTradingDay} from './src/lib/exchange-calendar';
const days=[lastCompletedSession('IN', new Date())];while(days.length<75)days.unshift(prevTradingDay('IN',days[0]));
window.fetch=async (url,opts)=>{
 if(opts?.method && opts.method!=='GET') throw Error('write attempted');
 const ticker=url.includes('AAA')?'AAA':'BBB';
 return Response.json(url.startsWith('/api/portfolio?')?{exists:true,holdings:[{symbol:'AAA',quantity:1}]}:
 {ok:true,ticker,exchange:'NSE',currency:'INR',market:'IN',basis:'price',bars:{t:days.map(Date.parse),c:days.map((d,i)=>100+i%7)}});
};
const rows=['AAA','BBB'].map((t,i)=>({symbol:t,quantity:1,cmp:100,sector:i?'Tech':'Banks',currentValue:i?400:600,dayPnl:i?-25:60,dayKnown:true}));
const actions=rows.map(({symbol:t},i)=>({id:t,t,m:'IN',act:'BUY',amount:150,eur:0,why:[],but:[],missing:[],todo:'Review',href:'/'}));
const events=[1,2].map(id=>({id,alertId:String(id),mid:'IN:AAA',ticker:'AAA',market:'IN',alertName:'Price '+id,condition:'cross',firedAt:new Date().toISOString(),read:false}));
createRoot(document.getElementById('root')).render(<><Book rows={rows}/><Capital rows={actions} at={new Date().toISOString()}/>
<Alerts alerts={[]} events={events} create={m=>document.title=m} showLog={e=>document.title=e.ticker}/></>);
`}});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox']});
 try{
 for(const width of [390,1366]){
  const page=await browser.newPage({viewport:{width,height:880}});page.setDefaultTimeout(18000);
  const errors=[];page.on('pageerror',e=>{errors.push(String(e));console.error(e.message)});
  await page.setContent('<script>window.process={env:{}}</script><style>*{box-sizing:border-box}</style><main id="root"></main>');
  for(const file of result.outputFiles)await (file.path.endsWith('.css')?page.addStyleTag({content:file.text}):page.addScriptTag({content:file.text}));
  const click=async text=>page.getByText(text,{exact:false}).first().click();
  await click('Portfolio stress test');
  await page.getByLabel('Name cap %').fill('40');
  assert.match(await page.locator('[data-risk="portfolio"]').innerText(),/₹80/);
  await page.getByLabel('Market fall %').fill('99');await page.getByRole('alert').waitFor();
  await page.getByLabel('Market fall %').fill('5');await click('Loss drivers');await click('Worst day impact');
  await click('Do the largest');await click('Compare daily returns');await page.getByText('1.00 correlation').waitFor();
  await click('Capital trade-offs');await page.getByLabel('New cash').fill('180');
  await page.getByLabel('Allocate first').selectOption('BBB');await page.getByLabel('Include IN BBB').uncheck();
  assert.match(await page.locator('[data-risk="cockpit"]').innerText(),/Excluded/);
  await click('Alert review');await click('Multiple rules');await click('2 rules');await click('Inspect log');
  assert.equal(await page.title(),'AAA');await click('India downside coverage');await click('Draft 50 EMA alert');
  assert.equal(await page.title(),'IN:AAA');assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log(width,'passed');await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
