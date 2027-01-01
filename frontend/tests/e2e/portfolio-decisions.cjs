// Synthetic data only. Exercise the real decision controls on narrow and desktop layouts.
const { chromium } = require('playwright-core');
const esbuild = require('esbuild');
const assert = require('node:assert/strict');
(async () => {
  const code = `import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {ChartDecision} from './src/components/charts/ChartDecision';
import {PriceRead} from './src/app/(dashboard)/watchlists/PriceRead';
import {PortfolioPriorities} from './src/app/(dashboard)/portfolio/PortfolioPriorities';
import Earnings from './src/app/(dashboard)/watchlists/PortfolioEarningsTab';
import {EIEliteTab} from './src/app/(dashboard)/watchlists/EIEliteTab';
window.reads=[];
window.fetch=async(url,o={})=>{
 if(o.method&&o.method!=='GET')throw Error('unexpected write');
 window.reads.push(url);
 const u=new URL(url,location.href);
 const names=(u.searchParams.get('tickers')||u.searchParams.get('symbols')||'').split(',');
 const date='2026-10-10';
 const reply=v=>Response.json({ok:true,...v});
 if(url.includes('earnings-grades'))return reply({results:Object.fromEntries(names.map(t=>[t,{ticker:t,tier:t==='ALPHA'?'AVOID':'STRONG',quarter:'Q2 FY27',filing_date:date,composite_score:77}]))});
 if(url.includes('earnings-scan'))return reply({cards:names.map(symbol=>({symbol,period:'Sep 2026',revenueYoY:32,patYoY:51,opmPct:18,epsYoY:30,grade:'EXCELLENT',totalScore:91}))});
 if(url.includes('stock-screener'))return reply({rows:[]});
 if(url.includes('/bench'))return reply({entries:[{ticker:'ELITE',tier:'STRONG',quarter:'Q2 FY27',filing_date:date}]});
 throw Error('unexpected request '+url);
};
function Fixture(){
 const [stock,select]=useState('ALPHA');
 return <>
 <p>Simulated data · no portfolio writes</p>
 <PortfolioPriorities rows={[{symbol:'ALPHA',cmp:100,investedValue:12500,currentValue:10000}]} health={{state:'ok',reads:new Map([['ALPHA',{exit:{status:'EXIT',vsLinePct:-10}}]])}} failed={false}/>
 <PriceRead items={[{ticker:'BETA',price:89,market:'US',pct200:5,changePercent:2.5},{ticker:'ALPHA',market:'IN',price:100,pct200:-20,changePercent:-10}]} loading={false} failed={false}/>
 <ChartDecision tf="D" bars={Array.from({length:200},(_,i)=>({t:i,c:i===199?121:100,h:i===199?122:110,l:91}))}/>
 <hr/><button onClick={()=>select('BETA')}>Replace holding</button>
 <Earnings tickers={[stock]}/>
 <EIEliteTab/>
 </>;
}
createRoot(document.querySelector('main')).render(<Fixture/>);`;
  const js = await esbuild.build({
    stdin: { contents: code, resolveDir: process.cwd(), loader: 'tsx' },
    jsx: 'automatic',
    bundle: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    for (const width of [390, 1366]) {
      const p = await browser.newPage({ viewport: { width, height: 960 } });
      p.setDefaultTimeout(10000);
      await p.clock.setFixedTime(new Date('2026-10-20T08:00:00Z'));
      const errors = [];
      p.on('pageerror', (e) => errors.push(String(e)));
      await p.route('**/*', (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><meta charset="UTF-8"><style>body{font-family:Arial,sans-serif;--mc-cyan:#1166aa;--mc-bearish:#b32828;--mc-bullish:#227044;--mc-border-2:#dadada}</style><main></main>',
        }),
      );
      await p.goto('https://fixture.invalid');
      await p.addScriptTag({ content: js.outputFiles[0].text });
      const results = p.locator('[aria-label="Results to review"]');
      await results.getByText(/ALPHA · AVOID/).waitFor();
      assert.match(
        await p.getByTestId('chart-range-read').innerText(),
        /Above prior 20-day range.*10.00% vs high/,
      );
      assert.match(
        await p.locator('[aria-label="Portfolio risk priorities"]').innerText(),
        /Sell signals · 1/,
      );
      const watch = p.locator('[aria-label="Watchlist price review"]');
      assert.match(await watch.innerText(), /1\/2 above 200-day SMA/);
      assert.match(await watch.getByText(/Largest rise/).getAttribute('href'), /m=US/);
      const elite = p.locator('[aria-label="Elite review"]');
      await elite.getByText(/ELITE/).waitFor();
      await p.getByRole('button', { name: '7D' }).click();
      assert.match(await elite.innerText(), /0 shown/);
      await p.getByRole('button', { name: '30D' }).click();
      assert.match(await elite.innerText(), /1 shown/);
      await p.getByRole('button', { name: 'Replace holding' }).click();
      await results.getByText(/BETA · STRONG/).waitFor();
      assert.doesNotMatch(await results.innerText(), /ALPHA/);
      assert.equal(
        await p.evaluate(() => window.reads.filter((x) => x.includes('earnings-grades')).length),
        2,
      );
      assert.ok(await p.locator('.mc-grade-row').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.MC_SCREENSHOTS)
        await p.screenshot({ path: process.env.MC_SCREENSHOTS + '/book-' + width + '.png', fullPage: true });
      assert.deepEqual(errors, []);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        true,
        'Unexpected page overflow',
      );
      console.log(
        'Passed',
        width,
        'earnings switch, Elite windows, chart identity, portfolio risk and watchlist links',
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
