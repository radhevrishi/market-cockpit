// Offline browser regression. From frontend run node tests/e2e/watchlist-scans.cjs.
// Use esbuild, playwright-core and CHROMIUM. Every network request is intercepted.
const {strict:assert}=require('node:assert');
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
const {stageWeek}=require('tsx/cjs/api').require('../../src/lib/screener/stage-two.ts',__filename);

const {lastCompletedSession}=require('tsx/cjs/api').require('../../src/lib/exchange-calendar.ts',__filename);
const key='mc:chart-watchlists:v1';
const stars=m=>'mc:screen-finder:v1:'+m+'-stars';
const manual={activeId:'own',bookAuto:['IN','US'],lists:[
  {id:'own',name:'Own ideas',sections:[{id:'one',name:'Research',collapsed:false,
    items:[{m:'IN',t:'KEEP',note:'Check cash flow',flag:'orange'},{m:'IN',x:'BSE',t:'HAL'}]}]},
  {id:'second',name:'Saved',sections:[{id:'two',name:'Later',collapsed:true,items:[{m:'US',t:'HAL',flag:'blue'}]}]}
]};
const favourites=['rs-stage2','daily-gainers'];
const origin='https://watchlists.test';
const stock=(market,t,chg,stage)=>({
  t,n:market+' '+t+' Industries',mc:1500,px:105,chg,sma50:100,sma200:94,ema50:101,ema200:96,
  perf6M:stage?55:15,twSt:stage?2:1,rsR:stage?88:40,hi52:109,avgVol10:2000000,'adv$':25,
  sec:'Industrials',ind:'Machinery',adrP:market==='IN'?4.12:3.26,scanAt:lastCompletedSession(market,new Date()),
});
const stocks=m=>[
  stock(m,'HAL',m==='IN'?6:0,true),stock(m,m==='IN'?'RISE':'ROSE',8,false),
  stock(m,m==='IN'?'FLAT':'SLOW',-1,true),stock(m,'OUT',-7,false),
];
const html=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>*{box-sizing:border-box}body{margin:0;font:14px Arial;--mc-bg-0:white;--mc-bg-1:#f6f7fa;--mc-bg-2:white;--mc-text-0:#141728;--mc-text-1:#171b28;--mc-text-2:#303850;--mc-text-3:#56607b;--mc-border-1:#bec2cc;--mc-border-2:#c3cade;--mc-accent:#007e77}</style><main></main>`;
async function bundle(){
  const compiled=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import ChartWorkspace from './src/components/charts/ChartWorkspace';
    import CommandCenter from './src/components/command-center/CommandCenter';
    import Watchlists from './src/app/(dashboard)/watchlists/page';
    const View=location.pathname==='/command-center'?CommandCenter:location.pathname==='/watchlists'?Watchlists:ChartWorkspace;
    createRoot(document.querySelector('main')).render(<View/>);
  `},bundle:true,jsx:'automatic',write:false,platform:'browser',minify:true,outfile:'fixture.js',
  define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},
  plugins:[{name:'navigation',setup(b){
    b.onResolve({filter:/^node:/},({path})=>({path,namespace:'builtin'}));
    b.onLoad({filter:/.*/,namespace:'builtin'},()=>({contents:'module.exports={}'}));
    b.onResolve({filter:/^next\/navigation$/},()=>({path:'nav',namespace:'mock'}));
    b.onLoad({filter:/.*/,namespace:'mock'},()=>({resolveDir:process.cwd(),contents:`
      import {useMemo,useSyncExternalStore} from 'react';
      const nav=(method,url)=>{history[method](null,'',url);window.dispatchEvent(new Event('popstate'))};
      const subscribe=fn=>{window.addEventListener('popstate',fn);return ()=>window.removeEventListener('popstate',fn)};
      const router={push:u=>nav('pushState',u),replace:u=>nav('replaceState',u),prefetch:()=>{}};
      export const useSearchParams=()=>{
        const q=useSyncExternalStore(subscribe,()=>location.search);
        return useMemo(()=>new URLSearchParams(q),[q]);
      },usePathname=()=>location.pathname,useRouter=()=>router;
    `}));
  }}]});
  return {script:compiled.outputFiles.find(f=>f.path.endsWith('.js')).text,style:compiled.outputFiles.find(f=>f.path.endsWith('.css'))?.text};
}

async function fixture(browser,js,route,width=1440){
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
  page.setDefaultTimeout(7500);
  const errors=[],requests=[],failures=new Set(),extra=[],writes=[];
  page.on('pageerror',err=>errors.push(err.stack.slice(0,400)));
  await page.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url()),q=url.pathname;
    if(url.origin!==origin)return r.abort();
    if(q==='/fixture.js')return r.fulfill({contentType:'application/javascript',body:js.script});
    if(req.isNavigationRequest())return r.fulfill({contentType:'text/html',body:html});
    const market=url.searchParams.get('market')||'IN',rows=stocks(market).concat(extra.filter(r=>r.market===market)),builtAt=new Date().toISOString();
    requests.push({path:q,market,method:req.method(),params:url.search});
    if(q.endsWith('/command-center/chart-fundamentals')&&market==='IN'){
      const ticker=url.searchParams.get('ticker'),read=url.searchParams.get('cashLine')==='1';
      const fiscal={end:'2026-03-31',label:'Mar 2026'},growth={value:35,end:'2026-09-30',label:'Sep 2026'};
      // Use recent dates so this test continues to exercise the freshness check.
      const year=new Date().getUTCFullYear(),m=new Date().getUTCMonth();
      const last=(month)=>new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
      growth.label=growth.end=last(m);
      fiscal.label=fiscal.end=last(m-3);
      const indiaChart={basis:'consolidated',growth,checkCash:read?null:{end:fiscal.end,sales:500},fcf:read?{...fiscal,cash:50,sales:500}:null,
        balance:{...fiscal,debt:40,equity:200},roce:{...fiscal,value:18}};
      return r.fulfill({json:{ok:true,ticker,market,figures:{rows:[],indiaChart}}});
    }
    if(q==='/api/v1/stock-screener'){
      if(failures.has(market))return r.fulfill({status:503,json:{ok:false,error:'Snapshot unavailable'}});
      return r.fulfill({json:{ok:true,market,rows,builtAt}});
    }
    if(q.endsWith('/results-trend')&&url.searchParams.get('adr')==='1'){
      return r.fulfill({json:{market,session:lastCompletedSession(market,new Date()),at:builtAt,
        rows:[['KEEP',4.22],['HAL',5.31]]}});
    }
    if(q.endsWith('/results-trend')&&url.searchParams.get('stage')==='2'){
      if(failures.has('stage:'+market))return r.fulfill({status:503,json:{ok:false}});
      const {week}=stageWeek(market,Date.now());
      return r.fulfill({json:{market,week,at:builtAt,unknown:1,
        rows:market==='IN'?[['KEEP',2],['HAL',2],['RISE',1],['FLAT',3]]:[['HAL',3],['SLOW',2]]}});
    }
    if(q.endsWith('/results-trend'))return r.fulfill({json:{market,at:builtAt,rows:rows.map(r=>[r.t,r.px,r.ema200])}});
    if(q==='/api/watchlist'&&req.method()==='POST'){
      const list=req.postDataJSON().watchlist;
      writes.push(list);
      if(failures.has('write'))return r.fulfill({status:503,json:{ok:false,error:'Unavailable'}});
      return r.fulfill({json:{ok:true,watchlist:list}});
    }
    if(q==='/api/watchlist')return r.fulfill({json:{watchlist:['KEEP'],flags:{},source:'redis',addedDates:{},addedPrices:{}}});
    if(q.includes('quotes'))return r.fulfill({json:{ok:true,quotes:{}}});
    return r.fulfill({json:{ok:false}});
  });
  await page.goto(origin+route+'?market=IN&ticker=KEEP');
  await page.evaluate(({key,manual,stars,favourites})=>{
    localStorage.setItem(key,JSON.stringify(manual));
    for(const k of stars)localStorage.setItem(k,JSON.stringify(favourites));
    localStorage.setItem('mc:command-center:v1',JSON.stringify({v:3,market:'IN',screen:'rs-stage2',smallMid:true,liquidOnly:true,showList:true}));
    localStorage.setItem('mc_watchlist_tickers','["KEEP"]');
  },{key,manual,stars:['IN','US'].map(stars),favourites});
  if(js.style)await page.addStyleTag({content:js.style});
  await page.addScriptTag({url:origin+'/fixture.js'});
  const read=k=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),k);
  const scans=()=>requests.filter(r=>r.path==='/api/v1/stock-screener'&&!r.params.includes('tickers='));
  return {page,read,requests,errors,failures,extra,scans,route,width,writes};
}

const both=['IN:HAL','US:HAL','IN:RISE','US:ROSE','IN:FLAT','US:SLOW'];
const openKey=(s,k)=>s.locator('[data-open-scan-key="'+k+'"]');
const row=(s,k)=>s.locator('[data-scan-key="'+k+'"]');
const button=(s,name)=>s.getByRole('button',{name,exact:true});
const search=s=>s.getByLabel('Search screened stocks');
const menu=s=>s.locator('select[aria-label="Command Center screen"]');
const sort=s=>s.getByLabel('Sort screened stocks');
async function expectRows(s,keys){
  await s.getByRole('status').getByText(new RegExp('^'+keys.length+' stocks?$')).waitFor();
  const got=await s.locator('[data-scan-key]').evaluateAll(rs=>rs.map(r=>r.dataset.scanKey));
  assert.deepEqual(got.sort(),[...keys].sort());
}
async function checkWidth(s){
  const [w,content,height]=await s.evaluate(el=>[el.clientWidth,el.scrollWidth,el.getBoundingClientRect().height]);
  assert.ok(w>200&&height>240,'Screen list must have usable dimensions: '+[w,content,height]);
  assert.ok(content<=w+1,'Watchlist overflow: '+[w,content]);
}
async function open(f){
  const {page,route,width,scans}=f;
  if(route==='/charts'&&width<500)await button(page,'Watchlist').last().click();
  const entry=route==='/watchlists'?page.getByTestId('watchlist-screens'):button(page,'Command Center screens');
  await entry.waitFor();
  if(route!=='/command-center')assert.equal(scans().length,0,'Snapshot requests must wait until screens open');
  else assert.ok(scans().every(s=>s.market==='IN'),'Command Center should only load its own market initially');
  await entry.click();
  const s=page.getByTestId('scan-watchlist');
  await s.waitFor();
  return s;
}
async function basics(f,s){
  await expectRows(s,both);
  await checkWidth(s);
  assert.equal(await menu(s).inputValue(),'favorites');
  assert.deepEqual((await menu(s).locator('optgroup option').evaluateAll(os=>os.map(o=>o.value))).sort(),
    ['IN','US'].flatMap(m=>favourites.map(k=>m+':'+k)).sort());
  assert.match(await row(s,'IN:HAL').innerText(),/₹105\.00/);
  assert.match(await row(s,'US:HAL').innerText(),/\$105\.00\s*0\.00%/);
  assert.equal(await s.locator('[data-scan-key]').first().getAttribute('data-scan-key'),'IN:HAL');
  const reasons=row(s,'IN:HAL').locator('details');
  await reasons.locator('summary').click();
  assert.match(await reasons.innerText(),/RS Leaders/);
  assert.match(await reasons.innerText(),/Daily Gainers/);
  await reasons.locator('summary').click();
  if(process.env.MC_SCREENSHOTS){
    const target=process.env.MC_SCREENSHOTS+f.route+'-'+f.width;
    await s.screenshot({path:target+'-panel.png'});
    await f.page.screenshot({path:target+'.png'});
  }
  const n=f.scans().length;
  assert.ok(f.scans().every(s=>s.method==='GET'));
  assert.deepEqual([...new Set(f.scans().map(c=>c.market))].sort(),['IN','US']);
  assert.ok(n<=2,'Unbounded snapshot requests for four favourites');
  if(f.route==='/charts'){
    const extra=f.requests.filter(r=>!r.params.includes('adr=1')&&/hidden-strength|new-setups|rs-scanner|ai-screeners|shortlist|results-trend/.test(r.path));
    assert.deepEqual(extra,[],'Generic favorites must not start unrelated services');
  }
  await s.getByLabel('2+ screens').check();
  await expectRows(s,['IN:HAL']);
  await s.getByLabel('2+ screens').uncheck();
  await search(s).fill('hal');
  await expectRows(s,['IN:HAL','US:HAL']);
  await search(s).fill('ZZZ-NONE');
  await button(s,'Reset filters').click();
  await expectRows(s,both);
  await sort(s).selectOption('change');
  assert.equal(await s.locator('[data-scan-key]').first().getAttribute('data-scan-key'),'IN:RISE');
  await sort(s).selectOption('name');
  assert.equal(await s.locator('[data-scan-key]').first().getAttribute('data-scan-key'),'IN:FLAT');
  await sort(s).selectOption('matches');
  assert.equal(f.scans().length,n,'Local filters should not refetch the screener');
}
async function exercise(f,s){
  await button(s,'India').click();await expectRows(s,both.filter(k=>k.startsWith('IN:')));
  await button(s,'US').click();await expectRows(s,both.filter(k=>k.startsWith('US:')));
  await button(s,'All').click();await expectRows(s,both);
  await menu(s).selectOption('IN:daily-gainers');await expectRows(s,['IN:RISE','IN:HAL']);
  assert.ok(await button(s,'US').isDisabled());
  if(f.route!=='/watchlists'){
    await openKey(s,'IN:RISE').click();
    await s.locator('[data-scan-key="IN:RISE"][aria-current=true]').waitFor();
    if(!f.requests.some(r=>r.path==='/api/v1/chart/RISE'&&r.market==='IN'))
      await f.page.waitForRequest(r=>r.url().includes('/api/v1/chart/RISE?market=IN&'));
  }
  if(f.route==='/command-center'){
    const panel=f.page.locator('[aria-label="RISE chart fundamentals"]');
    await panel.getByText('0.20×',{exact:true}).waitFor();
    const rule=panel.getByRole('button',{name:/Rule of 40/});
    const checks=()=>f.requests.filter(r=>r.params.includes('cashLine=1')&&r.params.includes('ticker=RISE'));
    // No click should be necessary. Earlier tickers can have their own check.
    await rule.getByText('45',{exact:true}).waitFor();
    assert.equal(checks().length,1);
    await rule.click();
    await panel.getByText(/quarterly revenue growth YoY 35.0%.*10.0% = 45.0%/).waitFor();
    assert.doesNotMatch(await rule.innerText(),/[%▾▴]|pp|FCF|FY/);
    assert.equal(await panel.getByRole('link',{name:/Cash flow statement/}).getAttribute('href'),'https://www.screener.in/company/RISE/consolidated/#cash-flow');
    await rule.click();await rule.click();
    assert.equal(checks().length,1);
  }
  await button(s,'Combine').click();
  await s.getByLabel('Combine US:rs-stage2').check();
  await checkWidth(s);
  await button(s,'Apply (2)').click();
  await expectRows(s,['IN:RISE','IN:HAL','US:HAL','US:SLOW']);
  await button(s,'Combine').click();
  await button(s,'Clear').click();
  assert.ok(await button(s,'Apply (0)').isDisabled());
  await button(s,'Cancel').click();
  await expectRows(s,['IN:RISE','IN:HAL','US:HAL','US:SLOW']);
  await button(s,'Combine').click();
  await button(s,'Select all').click();
  await button(s,'Apply (4)').click();
  await expectRows(s,both);
  await menu(s).selectOption('favorites');await expectRows(s,both);
  if(f.route==='/watchlists'){
    assert.ok(await s.getByTestId('scan-open-charts').isVisible());
    assert.ok(await button(s,'Add HAL IN to My Watchlist').isEnabled());
    await search(s).fill('hal');
    await expectRows(s,['IN:HAL','US:HAL']);
    await s.getByTestId('scan-open-charts').click();
    await f.page.waitForURL(/charts.*review=screener/);
    const queue=await f.page.evaluate(()=>JSON.parse(sessionStorage.getItem('mc:chart-review-queue:v1')));
    assert.deepEqual(queue.items.map(i=>i.exchange+':'+i.symbol),['NSE:HAL','US:HAL']);
    assert.ok(queue.returnUrl.startsWith('/watchlists?source=scans'));
    await f.page.goBack();
    await s.waitFor();
  }else{
    await openKey(s,'US:HAL').click();
    await s.locator('[data-scan-key="US:HAL"][aria-current=true]').waitFor();
    await openKey(s,'IN:HAL').click();
    await s.locator('[data-scan-key="IN:HAL"][aria-current=true]').waitFor();
    await openKey(s,'IN:HAL').press('ArrowDown');
    await s.locator('[data-scan-key="IN:FLAT"][aria-current=true]').waitFor();
    await search(s).fill('HAL');
    await search(s).press('ArrowDown');
    assert.equal(await s.locator('[aria-current=true]').count(),0);
    await search(s).clear();
    await s.locator('[data-scan-key="IN:FLAT"][aria-current=true]').waitFor();
  }
}
async function manualUnchanged(f,s){
  await button(s,'Back to Watchlist').click();
  await s.waitFor({state:'hidden'});
  if(f.route!=='/watchlists')await f.page.getByRole('grid',{name:'Symbols in Own ideas'}).waitFor();
  assert.deepEqual(await f.read(key),manual);
  assert.deepEqual(await f.read('mc_watchlist_tickers'),['KEEP']);
  assert.deepEqual(f.requests.filter(r=>r.method!=='GET'&&r.path==='/api/watchlist'),[]);
  assert.deepEqual(f.errors,[]);
}
// The mixed snapshot is deliberately incomplete first. Do not lose Indian
// matches or present a partial list as a successful complete screen.
async function recovery(f){
  f.failures.add('US');
  const s=await open(f);
  await s.getByText(/partial results/).waitFor();
  await expectRows(s,both.filter(k=>k.startsWith('IN:')));
  f.failures.clear();
  await button(s,'Retry').click();
  await expectRows(s,both);
  assert.equal(await s.getByRole('alert').count(),0);
  await manualUnchanged(f,s);
}
async function largeList(f){
  for(let i=0;i<50;i++)f.extra.push({...stock('IN','ZED'+String(i).padStart(2,'0'),8,false),market:'IN'});
  const s=await open(f);
  await s.getByText('56 stocks').waitFor();
  assert.equal(await s.locator('[data-scan-key]').count(),40);
  await button(s,'Next page').click();
  assert.equal(await s.locator('[data-scan-key]').count(),16);
  await search(s).fill('ZED49');await expectRows(s,['IN:ZED49']);
  await search(s).clear();
  await openKey(s,'IN:HAL').press('End');
  await s.locator('[data-scan-key="IN:ZED49"][aria-current=true]').waitFor();
  await openKey(s,'IN:ZED49').press('Home');
  await s.locator('[data-scan-key="IN:HAL"][aria-current=true]').waitFor();
  await manualUnchanged(f,s);
}
async function allScreens(f){
  for(const market of ['IN','US'])await f.page.evaluate(k=>localStorage.setItem(k,'[]'),stars(market));
  const s=await open(f);
  await button(s,'All screens').waitFor();
  assert.equal(f.scans().length,0);
  await button(s,'All screens').click();
  await row(s,'IN:HAL').waitFor();
  await row(s,'US:HAL').waitFor();
  await checkWidth(s);
  const keys=await s.locator('[data-scan-key]').evaluateAll(rs=>rs.map(r=>r.dataset.scanKey));
  assert.equal(new Set(keys).size,keys.length);
  assert.equal(await menu(s).inputValue(),'all');
  await manualUnchanged(f,s);
}
async function changedFavorites(f){
  const setStars=(market,ids)=>f.page.evaluate(([key,ids])=>{
    const value=JSON.stringify(ids);
    localStorage.setItem(key,value);
    window.dispatchEvent(new StorageEvent('storage',{key,newValue:value}));
  },[stars(market),ids]);
  await setStars('US',[]);
  await setStars('IN',['ss:no-longer-saved','daily-gainers','daily-gainers']);
  const s=await open(f);
  await expectRows(s,['IN:RISE','IN:HAL']);
  assert.ok(await s.getByRole('alert').isVisible());
  assert.equal(await menu(s).locator('optgroup option').count(),2);
  assert.deepEqual(f.scans().map(c=>c.market),['IN']);
  await setStars('IN',['rs-stage2']);
  await expectRows(s,['IN:FLAT','IN:HAL']);
  assert.equal(await s.getByRole('alert').count(),0);
  assert.deepEqual(f.scans().map(c=>c.market),['IN']);
  await setStars('US',['daily-gainers']);
  await expectRows(s,['IN:FLAT','IN:HAL','US:ROSE']);
  assert.deepEqual(f.scans().map(c=>c.market),['IN','US']);
  await manualUnchanged(f,s);
}
// The only write in the suite is an explicit add, isolated to a fresh browser
// context and served by the fake endpoint. A failed write must remain retryable.
async function explicitSave(f){
  f.failures.add('write');
  const s=await open(f);
  await expectRows(s,both);
  const own=row(s,'IN:HAL'),other=row(s,'US:HAL');
  await button(own,'Add HAL IN to My Watchlist').click();
  await f.page.getByText(/Not saved: add NSE:HAL/i).waitFor();
  assert.ok(await button(own,'Add HAL IN to My Watchlist').isEnabled());
  assert.deepEqual(await f.read('mc_watchlist_tickers'),['KEEP']);
  f.failures.clear();
  await button(f.page,'Retry').click();
  const saved=button(own,'HAL already on My Watchlist');
  await saved.waitFor();
  assert.ok(await saved.isDisabled());
  assert.ok(await button(other,'Add HAL US to My Watchlist').isEnabled());
  assert.deepEqual(f.writes,[['KEEP','NSE:HAL'],['KEEP','NSE:HAL']]);
  assert.deepEqual(await f.read(key),manual);
  assert.deepEqual(f.errors,[]);
}
async function weeklyFilter(f){
  const {page,route,requests}=f;
  const callCount=()=>requests.filter(r=>r.params.includes('stage=2')).length;
  const gate=()=>page.getByRole('checkbox',{name:'Stage 2 only',exact:true});
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.copied=t;}}}));
  const s=await open(f);
  await expectRows(s,both);
  assert.match(await row(s,'IN:HAL').innerText(),/4\.12%/);
  assert.match(await row(s,'US:HAL').innerText(),/3\.26%/);
  assert.equal(callCount(),0,'An unchecked Stage 2 option should not fetch either market');
  assert.equal(await gate().isChecked(),false);
  if(route==='/watchlists')f.failures.add('stage:US');
  await gate().check();
  if(route==='/watchlists'){
    await expectRows(s,['IN:HAL']);
    const failure=s.getByRole('alert').filter({hasText:/US/});
    await failure.waitFor();
    f.failures.delete('stage:US');
    await button(failure,'Retry').click();
  }
  await expectRows(s,['IN:HAL','US:SLOW']);
  const loaded=callCount();
  assert.ok(route==='/watchlists'?loaded>2&&loaded<=4:loaded===2);
  await checkWidth(s);
  await button(s,'Copy matches').click();
  assert.equal(await page.evaluate(()=>window.copied),'NSE:HAL,SLOW');
  await s.getByLabel('2+ screens').check();
  await expectRows(s,['IN:HAL']);
  await s.getByLabel('2+ screens').uncheck();
  await menu(s).selectOption('US:daily-gainers');
  await s.getByText('No stocks match these filters.',{exact:false}).waitFor();
  await menu(s).selectOption('favorites');
  await expectRows(s,['IN:HAL','US:SLOW']);
  if(route==='/command-center'){
    const main=page.getByRole('region',{name:'Screener'});
    await page.locator('[data-cc-adr]').getByText('4.12%',{exact:true}).waitFor();
    await button(main,'Copy list').click();
    assert.equal(await page.evaluate(()=>window.copied),'NSE:HAL');
    assert.equal(await page.evaluate(()=>localStorage.getItem('mc:stage-two:v1:charts-watchlist')),null);
  }else if(route==='/charts'){
    await s.locator('button').first().click();
    await page.getByText('1/2 shown',{exact:true}).waitFor();
    await page.locator('[data-watch-adr="IN:KEEP"]').getByText(/4\.22%/).waitFor();
    await button(page,'Copy shown').click();
    assert.equal(await page.evaluate(()=>window.copied),'NSE:KEEP','BSE listing cannot borrow the NSE stage');
    await gate().uncheck();
    await page.getByText('2/2 shown',{exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('[data-watch-adr]').last().innerText(),/5\.31%/);
    assert.ok(requests.filter(r=>r.params.includes('adr=1')&&r.market==='IN').length<=1,'No per-ticker ADR calls');
    assert.deepEqual(await f.read(key),manual);
    assert.equal(await page.evaluate(()=>localStorage.getItem('mc:stage-two:v1:command-center')),null);
    return;
  }
  await gate().uncheck();
  await expectRows(s,both);
  assert.equal(callCount(),loaded);
  assert.deepEqual(await f.read(key),manual);
}

async function run(){
 const js=await bundle();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--disable-gpu']});
 try{
   for(const [route,w] of [['/command-center',1440],['/charts',390],['/watchlists',1366]]){
     const f=await fixture(browser,js,route,w);
     try{await weeklyFilter(f);console.log(route,w,'Stage 2 passed');}
     catch(e){console.error(route,w,f.errors,(await f.page.locator('body').innerText()).slice(0,1000));throw e;}
     finally{await f.page.close();}
   }
   for(const [route,w] of [['/charts',1440],['/command-center',1440],['/charts',390],['/watchlists',1366]]){
     const f=await fixture(browser,js,route,w);
     try{
       const s=await open(f);
       await basics(f,s);
       if(w>500)await exercise(f,s);
       await manualUnchanged(f,s);
       console.log(route,w,'passed, full snapshots',f.scans().map(c=>c.market));
     }catch(e){
       console.error(route,w,f.errors,f.requests.slice(-12),(await f.page.locator('body').innerText()).slice(-900));
       throw e;
     }finally{await f.page.close();}
   }
   for(const test of [explicitSave,changedFavorites,recovery,largeList,allScreens]){
     const f=await fixture(browser,js,test===explicitSave?'/watchlists':'/charts');
     try{await test(f);console.log(test.name,'passed');}
     catch(e){console.error(test.name,f.errors,await f.page.getByTestId('scan-watchlist').innerText());throw e;}
     finally{await f.page.close();}
   }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
