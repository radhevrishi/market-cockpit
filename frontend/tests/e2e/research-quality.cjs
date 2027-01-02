// Run from frontend with esbuild and playwright-core on NODE_PATH. All routes, storage and prices are isolated.
const {chromium}=require('playwright-core'),es=require('esbuild'),assert=require('node:assert/strict');
(async()=>{
const fixture=`import React from 'react'
import {createRoot} from 'react-dom/client'
import Bets from '@/components/bets/BetsBoard'
import Change from '@/app/(dashboard)/transformational-gainers/page'
import {answer} from '@/lib/bets'
window.begin=performance.now();
const observer=new MutationObserver(()=>{
 if(document.querySelector('.tg-row,.eb-row')){
   window.firstRows=Math.round(performance.now()-window.begin);
   observer.disconnect();
 }
});
observer.observe(document.querySelector('main'),{childList:true,subtree:true});
const page=new URLSearchParams(location.search), type=page.get('type')||'bets', n=Number(page.get('n')||2);
const mk=(i:number)=>i===0?'M&M':i===1?'A&B':'FIRM-'+i;
const list=Array.from({length:n},(_,i)=>mk(i));
const day='2026-12-30';
const data=list.map((t,i)=>({id:t,market:'IN',ticker:t,company:t+' Industries',sessionDate:day,eventDate:day,movePct:i%10,moveWindow:'1D',returns:{w1:0,m1:1,m3:2},marketCap:2_000,kind:i%2?'CAPACITY':'ORDERS',strength:'TRANSFORMATIONAL',signals:[],headline:t+' announcement',quote:i%2?'We expect to commission 500 MW.':'The order is INR 15 crore.',whatChanged:'Announced '+t,evidence:'official',sourceUrl:'https://example.test/a',durationYears:false,materiality:null,theme:'Energy',themeWhy:null,facts:{revenueYoY:i?10:25,patYoY:i?20:40,marginNow:i?13:14,marginPrior:12,cfoToPat:1.04,guidance:'We expect revenue growth of 20% for FY27.'},dilution:false,mb:{score:80,label:'HIGH',plus:[],minus:[]},orderToRevenuePct:i%2?null:30,factsPeriod:'Q2 FY27',factsSource:'filing'}));
function bets(m:string) {
 const result=list.map((t,i)=>{
 const b=answer({r:{t,n:t+' Industries',mc:2000,px:150,chg:0.1,ind:'Energy',pe:20,cp3:i===0?-15:1.2,revQYoY:18,epsQYoY:30,revTTMYoY:20,epsTTMYoY:i===0?24.2:30,de:.4,plg:i===0?5:0,prom:45,'adv$':8,roceTTM:21,roeTTM:22,fsc:75},m,chart:null,cats:[],looked:[],read:false});
 return {...b,ch:{d:day,c:150,ema200:100,trend:'?',setup:'NONE',baseState:'?',buy:'?',buyWhy:'Not enough history',trendMiss:[],line:{ema:200,v:100,pct:50},base:null}}
 });
 return {ok:true,v:14,at:'2026-12-31T09:00:00Z',session:day,dataAt:day,seen:n,scored:n,thin:0,charts:n,bets:result,failed:[],market:m,counts:{pass:0},out:{},checked:[]}
}
window.calls=[]
window.fetch=async (url,options)=>{
 window.calls.push(url);
 if(url.includes('results-trend?')){
   const market=url.includes('market=US')?'US':'IN',week=market==='IN'?'2027-01-01':'2026-12-31',at='2027-01-02T03:00:00Z';
   return Response.json(url.includes('stage=2')?{market,week,at,rows:[['M&M',2],['A&B',3]],unknown:0}:{market,at,session:week,rows:[['M&M',4.22],['A&B',null,'2026-12-29']]});
 }
 if(page.get('case')==='timeout')throw new DOMException('timeout','TimeoutError');
 if(page.get('case')==='failure') return Response.json({error:'test server offline'},{status:503});
 if(page.get('case')==='malformed')return Response.json({ok:true});
 if(url.includes('transformational/since')){let {keys}=JSON.parse(options.body);return Response.json({moves:Object.fromEntries(keys.map((k,i)=>[k,{sessions:3,pct:i%2?20:-10,from:day,to:'2026-12-31'}]))})}
 if(url.includes('transformational?'))return Response.json({ok:true,items:data,generatedAt:'2026-12-31T09:00:00Z',changes:{'IN:M&M':{holdings:{asOf:'Sep 2026',prior:'Jun 2026',values:[{name:'Promoter',now:40,delta:-2}]},
 rating:{line:'ICRA downgraded the credit rating.',day,url:null,action:'Downgrade'}}},from:day,to:day,needsCheck:[],newCompanies:[],themes:[],rejected:[]});
 if(url.includes('/bets?'))return Response.json(bets(url.includes('market=US')?'US':'IN'));
 return Response.json({ok:true,items:[],rows:[]})
}
createRoot(document.getElementById('root')!).render(type==='bets'?<Bets/>:<Change/>)
`;
const js=await es.build({stdin:{contents:fixture,loader:'tsx',resolveDir:process.cwd()},bundle:true,jsx:'automatic',write:false,
 define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'mock',setup(b){
 b.onResolve({filter:/next\/(dynamic|navigation)|\/(useAskScope|use-debt-equity|BusinessSelection|NavLink|conviction\/Transformations|company-library\/PassageReview)$/},a=>({path:a.path,namespace:'m'}))
 b.onLoad({filter:/.*/,namespace:'m'},a=>({contents:'const pass=()=>true; export const useAskScope=()=>{},useSearchParams=()=>new URLSearchParams(),useEntryStatus=()=>({of:t=>({state:t==="M&M"?"ENTRY":"NO",note:"test"})}),useForensic=()=>t=>({warnings:[],notes:[],band:t==="A&B"?"DANGER":"SAFE"}),useBusinessSelection=()=>null,Coverage=()=>null,LinkedReviews=()=>null,usePassageReviews=()=>({items:[],active:new Set()}),ReviewDirectory=()=>null,OutsideListReviews=()=>null,CatalystSources=()=>null,TrendControl=()=>null,useTrendGate=()=>({pass}); export default '+(a.path==='next/dynamic'?'()=>()=>null':'()=>null')+';'}))
}}]});
const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try {
  for(const type of ['bets','change'])for(const [n,w,scenario] of [[2,390,'normal'],[0,768,'empty'],[1,1366,'single'],[1,390,'failure'],[2,1366,'malformed'],[2,768,'timeout'],[1001,1366,'large']]){
    const p=await b.newPage({offline:true,viewport:{width:w,height:850},colorScheme:w===390?'dark':'light'});
    const errs=[];
    p.on('pageerror',e=>{errs.push(e.message.slice(0,170));console.error(e.stack.slice(0,460))});
    p.on('console',m=>{if(['warning','error'].includes(m.type())){errs.push(m.text().slice(0,170));console.error(m.text().slice(0,170))}});
    p.setDefaultTimeout(30000);
    await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<meta charset=utf-8><style>*{box-sizing:border-box}body{font:14px Arial;--mc-bg-1:#f6fafc;--mc-text-0:#142c39;--mc-text-1:#142332;--mc-text-2:#243652;--mc-text-3:#425668}@media(prefers-color-scheme:dark){body{background:#15232c;color:white;--mc-bg-1:#24323c;--mc-text-0:white;--mc-text-1:#eee;--mc-text-2:#ddd;--mc-text-3:#cbcaca}}</style><main id="root"></main>'}));
    await p.clock.setFixedTime(new Date('2027-01-02T03:00:00Z'));
    await p.goto('https://fixture.test/?type='+type+'&n='+n+'&case='+scenario);
    await p.addScriptTag({content:js.outputFiles[0].text});
    const body=()=>p.locator('body').innerText(), rows=p.locator(type==='change'?'.tg-row':'.eb-row');
    if(['failure','malformed','timeout'].includes(scenario)){
      await p.getByRole('button',{name:/retry|try again/i}).first().waitFor();
      assert.equal(await rows.count(),0);
    }else if(!n){
      await p.locator(type==='change'?'[data-testid="tg-no-danger"]':'.eb-kpis').first().waitFor({state:'attached'});
      assert.equal(await rows.count(),0);
    }else{
      await rows.first().waitFor();
      if(scenario==='large'){
        assert.ok(await rows.count()<=80);
        if(type==='change'){
          await p.getByRole('button',{name:/Show 40 more/}).click();
          assert.equal(await rows.count(),80);
        }
      }else assert.equal(await rows.count(),n);
    }
    if(scenario==='normal'){
      await p.getByText(/4\.22%/).first().waitFor();
      if(type==='bets'){
        const stage=p.getByRole('checkbox',{name:'Stage 2 only'});
        assert(!await stage.isChecked());await stage.check();
        await p.getByText(/Week ending IN/).first().waitFor();
        assert.equal(await rows.count(),1);
        assert.equal(await rows.first().getAttribute('data-ticker'),'M&M');
        await stage.uncheck();assert.equal(await rows.count(),2);
        for(const selector of ['Which companies','Sort within each group','Quality screen']){
          const el=p.getByLabel(selector,{exact:true});
          for(const v of await el.locator('option').evaluateAll(a=>a.map(e=>e.value)))await el.selectOption(v);
          await p.getByText('Reset filters',{exact:true}).click();
        }
        await p.getByLabel('Quality screen',{exact:true}).selectOption('risks');
        assert.equal(await rows.count(),1);
        assert.equal(await rows.first().getAttribute('data-ticker'),'M&M');
        await p.locator('[data-testid="first-bet"] .eb-name').press('Enter');
        await p.getByText('Why it could fail',{exact:true}).waitFor();
        assert.match(await body(),/below 3× before rounding/);
        if(process.env.RESEARCH_SHOTS)await p.getByLabel('Quality and risks').screenshot({path:process.env.RESEARCH_SHOTS+'/risk-panel.png'});
        await p.getByText('Reset filters',{exact:true}).click();
        await p.getByRole('searchbox').fill('M&M');
        assert.match(await body(),/1 of 2 shown/);
      }else{
        assert.match(await body(),/median \+5%/);
        await p.getByLabel('Material changes only').check();
        assert.equal(await rows.count(),1);
        assert.match(await body(),/median -10%/);
        await p.locator('.tg-table tbody > tr.tg-row:first-child button[aria-label^="Review "]').press('Enter');
        await p.getByText('Credit rating · Downgrade',{exact:true}).waitFor();
        assert.match(await body(),/Promoter 40% · -2 pp/);
        await p.getByLabel('Material changes only').uncheck();
        if(!await p.getByTestId('tg-no-danger').isVisible())await p.getByText(/Filters, sort and themes/).first().click();
        if(process.env.RESEARCH_SHOTS)await p.getByLabel('Business changes').screenshot({path:process.env.RESEARCH_SHOTS+'/change-panel.png'});
        for(const sort of ['Newest','Move','Since added','Materiality'])
          await p.getByRole('button',{name:sort,exact:true}).first().click();
        await p.getByTestId('tg-no-danger').click();
        assert.equal(await rows.count(),1);
        assert.match(await body(),/median -10%/);
      }
      if(process.env.RESEARCH_SHOTS)await p.screenshot({path:process.env.RESEARCH_SHOTS+'/'+type+'-detail.png',fullPage:true});
    }
    const result=await p.evaluate(()=>({width:document.documentElement.scrollWidth,firstRows:window.firstRows,requests:window.calls.filter(u=>!u.includes('results-trend?')).length,adr:window.calls.filter(u=>u.includes('adr=1')).length}));
    assert.ok(result.width<=w+1,JSON.stringify({type,n,w,scenario,result}));
    assert.deepEqual(errs,[]);
    if(scenario==='normal'){assert.equal(result.requests,type==='bets'?1:2);assert.equal(result.adr,1);}
    console.log(JSON.stringify({type,n,w,scenario,...result}));
    await p.close();
  }
}finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
