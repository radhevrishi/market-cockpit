// Isolated UI test. All requests, including alert writes, stay in the fixture.
const { chromium } = require('playwright-core');
const esbuild = require('esbuild');
const assert = require('node:assert/strict');

async function run() {
  const bundle = await esbuild.build({
    write: false,
    bundle: true,
    jsx: 'automatic',
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
 import {createRoot} from 'react-dom/client';
 import MarketContext from './src/components/command-center/MarketContext';
 import TradePlanRow from './src/components/command-center/TradePlanRow';
 import EntryPlan from './src/components/results/EntryPlan';
 import {useReview} from './src/components/command-center/useReview';
 import {snapshotBreadth} from './src/lib/command-center/market-context';
 const at='2026-06-15T13:00:00Z', d=at.slice(0,10);
 const rows=new Map([['M&M',{scanAt:d,scanPx:100,px:100,ema200:120,sma50:90,sma200:94}],['ACE',{scanAt:d,scanPx:250,px:250,ema200:200}]]);
 function App(){
  const review=useReview('IN');
  return <>
   <MarketContext market="IN" rows={rows} breadth={snapshotBreadth([...rows.values()])} builtAt={at}
    held={review.heldSymbols} bookAt={review.bookAt} bookError={review.bookError}
    reviews={{'IN:M&M':{check:{next:d,at,risk:'Check margins'}}}}/>
   <TradePlanRow m="IN" t="M&M" source={at} plan={{entry:100,stop:95,target:115,riskPct:5,sizePct:20}}/>
   <EntryPlan m="IN" t="M&M"/>
  </>;
 }
 window.goodBook=false;
 createRoot(document.querySelector('main')).render(<App/>);
 `,
    },
    plugins: [
      {
        name: 'fixture',
        setup(b) {
          b.onResolve({ filter: /useBookWatchlistSync$/ }, ({ path }) => ({ path, namespace: 'book' }));
          b.onLoad({ filter: /.*/, namespace: 'book' }, () => ({
            contents:
              "export const readBook=async()=>window.goodBook?{ok:true,items:[{t:'M&M'},{t:'ACE'},{t:'MISSING'}]}:{ok:false,reason:'Cannot read holdings'}",
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  });
  try {
    for (const width of [390, 768, 1366]) {
      const p = await browser.newPage({
        viewport: { width, height: 950 },
        colorScheme: width === 768 ? 'dark' : 'light',
      });
      p.setDefaultTimeout(20000);
      const errors = [],
        posted = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('console', (m) => {
        if (['warning', 'error'].includes(m.type())) errors.push(m.text());
      });
      let triggers = 0,
        entries = 0;
      const at = '2026-06-15T13:00:00Z',
        d = at.slice(0, 10);
      await p.clock.setFixedTime(new Date(at));
      await p.route('**/*', (r) => {
        const url = new URL(r.request().url());
        if (url.pathname === '/') return r.fulfill({ contentType: 'text/html', body: '<main></main>' });
        if (url.pathname.endsWith('leadership-risk'))
          return r.fulfill({
            json: {
              ok: true,
              market: 'IN',
              regime: { label: 'Bull' },
              breadth: { n: 400, a50: 44, a200: 39 },
              builtAt: at,
              snapshotAt: at,
              benches: [{ name: 'Nifty 500', close: 25000, last: d, ret: { d1: 1.2 } }],
            },
          });
        if (url.pathname.endsWith('entry-timing')) {
          const t = ++entries === 1 ? 'OTHER' : 'M&M';
          return r.fulfill({
            json: {
              ok: true,
              market: 'IN',
              rows: [
                {
                  t,
                  plan: {
                    market: 'IN',
                    t,
                    px: 105,
                    head: 'New result',
                    label: 'First',
                    step: 'FIRST',
                    open: true,
                    down: false,
                    left: 5,
                    pxOn: d,
                    date: d,
                    levels: { atr: 5, first: 105, pull: 100, floor: 95, high: 106, b: 98, d },
                    path: {},
                    words: {},
                  },
                },
              ],
            },
          });
        }
        if (url.pathname.endsWith('price-alerts')) {
          if (r.request().method() === 'POST') {
            posted.push(r.request().postDataJSON().alert.conditions[0].type);
            return r.fulfill({ json: { ok: posted.length !== 2, error: 'Stop rejected' } });
          }
          triggers++;
          return r.fulfill({
            json: {
              ok: true,
              events: [
                { id: 1, ticker: 'M&M', market: 'IN', condition: 'Crossed 110', firedAt: at },
                { id: 2, ticker: 'ACME', market: 'US', condition: 'Wrong market', firedAt: at },
              ],
            },
          });
        }
        errors.push(url.pathname);
        return r.abort();
      });
      await p.goto('https://fixture.invalid/');
      await p.addScriptTag({ content: bundle.outputFiles[0].text });
      await p.getByText('Book unavailable').waitFor();
      await p.getByText('Today · Bull', { exact: false }).waitFor();
      assert.equal(triggers, 0);
      await p.locator('[aria-controls=mc-dash-details]').press('Enter');
      await p.getByText('Crossed 110', { exact: false }).waitFor();
      await p.evaluate(() => {
        window.goodBook = true;
      });
      await p.getByText('Retry book').click();
      await p.getByText('3 held · 1 unmeasured').waitFor();
      const dashboard = await p.locator('.mc-dashboard').innerText();
      assert.match(dashboard, /1\/2 at or below 200 EMA/);
      assert.match(dashboard, /Nifty 500 25,000 \+1.2%/);
      assert.match(dashboard, /Check margins/);
      assert.doesNotMatch(dashboard, /Wrong market/);
      await p.getByText('Retry', { exact: true }).click();
      await p.getByText('2R target').waitFor();
      assert.match(await p.getByLabel('Risk and reward scenario').innerText(), /₹110/);
      await p.locator('.mc-cc-plan button').click();
      await p.getByText(/Entry saved Stop failed/).waitFor();
      await p.getByText('Retry failed alerts').click();
      await p.getByText('Alerts saved').waitFor();
      assert.deepEqual(posted, ['price_cross_up', 'price_cross_down', 'price_cross_down']);
      assert.equal(await p.getByText('Alerts saved').isDisabled(), true);
      assert.equal(triggers, 1);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      assert.deepEqual(errors, []);
      if (process.env.MC_SCREENSHOTS)
        await p.screenshot({
          fullPage: true,
          path: process.env.MC_SCREENSHOTS + '/dashboard' + width + '.png',
        });
      console.log('Passed dashboard, entry and alert recovery', width);
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
