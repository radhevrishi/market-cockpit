// Run from frontend with esbuild and playwright-core on NODE_PATH.
// Exercise the actual trend hook, analytics and render path with controlled public feed responses.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const esbuild = require('esbuild');
const mocks = {
  'cb-decisions': "export const cbMarkReader=()=>t=>({decision:t==='SKIP'?{status:'REJECTED'}:null})",
  CbMarkControl: 'export const useDecisionsMap=()=>({})',
  useAskScope: 'export const useAskScope=()=>{}',
};
const fixture = `
import {createRoot} from 'react-dom/client';
import {ConvictionAnalytics,ConvictionAnalyticsPanel} from './src/components/conviction-analytics/ConvictionAnalytics';
import {useTrendGate} from './src/components/conviction/Transformations';
const root=createRoot(document.querySelector('main'));
const US=({entries})=>{
  const gate=useTrendGate('US','conviction');
  return <ConvictionAnalyticsPanel market="US" entries={entries} gate={gate}/>;
};
window.leave=()=>root.render(<main>Bench</main>);
window.mount=(market,real=false)=>{
  const us=market==='US';
  const today=new Date().toISOString().slice(0,10);
  const row=(ticker,industry='',extras={})=>({ticker,industry,company:ticker+' Ltd',filing_date:today,tier:'STRONG',
    sales_yoy_pct:40,net_profit_yoy_pct:60,opm_pct:20,opm_prev_pct:15,pe:20,roce:28,
    annual_cfo_pat:[1.1],cfo_to_pat_ratio:1.1,market_cap_cr:1000,market_cap_musd:300,...extras});
  const names=us?['NVDA','AMD','AVGO']:['MENONBE','SSWL','LUMAXIND'];
  const entries=real?[...names.map(t=>row(t)),row(us?'MSFT':'BSE','',{sector:us?'IT':'Capital Markets'}),
    row('EQUAL'),row('UNKNOWN'),row('DOWN')]:[row('A@2024','Old',{filing_date:'2024-01-03',sales_yoy_pct:-94}),row(market==='IN'?'NSE:A.NS':'NASDAQ:A','Solar'),
    row('B','Solar'), row('C','Solar'), row('DOWN','Hidden',{move_pct:95}),row('EQUAL','Hidden'),
    row('UNKNOWN','Hidden'),row('BAD','Hidden'),row('SKIP','Solar'),row('LARGE','Solar',{market_cap_cr:50000,market_cap_musd:50000}),
    ...Array.from({length:401},(_,i)=>row('Q'+i,'Archive',{market_cap_cr:50000,market_cap_musd:50000})),row('ZZZ')];
  root.render(market==='IN'?<ConvictionAnalytics market="IN" entries={entries}/>:<US entries={entries}/>);
};`;

