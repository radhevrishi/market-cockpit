// Exercise the real watchlist page and network effects with a browser history
// shim and tiny tab bodies. No external requests or user data.
const { chromium } = require('playwright-core');
const esbuild = require('esbuild');
const assert = require('node:assert/strict');
(async () => {
  const code = `import Page from './src/app/(dashboard)/watchlists/page';
import {createRoot} from 'react-dom/client';
window.calls=[];
window.stock="ALPHA";
window.fetch=async (url,options={})=>{
 window.calls.push([url,options.method??'GET']);
 if(url.includes('/bench')){
  if(window.stock==='ERROR')return Response.json({}, {status:503});
  return Response.json({entries:[{ticker:window.stock,tier:'STRONG',quarter:'Q2 FY27',filing_date:'2026-10-19'}]});
 }
 if(url.includes('/watchlist'))return Response.json({tickers:[],flags:{}});
 return Response.json({ok:true,data:[],entries:[]});
};
createRoot(document.querySelector('main')).render(<Page/>);`;
  const js = await esbuild.build({
    stdin: { contents: code, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    plugins: [
      {
        name: 'fixture',
        setup(b) {
          b.onResolve({ filter: /^node:/ }, (arg) => ({ path: arg.path, namespace: 'builtin' }));
          b.onLoad({ filter: /.*/, namespace: 'builtin' }, () => ({ contents: 'module.exports={}' }));
          b.onResolve(
            {
              filter:
                /^(next\/(navigation|dynamic)$|.*(FundamentalsAnalyzerPage|fundamentals\/page|ResultsBoard|ConvictionAnalytics|ConvictionBeatsPanel|CreateAlertDialog|DegradedBanner|TickerSearch|WatchCleanup|DecayWatch|ComparePanel|EIEliteTab|PortfolioEarningsTab)$)/,
            },
            (arg) => ({ path: arg.path, namespace: 'mock' }),
          );
          b.onLoad({ filter: /.*/, namespace: 'mock' }, (arg) => ({
            loader: 'tsx',
            resolveDir: process.cwd(),
            contents:
              arg.path === 'next/navigation'
                ? `
 import {useSyncExternalStore} from 'react';
 const subscribe=f=>{window.addEventListener('popstate',f);return ()=>window.removeEventListener('popstate',f)};
 export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(subscribe,()=>location.search));
 export const useRouter=()=>({push:url=>{history.pushState(null,'',url);window.dispatchEvent(new Event('popstate'))}});
 `
                : arg.path === 'next/dynamic'
                  ? 'export default ()=>()=>null'
                  : `
 export const ConvictionAnalytics=({entries})=><span data-testid="bench">{entries.map(e=>e.ticker).join(',')}</span>;
 export const EIEliteTab=()=>null,ConvictionBeatsPanel=()=>null,ComparePanel=()=>null;
 export default ()=>null;`,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(String(e));
      console.log(String(e));
    });
    p.setDefaultTimeout(14000);
    await p.clock.setFixedTime(new Date('2026-10-20T08:00:00Z'));
    await p.route('**/*', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="UTF-8"><main></main>' }),
    );
    await p.goto('https://fixture.invalid/watchlists?tab=cb-analytics');
    await p.addScriptTag({ content: js.outputFiles[0].text });
    const ink = async (s) =>
      p.waitForFunction((t) => document.querySelector('[data-testid=bench]')?.innerText === t, s);
    await ink('ALPHA');
    const select = (name) => p.getByRole('tab', { name }).click();
    await select(/EI Elite/);
    assert.equal(new URL(p.url()).search, '?tab=ei-elite');
    await p.clock.setFixedTime(new Date('2026-10-20T08:01:00Z'));
    await p.evaluate(() => {
      window.stock = 'BETA';
    });
    await p.goBack();
    await ink('BETA');
    await p.clock.setFixedTime(new Date('2026-10-20T08:02:00Z'));
    await p.evaluate(() => {
      window.stock = 'ERROR';
      window.dispatchEvent(new Event('online'));
    });
    await p.getByText(/Could not update the earnings list/).waitFor();
    await ink('BETA');
    await p.evaluate(() => {
      window.stock = 'GAMMA';
      window.dispatchEvent(new Event('online'));
    });
    await ink('GAMMA');
    for (const name of [
      /Conviction Beats/,
      /Fundamentals/,
      /Portfolio Earnings/,
      /My Watchlist/,
      /Conviction Analytics/,
    ])
      await select(name);
    await ink('GAMMA');
    assert.deepEqual(errors, []);
    const calls = await p.evaluate(() => window.calls);
    assert.equal(calls.filter(([s]) => s.includes('/bench')).length, 4);
    assert.equal(calls.filter(([, method]) => method !== 'GET').length, 0);
    console.log('Passed watchlist tab switching, back navigation, failure and reconnection');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
