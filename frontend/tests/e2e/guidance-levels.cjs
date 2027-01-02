const assert=require('node:assert/strict'),{chromium}=require('playwright-core'),{build}=require('esbuild');
(async()=>{
const source=`import {PRINT_CSS} from './src/components/guidance-upgrades/gu-tokens';import {createRoot} from 'react-dom/client';
import { GuidanceLevels } from './src/components/guidance-upgrades/GuidanceLevels';
import { GuUniverseSummary } from './src/components/guidance-upgrades/GuUniverseSummary';
import { GuFocusList } from './src/components/guidance-upgrades/GuFocusList';
import { GuUniverseBrowser } from './src/components/guidance-upgrades/GuUniverseBrowser';
createRoot(document.querySelector('main')).render(<GuidanceLevels><style>{PRINT_CSS}</style><GuFocusList events={[]} onOpen={()=>{}}/><GuUniverseSummary/><GuUniverseBrowser held={["IN:ONE"]}/></GuidanceLevels>);`;
const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:source}, bundle:true,jsx:'automatic',write:false,outdir:'out',platform:'browser',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
try{for(const width of [390,1366]){
const p=await browser.newPage({viewport:{width,height:960}});p.setDefaultTimeout(7500);
await p.clock.setFixedTime(new Date('2027-01-02T03:00:00Z'));
const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(String(e.stack).slice(0,320))});
const html='<meta charset=utf-8><style>body{margin:0;padding:12px;font:14px Arial;--mc-bg-1:#fff;--mc-bg-2:#f6f7fa;--mc-bg-4:#ddd;--mc-text-1:#132537;--mc-text-2:#556778;--mc-text-3:#708090;--mc-cyan:#065db4;--mc-bullish:#086849;}*{box-sizing:border-box}</style><main class=gu-page></main>';
const stamp='2027-01-01T12:00:00Z',priceCalls=[],weeklyCalls=[],adrCalls=[];
const metric={ metric:'REVENUE',metricFamily:'REVENUE',sourceMetricLabel:null,display:'+60%',short:'+60%',compareValue:60,period:'FY27',periodNormalized:'FY27',verificationState:'VERIFIED',growthType:'EXPLICIT',guidanceType:'GROWTH_RATE',basisLabel:'stated by company',headlineBasis:'GROWTH_VS_PRIOR_YEAR',revisionVsPriorGuidance:null,sourceConflict:false};
const companies=[['ONE','IN','First'],['TWO','IN','Second'],['ONE','US','Third'],['IPO','US','Fourth'],['NEW','IN','Fifth']];
const annual=companies.map(([ticker,market,company])=>({id:company+'|a',rank:1,entityKey:company,company,ticker,market,cohort:'ANNUAL',trust:'verified',metrics:[metric],text:'Revenue +60%',headline:metric,sourceName:'NSE filings',sourceDate:'2026-12-25',sourceUrl:'https://example.test/filing/'+ticker}));
const records=annual.map(h=>({...h,metric:'REVENUE',display:'+60%',record:{...h,primary:metric,sources:[],others:[],verification:'VERIFIED'}}));
const highGrowthGroups={threshold:30,cohorts:{ANNUAL:annual,MULTI_YEAR_CAGR:[],QUARTERLY:[]},trust:{},counts:{rows:5}};
await p.route('**/*',async r=>{
const u=new URL(r.request().url()),market=u.searchParams.get('market')?.toUpperCase();
if(!u.pathname.includes('/api/'))return r.fulfill({contentType:'text/html',body:html});
if(u.pathname.endsWith('/results-trend')){
if(u.searchParams.get('adr')==='1'){
 adrCalls.push(market);
 return r.fulfill({json:{market,at:stamp,session:market==='IN'?'2027-01-01':'2026-12-31',rows:market==='IN'?[['ONE',4.22],['TWO',5.33],['NEW',null,'2026-12-29']]:[['ONE',2.11],['IPO',3.44]]}});
}
if(u.searchParams.get('stage')==='2'){
 weeklyCalls.push(market);
 return r.fulfill({json:{market,at:stamp,week:market==='IN'?'2027-01-01':'2026-12-31',rows:market==='IN'?[['ONE',2],['TWO',2],['NEW',3]]:[['ONE',4],['IPO',2]],unknown:0}});
}
priceCalls.push(market);await new Promise(r=>setTimeout(r,150));
return r.fulfill({json:{market,at:stamp,session:market==='IN'?'2027-01-01':'2026-12-31',levels:market==='IN'?[['ONE',101,100,null,109],['TWO',100,100,null,null],['NEW',100,null,99,null]]:[['ONE',10,20,null,null],['IPO',30,50,null,25]]}});
}
if(u.pathname.endsWith('/guidance-ai-check'))return r.fulfill({json:{ok:true,report:{results:[]},job:{state:'idle'}}});
if(u.pathname.endsWith('/guidance-universe'))return r.fulfill({json:{ok:true,builtAt:stamp,records,summary:{india:{},usa:{},all:{},highGrowthGroups},inactive:annual,excluded:annual}});
if(u.pathname.endsWith('/guidance-board'))return r.fulfill({json:{ok:true,market,builtAt:stamp,sourceAt:stamp,from:'2026-10-01',rows:[],study:[],parts:[],all:{up:0,down:0},tide:[],notes:[],checks:{rejected:[],repeats:0}}});
return r.fulfill({json:{ok:true,rows:[],items:[],data:[]}});
});
await p.goto('https://fixture.test/guidance-upgrades?ws=all');await p.addScriptTag({content:bundle.outputFiles.find(x=>x.path.endsWith('.js')).text});
const browserPanel=p.locator('#gu-universe'),summary=p.locator('#gu-high-growth'),focus=p.locator('section[data-gu-focus]');
await p.waitForTimeout(650);

await browserPanel.locator('button').first().click();
for(const x of [browserPanel,summary,focus]){const txt=await x.innerText();assert.match(txt,/First/);assert.match(txt,/Fourth/);assert.match(txt,/Fifth/);assert.doesNotMatch(txt,/Second|Third/);}
assert.deepEqual(priceCalls.sort(),['IN','US']);
const stage=p.getByRole('checkbox',{name:'Stage 2 only'}),ema=p.getByRole('checkbox',{name:/Above 200 EMA/});
await focus.locator('tr[data-focus-symbol="ONE"]').getByText(/4\.22%/).first().waitFor();
assert.deepEqual(adrCalls.sort(),['IN','US']);
assert(!await stage.isChecked());assert.deepEqual(weeklyCalls,[]);
await stage.check();
await p.getByText(/Week ending IN/).waitFor();
assert.deepEqual(weeklyCalls.sort(),['IN','US']);assert(await ema.isChecked());
assert.equal(new URL(p.url()).searchParams.get('stage2'),'true');
for(const x of [browserPanel,summary,focus]){
 const t=await x.innerText();assert.match(t,/First/);assert.match(t,/Fourth/);assert.doesNotMatch(t,/Second|Third|Fifth/);
}
await ema.uncheck();assert(await stage.isChecked());
for(const x of [browserPanel,summary,focus]){
 const t=await x.innerText();assert.match(t,/Second/);assert.doesNotMatch(t,/Third|Fifth/);
}
await stage.uncheck();assert(!await ema.isChecked());
assert.equal(new URL(p.url()).searchParams.get('stage2'),'false');
await ema.check();await p.waitForTimeout(340);
await focus.getByText(/Why these companies/).click();
await focus.getByRole('button',{name:/^India /}).click();
const summaryCounts=focus.locator('[data-focus-counts] summary');
assert.match(await summaryCounts.innerText(),/3 before filters · 2 after price · 2 after size · 2 shown/);
await focus.getByRole('searchbox',{name:'Search Focus'}).fill('TWO');
assert.match(await focus.locator('[data-focus-counts]').innerText(),/TWO · Price filter.*Close 100 · 200 EMA 100/);
await focus.getByRole('searchbox',{name:'Search Focus'}).fill('NEW');
assert.equal(await focus.locator('tr[data-focus-symbol]').count(),1);
assert.match(await focus.locator('[data-focus-coverage]').innerText(),/Score coverage · 1 compan/);
assert.equal(await focus.locator('tr[data-focus-symbol="NEW"] a[href="https://example.test/filing/NEW"]').count(),1);
const searchFocus=focus.getByRole('searchbox',{name:'Search Focus'});
await searchFocus.fill('SKYGOLD');
assert.equal(await focus.locator('[data-disclosure]').count(),0,'Respect the price filter even for historical notes');
await searchFocus.clear();
await focus.getByRole('button',{name:/^All \(/}).click();
await focus.getByText(/Why these companies/).click();
for(const name of ['History','Needs review','Claims awaiting verification','Active']){
  await browserPanel.getByRole('button',{name,exact:true}).click();
  await p.waitForTimeout(170);
  const x=await browserPanel.innerText();assert.match(x,/Fourth/);assert.doesNotMatch(x,/Second|Third/);
  if(name==='History'){assert.match(x,/NO LONGER ACTIVE .3./);assert.match(x,/LEFT OUT ON PURPOSE .3./);}
}
await browserPanel.getByRole('searchbox').fill('second');
assert.match(await browserPanel.innerText(),/No matching companies/);
await p.getByRole('checkbox',{name:/Above 200 EMA/}).uncheck();
await p.waitForTimeout(150);
assert.match(await browserPanel.innerText(),/Second/);
await searchFocus.fill('SKYGOLD');
const history=focus.locator('[data-disclosure="SKYGOLD"]');
assert.match(await history.innerText(),/FY30 ambition.*33,300/);
assert.equal(await history.locator('a').count(),2);
assert.equal(await focus.locator('tr[data-focus-symbol]').count(),0);
assert.ok(await history.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
await searchFocus.fill('MACPOWER');
assert.match(await focus.locator('[data-disclosure="MACPOWER"]').innerText(),/35%/);
assert.equal(await focus.locator('tr[data-focus-symbol]').count(),0);
await searchFocus.clear();
for(const x of [summary,focus])assert.match(await x.innerText(),/Third/);
await p.route('**/results-trend?**',r=>r.fulfill({status:503,body:'unavailable'}));
await p.getByRole('checkbox',{name:/Above 200 EMA/}).check();
await p.waitForTimeout(270);
for(const x of [browserPanel,summary,focus])assert.match(await x.innerText(),/closing prices unavailable/);
assert.deepEqual(errors,[]);console.log('passed',width,await p.evaluate(()=>document.documentElement.scrollWidth));
assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.close();
}}finally{await browser.close();}
})().catch(e=>{console.error(String(e.stack).slice(0,700));process.exitCode=1;});
