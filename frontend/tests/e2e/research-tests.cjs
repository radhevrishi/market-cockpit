// Isolated DOM controls and joins. No requests reach the production app.
const {chromium}=require('playwright-core'),es=require('esbuild'),assert=require('node:assert/strict');
(async()=>{
 const fixture=`
 import {createRoot} from 'react-dom/client'
 import ChangeProof from './src/components/transformational/ChangeProof'
 import {BridgeDesk} from './src/components/research/TestDesk'
 import CompoundingDesk from './src/components/bets/CompoundingDesk'
 const rows=['M&M','COST','BANK'].map((t,i)=>({t,c:t,q:'Q2 FY27',fd:'2026-10-20',sg:i===0?20:-10,om:i===0?11:10,omp:10,fin:i===2,pg:10,cash:.9,gd:'raised'}))
 const bets=rows.map(({t},i)=>({t,px:110,quality:{roe:i===0?35:10},fig:{pe:i===2?null:30,g5:25,cash:i===0?.75:null}}))
 const items=rows.map(({t},i)=>({id:t,ticker:t,company:t,market:'IN',eventDate:i===0?'2026-06-30':'2026-10-02',sessionDate:'2026-10-12',kind:'ORDERS',theme:'Orders',evidence:'official',sourceUrl:'https://example.test/x',headline:t+' order',quote:'We won an order of INR 80 crore.'}))
 window.reads=0
 window.fetch=async url=>{
   if(url.includes('results-trend?')){
    const market=url.includes('market=US')?'US':'IN',week=market==='IN'?'2027-01-01':'2026-12-31',at='2027-01-02T03:00:00Z';
    return Response.json(url.includes('stage=2')?{market,week,at,rows:[['M&M',2],['COST',3]],unknown:1}:{market,at,session:week,rows:[['M&M',4.22],['COST',null,'2026-12-29']]});
   }
   window.reads++;
   if(window.fail)return Response.json({}, {status:403})
   await new Promise(resolve=>setTimeout(resolve,200));
   return Response.json(url.includes('results-book')?{market:url.includes('US')?'US':'IN',rows,builtAt:'2026-10-30'}:{items,ok:true,from:'2026-10-01',to:'2026-10-30'})
 }
 createRoot(document.querySelector('main')).render(<><BridgeDesk rows={rows} at="2026-10-30" show={t=>window.shown=t}/><CompoundingDesk rows={bets} market="IN" at="2026-10-30"/><ChangeProof/></>)`;
 const js=await es.build({stdin:{contents:fixture,loader:'tsx',resolveDir:process.cwd()},bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'mock',setup(b){
 b.onResolve({filter:/next\/navigation|\/BusinessSelection$/},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const useSearchParams=()=>new URLSearchParams(location.search),useBusinessSelection=()=>null;'}))
 }}]});
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
 try{
 for(const width of [390,1366]){
  const p=await browser.newPage({offline:true,viewport:{width,height:880}});
  p.setDefaultTimeout(7500);
  const errors=[];p.on('pageerror',e=>errors.push(String(e)));
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<meta charset=utf-8><style>*{box-sizing:border-box}body{font:14px Arial;--mc-bg-1:#f6fafc;--mc-text-1:#142332;--mc-text-2:#243652}</style><main></main>'}));
  await p.clock.setFixedTime(new Date('2027-01-02T03:00:00Z'));
  await p.goto('https://fixture.test/');
  await p.addScriptTag({content:js.outputFiles[0].text});
  const [results,bets,changes]=[0,1,2].map(n=>p.locator('.test-desk').nth(n));
  const open=async box=>box.locator('summary').click();
  const button=(box,name)=>box.getByRole('button',{name}).first().click();
  const shot=async(box,label)=>{assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+label);if(process.env.RESEARCH_SHOTS)await box.screenshot({path:process.env.RESEARCH_SHOTS+'/'+label+width+'.png'})};
  await open(results);
  assert.equal(await p.evaluate(()=>window.reads),0);
  await results.getByLabel('Margin stress').selectOption('3');
  await button(results,/Growth at risk/);
  assert.match(await results.innerText(),/M&M/);
  await button(results,/Review M&M/);assert.equal(await p.evaluate(()=>window.shown),'M&M');
  await shot(results,'earnings');
  await button(results,/Profit divergence/);assert.match(await results.innerText(),/Reconcile other income/);
  await button(results,/Repeat growth/);assert.match(await results.innerText(),/No comparable/);
  await open(bets);
  for(const [label,v] of [['Years to exit',7],['Exit P\/E cap',20],['Target multiple',2],['Flat earnings years',1],['Extra shares per year',3]])await bets.getByLabel(label).selectOption(String(v));
  await button(bets,/10× needs/);await button(bets,/5× needs/);await button(bets,/2× needs/);
  await button(bets,/Beyond retained/);await button(bets,/Missing inputs/);assert.match(await bets.innerText(),/positive current/);
  await button(bets,/Clears target/);await button(bets,/Reset scenario/);
  await button(bets,'M&M');assert.match(await bets.innerText(),/cash conversion/);
  assert.match(await bets.innerText(),/Entry ceiling for 5×/);
  await shot(bets,'bets-model');
  await open(changes);
  await changes.getByText(/Matching announcements/).waitFor();
  await changes.getByText(/4\.22%/).first().waitFor();
  const stage=changes.getByRole('checkbox',{name:'Stage 2 only'});
  assert(!await stage.isChecked());await stage.check();
  await changes.getByText(/Week ending IN/).first().waitFor();
  assert.equal(await changes.locator('tbody tr').count(),1);
  assert.match(await changes.locator('tbody').innerText(),/M&M/);
  await stage.uncheck();assert.equal(await changes.locator('tbody tr').count(),3);
  await button(changes,/Full quarter after/);assert.match(await changes.innerText(),/M&M/);
  await button(changes,/Results predate/);await button(changes,/Fragile economics/);
  await changes.getByLabel('Find a catalyst').fill('NOPE');
  assert.match(await changes.innerText(),/No events/);
  await button(changes,/Clear tests/);
  await changes.getByLabel('Event window').selectOption('30');
  await button(changes,/Full quarter after/);
  await shot(changes,'event-proof');
  if(width===390)for(const box of [changes,bets]){
   const pinned=await box.locator('.td-scroll').evaluate(scroller=>{
    const ticker=scroller.querySelector('td'),x=ticker.getBoundingClientRect().left;
    scroller.scrollLeft=100;
    return scroller.scrollLeft>0&&Math.abs(ticker.getBoundingClientRect().left-x)<2;
   });
   assert.ok(pinned,'issuer stays in view on horizontal scroll');
  }
  await changes.getByLabel('Evidence market').selectOption('US');
  await changes.getByText(/No events/).waitFor();
  await p.evaluate(()=>window.fail=true);await button(changes,/Refresh evidence/);await changes.getByRole('alert').waitFor();
  await p.evaluate(()=>window.fail=false);await button(changes,/Retry evidence/);await changes.getByText(/No events/).waitFor();
  await changes.getByLabel('Evidence market').selectOption('IN');
  await button(changes,/Verify terms/);assert.match(await changes.innerText(),/No events/);
  await p.goto('https://fixture.test/?check=COS');
  await p.addScriptTag({content:js.outputFiles[0].text});
  await changes.getByText(/No events/).waitFor();
  await button(changes,/Clear tests/);
  await changes.getByLabel('Find a catalyst').fill('COS');
  assert.match(await changes.innerText(),/COST/);
  assert.deepEqual(errors,[]);console.log('PASS',width);await p.close();
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
