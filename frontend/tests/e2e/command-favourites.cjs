// Isolated Command Center screen finder with real widgets and browser storage.
// Run from frontend with esbuild, playwright-core and Chromium.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {build}=require('esbuild');

async function run(){
 const bundle=await build({
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    import ScreenFinder from './src/components/command-center/ScreenFinder';
    import {CC_SCREENS} from './src/lib/command-center/screens';
    import {IPO_SCREEN,IPO_LABEL} from './src/lib/screener/ipo-winner-route';
    function App(){
      const [current,select]=useState('rs-stage2'),[open,show]=useState(false),[market,switchMarket]=useState('IN');
      const choices=[...CC_SCREENS,{id:IPO_SCREEN,name:IPO_LABEL},{id:'convergence',name:'Prime Setups · All Screens'},
        {id:'ss:demo',name:'My research watchlist with a custom long title'}].map(c=>({...c,group:'Setups',run:()=>select(c.id)}));
      return <><ScreenFinder key={market} choices={choices} title={choices.find(c=>c.id===current).name} current={current}
        market={market} open={open} show={show} quick={choices.slice(0,6).map(c=>c.id)}/>
        <button id="market" onClick={()=>switchMarket(market==='IN'?'US':'IN')}>Switch market</button></>;
    }
    createRoot(document.querySelector('main')).render(<App/>);`},
  bundle:true,jsx:'automatic',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},
 });
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 try{
  const page=await browser.newPage({viewport:{width:1366,height:900}});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<meta charset=utf-8><style>main{max-width:622px}*{box-sizing:border-box}</style><main></main>'}));
  const key='mc:screen-finder:v1:IN-stars';
  const stored=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const mount=()=>page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.goto('https://fixture.test/');
  await page.evaluate(k=>{
   localStorage.setItem(k,JSON.stringify(['ss:in-ipo-winners','ipo-vwap-cross','rs-stage2','temporarily-offline']));
   localStorage.setItem(k.replace('IN-','US-'),JSON.stringify(['strong-close']));
  },key);
  await mount();
  const bar=page.getByRole('group',{name:'Often used screens'});
  const expected=async count=>page.waitForFunction(n=>document.querySelectorAll('.sf-links [data-star=true]').length===n,count);
  const desktop=async()=>{
   await expected(12);
   const widths=await bar.locator('button').evaluateAll(items=>items.map(b=>b.getBoundingClientRect().top));
   assert.equal(widths.length,12);
   assert.deepEqual([...new Set(widths)].map(top=>widths.filter(x=>x===top).length),[6,6]);
   assert.equal(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  };
  await expected(2);
  assert.equal(await bar.getByRole('button',{name:/IPO VWAP/}).count(),1);
  await page.locator('.sf-current').click();
  const modal=page.getByRole('dialog',{name:'Screens'});
  for(let i=0;i<10;i++)await modal.locator('button[aria-label^="Favourite "][aria-pressed=false]').first().click();
  await modal.getByText('Close ×').click();
  await desktop();
  const order=await stored();
  assert.ok(order.includes('temporarily-offline'));
  assert.equal(order.filter(id=>id==='ipo-vwap-cross').length,1);
  await bar.getByRole('button',{name:/IPO VWAP/}).click();
  await desktop();
  assert.equal(await bar.getByRole('button',{name:/IPO VWAP/}).getAttribute('aria-pressed'),'true');
  await page.reload();await mount();await desktop();
  assert.deepEqual(await stored(),order);
  if(process.env.MC_SCREENSHOTS)await bar.screenshot({path:process.env.MC_SCREENSHOTS+'/favourites.png'});
  await page.locator('.sf-current').click();
  await modal.getByRole('button',{name:'Favourite Prime Setups · All Screens'}).click();
  await page.keyboard.press('Escape');
  await page.locator('.sf-more').click();
  await modal.getByRole('button',{name:'Move Prime Setups · All Screens down'}).click();
  assert.equal((await stored())[1],'convergence');
  await modal.getByRole('button',{name:'Favourite Prime Setups · All Screens'}).click();
  await page.keyboard.press('Escape');
  assert.deepEqual(await stored(),order);
  await desktop();
  await page.locator('#market').click();await expected(1);
  await page.locator('#market').click();await desktop();
  await page.setViewportSize({width:390,height:820});
  assert.equal(await bar.locator('button').count(),12);
  assert.equal(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  assert.equal(await bar.locator('button').evaluateAll(bs=>new Set(bs.map(b=>b.offsetTop)).size),4);
  if(process.env.MC_SCREENSHOTS)await bar.screenshot({path:process.env.MC_SCREENSHOTS+'/favourites-mobile.png'});
  await page.locator('.sf-current').click();
  await modal.getByRole('button',{name:/Favourites/}).click();
  assert.equal(await modal.locator('.sf-item').count(),12);
  assert.equal(await modal.locator('.sf-results').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  assert.deepEqual(errors,[]);
  console.log('Command Center favourites passed · 6+6 desktop, mobile, persistence, markets, current, overflow, reorder, removal and legacy IDs');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
