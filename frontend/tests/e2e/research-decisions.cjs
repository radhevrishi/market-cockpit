// Isolated real components. Exercise the cached list/detail split, stale recovery and mobile decisions.
const es = require('esbuild'),
  assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
(async () => {
  const fixture = `import React from 'react'
 import {createRoot} from 'react-dom/client'
 import Proof from '@/components/ai-screeners/AiScreens'
 import {PerformanceTab} from '@/components/market-leadership/PerfTabs'
 import {themeBoard} from '@/lib/market-leadership/perf'
 const members=['A','B','C','D','E','F','G']
 const themes=themeBoard([{id:'one',name:'Pharma',group:'g',emoji:'',members}],members.map((t,i)=>({t,perf1M:i+1})),new Map())
 localStorage.setItem('mc_portfolio_holdings',JSON.stringify([{symbol:'G',market:'IN',quantity:1}]))
 const perf={market:'india',themes,indices:[],missing:[],builtAt:'2026-10-10'}
 import {runAll} from '@/lib/ai-screeners/core'
 import {BetsProof,BetsRules} from '@/components/bets/BetsProof'
 const x=runAll({m:'IN',t:'TEST',n:'Test Industries',ind:'Electronics',rs:85,held:false,rejected:false,
 r:{t:'TEST',px:800,avgVol30:240000,mc:3200,revQYoY:34,revTTMYoY:32,epsTTMYoY:38,opmTTM:17,opmFY:14,fcfmT:10,de:0.1,pe:20},
 evidence:[{tool:'Test filing',family:'EVENT',date:'2026-10-10',line:'A new plant was commissioned.'}]})
 const result={...x.res.TI,pass:true,verdict:'WATCH',score:71}
 const full={...x,res:{...x.res,TI:result}}
 const thin={...full,evidence:[],res:{TI:{...result,checks:[]}}}
 window.calls=[]
 window.fetch=async (url)=>{
  if(url.includes('adr=1'))return Response.json({market:'IN',session:'2027-01-01',rows:[['TEST',3.43]],at:'2027-01-02T03:00:00Z'})
  window.calls.push(url)
  if(window.calls.length===2)return Response.json({}, {status:503})
  if(window.calls.length>=3)result.score=84
  return Response.json({ok:true,market:'IN',universe:1,counts:{TI:1},snapshotAt:'2026-10-10',lists:{TI:[thin]},index:{[x.key]:full}})
 }
 createRoot(document.querySelector('main')).render(<><Proof only={['TI']}/><BetsProof m="IN"/><BetsRules/><PerformanceTab m="india" d={perf} err={null} pass={t=>t==='F'||t==='G'}/></>)`;
  const js = await es.build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: fixture },
    bundle: true,
    jsx: 'automatic',
    outfile: 'fixture.js',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'fixture',
        setup(b) {
          b.onResolve(
            {
              filter:
                /next\/link|\/(PutScreener|ResearchPanel|ListRecord|useAskScope|SavedProof|WhyMissing|BusinessSelection|conviction\/Transformations)$/,
            },
            (a) => ({ path: a.path, namespace: 'm' }),
          );
          b.onLoad({ filter: /.*/, namespace: 'm' }, () => ({
            contents:
              'export default ()=>null;const pass=()=>true; export const useBusinessSelection=()=>null, useAskScope=()=>{},Coverage=()=>null,SavedProof=()=>null,TrendControl=()=>null,useTrendGate=()=>({pass,stage:{enabled:false}})',
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    for (const width of [390, 1366]) {
      const p = await browser.newPage({ viewport: { width, height: 840 } }),
        errors = [];
      p.setDefaultTimeout(22000);
      p.on('pageerror', (e) => {
        errors.push(e.message);
        console.log(e.stack.slice(0, 350));
      });
      await p.route('**/*', (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: '<meta charset=utf-8><style>body{font:14px Arial}.rb-card{overflow:auto}</style><main></main>',
        }),
      );
      await p.goto('https://fixture.test/');
      await p.clock.install({time:new Date('2027-01-02T03:00:00Z')});
      await p.addScriptTag({ content: js.outputFiles[0].text });
      const section = (name) => p.getByRole('region', { name, exact: true });
      const cards = section('Proof and exceptions');
      await cards.waitFor();
      await p.locator('#proof-TEST').getByText(/ADR 3\.43%/).waitFor();
      await section('What the study supports').waitFor();
      await section('What rules out an entry').waitFor();
      assert.match(await cards.innerText(), /TEST · 71/);
      assert.doesNotMatch(await cards.innerText(), /Revenue unknown/);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      const returns = section('Return comparison');
      assert.match(await returns.innerText(), /6.5%/);
      await p.getByLabel('My holdings only').check();
      await returns
        .getByText('1 companies', { exact: true })
        .or(returns.getByText('1 company', { exact: true }))
        .waitFor();
      assert.match(await returns.innerText(), /7(?:.0)?%/);
      await cards.getByRole('button').first().click();
      await p.getByText('A new plant was commissioned.', { exact: false }).first().waitFor();
      await p.locator('#proof-TEST').press('Enter');
      assert.equal(await p.locator('#proof-TEST').getAttribute('aria-expanded'), 'false');
      const calls = () => p.evaluate(() => window.calls);
      assert.deepEqual(await calls(), ['/api/v1/ai-screeners?market=IN&view=proof']);
      await p.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await p.clock.fastForward(920000);
      assert.equal((await calls()).length, 1);
      await p.evaluate(() => {
        delete document.visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await p.getByText(/Showing the previous snapshot/).waitFor();
      assert.match(await cards.innerText(), /TEST · 71/);
      await p.evaluate(() => window.dispatchEvent(new Event('online')));
      await cards.getByText(/TEST · 84/).waitFor();
      assert.equal((await calls()).length, 3);
      assert.deepEqual(errors, []);
      console.log(
        width,
        'proof → evidence, hidden pause, stale retention, network recovery study controls and EMA/holdings performance passed',
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