async function run() {
  const bundle = await esbuild.build({
    stdin:{contents:fixture,loader:'tsx',resolveDir:process.cwd()},jsx:'automatic',bundle:true,write:false,
    plugins:[{name:'mocks',setup(b){
      b.onResolve({filter:/.*/}, args => {
        const key=args.path.split('/').pop();
        if (key in mocks) return {path:key,namespace:'mock'};
      });
      b.onLoad({filter:/.*/,namespace:'mock'}, args=>({contents:mocks[args.path]}));
    }}],
  });
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    for(const market of ['IN','US']) for(const width of [390,1366]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      const errors=[],batches=[];
      let attempt=0,adrLoads=0,real=false,industryAttempts=0;
      await page.clock.setFixedTime(new Date('2027-01-02T03:30:00Z'));
      page.setDefaultTimeout(7500);
      page.on('pageerror', e=>errors.push(String(e)));
      await page.route('**/*',async r=>{
        const url=new URL(r.request().url());
        if (url.pathname==='/api/v1/results-trend') {
          if(url.searchParams.get('adr')==='1'){
            adrLoads++;
            return r.fulfill({json:{market,at:'2027-01-02T02:00:00Z',session:market==='IN'?'2027-01-01':'2026-12-31',
              rows:[['A',5],['B',0],['C',10.01],['DOWN',3],['EQUAL',7]]}});
          }
          if(url.searchParams.get('stage')==='2')return r.fulfill({json:{market,week:market==='IN'?'2027-01-01':'2026-12-31',
            at:'2027-01-02T02:00:00Z',rows:[['A',2],['B',1],['C',3],['ZZZ',4],['DOWN',2],['EQUAL',2],['LARGE',2],['SKIP',2]],unknown:2}});
          attempt++;
          if (width===390 && attempt===1) return r.fulfill({status:404,json:{}});
          return r.fulfill({json:{market,at:'2026-12-30',rows:[
            ['A',105,100],['B',120,100],['C',110,100],['ZZZ',115,100],['SKIP',110,100],['LARGE',110,100],
            ['DOWN',99,100],['EQUAL',100,100],['BAD',1,null],
            ['MENONBE',188,160],['SSWL',201,200],['LUMAXIND',3000,2500],['BSE',2600,2500],
            ['NVDA',188,160],['AMD',201,200],['AVGO',300,250],['MSFT',520,500]
          ]}});
        }
        if (url.pathname==='/api/market/theme-rotation') {
          return r.fulfill({json:{themes:[market==='US'?{id:'us-semis',name:'Semiconductors',emoji:'🔩',verdict:'BUY'}:{id:'in-auto',name:'Auto / EV',emoji:'🚗',verdict:'BUY'}]}});
        }
        if (url.pathname==='/api/v1/stock-screener') {
          if (real && industryAttempts++===0) return r.fulfill({status:503,json:{}});
          if (real) return r.fulfill({json:{market,rows:(market==='US'?['NVDA','AMD','AVGO']:['MENONBE','SSWL','LUMAXIND']).map(t=>({t,ind:market==='US'?'Semiconductors':'Auto Parts'}))}});
          const tickers=url.searchParams.get('tickers').split(',');
          batches.push(tickers);
          return r.fulfill({json:{market,rows:tickers.map(t=>({t,ind:t==='ZZZ'?'Tail industry':'Other'}))}});
        }
        return r.fulfill({contentType:'text/html',body:'<main></main>'});
      });
      await page.goto('http://localhost/fixture');
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      await page.evaluate(m=>window.mount(m),market);
      const panel=page.getByRole('region',{name:'Conviction Analytics'});
      const checkbox=panel.getByRole('checkbox',{name:'Above 200 EMA'});
      const companies=panel.getByRole('table',{name:'Companies, ranked'});
      const themes=panel.getByRole('table',{name:'Themes, ranked'});
      assert.equal(await checkbox.isChecked(),true);
      if (width===390) {
        await panel.getByRole('alert').waitFor();
        assert.equal(await companies.count(),0);
        await checkbox.uncheck();
        await companies.getByText('UNKNOWN',{exact:true}).waitFor();
        await checkbox.check();
        await panel.getByRole('button',{name:'Retry'}).click();
      }
      await panel.getByText('4 of 411 companies after filters',{exact:true}).waitFor();
      await companies.getByText('· Tail industry',{exact:true}).waitFor();
      assert.equal(batches.flat().length,411);
      assert.ok(batches.every(b=>b.length<=400));
      assert.equal(await companies.locator('tbody tr').count(),4);
      assert.equal(await themes.locator('tbody tr').count(),2);
      assert.equal(await checkbox.count(),1);
      const filtered=await panel.innerText();
      assert.doesNotMatch(filtered,/DOWN|UNKNOWN|EQUAL|LARGE|SKIP|Old|Hidden|A@2024/);
      assert.match(filtered,/(?:Solar \/ Clean|Renewables \/ Green) \(3\)/);
      assert.match(filtered,/cap this theme/);
      const stage=panel.getByRole('checkbox',{name:'Stage 2 only'});
      const verifyRows=async names=>{
        await panel.getByText(names.length+' of 411 companies after filters',{exact:true}).waitFor();
        assert.equal(await companies.locator('tbody tr').count(),names.length);
        for(const t of names)await companies.getByText(t,{exact:true}).waitFor();
      };
      assert.equal(await stage.isChecked(),false);
      await stage.check();
      await verifyRows(['A']);
      await companies.getByText('ADR 5.00%',{exact:true}).waitFor();
      await checkbox.uncheck();
      await verifyRows(['A','DOWN','EQUAL']);
      await checkbox.check();
      await verifyRows(['A']);
      await stage.uncheck();
      await verifyRows(['A','B','C','ZZZ']);
      await checkbox.uncheck();
      await panel.getByText('8 of 411 companies after filters',{exact:true}).waitFor();
      assert.equal(await companies.locator('tbody tr').count(),8);
      assert.equal(await themes.locator('tbody tr').count(),3);
      assert.match(await panel.innerText(),/Hidden \(4\)/);
      assert.match(await panel.innerText(),/run more than 80%/);
      for(const ticker of ['DOWN','EQUAL','UNKNOWN','BAD']) await companies.getByText(ticker,{exact:true}).waitFor();
      await themes.locator('tbody tr').filter({hasText:'Hidden'}).getByRole('button').click();
      assert.equal(await companies.locator('tbody tr').count(),4);
      await checkbox.check();
      await companies.getByText('A',{exact:true}).waitFor();
      assert.doesNotMatch(await panel.innerText(),/Hidden|undefined|run more than 80%/);
      await panel.getByRole('button',{name:'Small & mid only'}).click();
      await panel.getByText('5 of 411 companies after filters',{exact:true}).waitFor();
      await panel.getByRole('button',{name:'Hide rejected'}).click();
      await panel.getByText('6 of 411 companies after filters',{exact:true}).waitFor();
      assert.equal(attempt,width===390?2:1);
      assert.equal(adrLoads,1);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout overflow');
      await checkbox.uncheck();
      await panel.getByRole('button',{name:'Show all 411 companies'}).click();
      assert.equal(await companies.locator('tbody tr').count(),411);
      await page.evaluate(()=>window.leave());
      await panel.waitFor({state:'detached'});
      real=true;
      await page.evaluate(m=>window.mount(m,true),market);
      await panel.getByRole('button',{name:'Retry industries'}).waitFor();
      assert.equal(await checkbox.isChecked(),false,'same market navigation should keep the selected EMA switch');
      await panel.getByRole('button',{name:'Retry industries'}).click();
      await panel.getByText(/4 mapped · 0 grouped by industry · 3 unclassified/).waitFor();
      assert.equal(await themes.locator('tbody tr').count(),2);
      assert.equal(await companies.locator('tbody tr').count(),7);
      const label=market==='US'?'Semiconductors':'Auto / EV';
      const chart=panel.getByText(new RegExp(label+' .*3.*')).first();
      await chart.waitFor();
      assert(!(await themes.innerText()).includes('Unclassified'));
      const details=await companies.innerText();
      for(const value of ['+17.5%','+0.5%','+20.0%','At EMA','Unverified','-1.0%'])assert(details.includes(value),value);
      await checkbox.check();
      await panel.getByText('4 of 7 companies after filters',{exact:true}).waitFor();
      assert.equal(await companies.locator('tbody tr').count(),4);
      assert.equal(await themes.locator('tbody tr').count(),2);
      await panel.getByText(/4 mapped · 0 grouped by industry · 0 unclassified/).waitFor();
      await themes.locator('tbody tr').filter({hasText:label}).getByRole('button').click();
      assert.equal(await companies.locator('tbody tr').count(),3);
      assert(!/EQUAL|UNKNOWN|DOWN|Unverified/.test(await companies.innerText()));
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'real-data layout overflow');
      assert.deepEqual(errors,[]);
      console.log(market,width,'EMA gate, latest filing, 411 names, recovery, filters, rankings, quadrants, shortlist and risks passed');
      await page.close();
    }
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
