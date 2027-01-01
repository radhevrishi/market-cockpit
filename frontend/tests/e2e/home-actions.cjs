// Exercise the Home count with the actual daily rows and their filter/decision controls.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {build}=require('esbuild');

async function run(){
 const bundle=await build({
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    import TodayActions from './src/app/(dashboard)/_home/TodayActions';
    import {inScope} from './src/components/action-list/ActionList';
    import {splitRows,ACT_WORD} from './src/lib/action-list';
    function App(){
     const [request,open]=useState(0),[scope,setScope]=useState('IN'),[marks,set]=useState({});
     const [state,change]=useState('ready');
     const rows=Array.from({length:8},(_,i)=>({id:String(i),m:i<5?'IN':'US',act:i%2?'TRIM':'SELL',
      t:'STOCK'+i,n:'A long company name '+i,eur:100,pct:2,todo:'Review holding '+i,href:'/command-center?symbol=STOCK'+i,
      why:['Price broke the rule','Closed below support'],but:[],missing:[],look:true,old:i===7}));
     const list={at:'2027-01-01T10:00:00Z',rows,watch:[],failed:[]};
     const read={list:state==='ready'?list:null,state,decided:marks,decide:(id,on)=>set({...marks,[id]:on?'now':''}),
       again:()=>{change('loading');setTimeout(()=>change('ready'),180)}};
     const grouped=splitRows(inScope(rows,scope),marks);
     const items=state==='ready'?grouped.today.map(r=>({sym:r.t,kind:ACT_WORD[r.act]})):[];
     return <>
       <button onClick={()=>setScope('BOTH')}>Both</button>
       <button onClick={()=>setScope('US')}>US</button>
       <button onClick={()=>change('failed')}>Fail</button>
       <TodayActions request={request} read={read} scope={scope} ready={state!=='loading'}
         incomplete={state==='failed'} older={grouped.old.length} items={items}>
        {state==='failed'&&<div>Fallback updates</div>}
       </TodayActions>
       <button onClick={()=>open(n=>n+1)}>Overview</button>
     </>;
    }
    createRoot(document.querySelector('main')).render(<App/>);
  `},
  bundle:true,jsx:'automatic',write:false,platform:'browser',
  define:{'process.env.NEXT_PUBLIC_CHAT_ID':'"fixture"','process.env.NEXT_PUBLIC_BOT_SECRET':'""','process.env.NODE_ENV':'"production"'},
  plugins:[{name:'outside',setup(b){
    b.onResolve({filter:/\/(NavLink|QuickActions)$/},a=>({path:a.path,namespace:'outside'}));
    b.onLoad({filter:/.*/,namespace:'outside'},()=>({contents:'export default ({href,children})=><a href={href}>{children}</a>',loader:'tsx',resolveDir:process.cwd()}));
  }}],
 });
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 try{
  for(const width of [320,390,1366]){
   const page=await browser.newPage({offline:true,viewport:{width,height:800}});
   page.setDefaultTimeout(5000);
   await page.setContent('<main style="padding:0 12px"></main>');
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   const toggle=page.getByTestId('home-actions-toggle'),rows=page.getByTestId('action-row');
   const btn=name=>page.getByRole('button',{name,exact:true});
   const check=async n=>{
    await page.waitForFunction(n=>document.querySelectorAll('[data-testid=action-row]').length===n,n);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   };
   await toggle.waitFor();
   assert.match(await toggle.innerText(),/5 actions today/);
   await check(0);
   await toggle.press('Enter');await check(5);
   assert.equal(await rows.first().locator('a').getAttribute('href'),'/command-center?symbol=STOCK0');
   await btn('Sell 3').click();await check(3);
   await btn('All 5').click();await check(5);
   await toggle.click();await check(0);
   await btn('Both').click();
   await btn('Overview').click();await check(7);
   assert.match(await toggle.innerText(),/1 older sell signal/);
   await btn('Trim 3').click();await check(3);
   await btn('US').click();await check(2);
   await btn('✓ Decided').first().click();await check(1);
   await btn('✓ Decided').click();await check(0);
   assert.match(await toggle.innerText(),/No new actions today/);
   await page.getByText('2 decided',{exact:false}).click();await check(2);
   await btn('Put it back').first().click();
   await toggle.click();await check(0);
   await btn('Overview').click();await check(1);
   await btn('Work out again').click();await check(0);await check(1);
   await btn('Fail').click();await check(0);
   await page.getByText('Fallback updates').waitFor();
   assert.match(await toggle.innerText(),/Action check incomplete/);
   await btn('Try again').click();await check(1);
   await page.close();
   console.log(width,'passed count, links, keyboard, scope, decision, undo, refresh, failed state and retry');
  }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
