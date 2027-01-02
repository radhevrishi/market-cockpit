// Run from frontend with esbuild, playwright-core and Chromium. Synthetic data only.
const assert = require('node:assert/strict');
const { build } = require('esbuild');
const { chromium } = require('playwright-core');

async function run() {
  const bundle = await build({
    bundle: true, jsx: 'automatic', write: false, outdir: 'out', platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {dailyShortlist} from './src/lib/daily-shortlist';
      import DailyShortlist from './src/app/(dashboard)/_home/DailyShortlist';

      const root = createRoot(document.querySelector('main'));
      const date = '2026-12-30';
      const row = (market, ticker, score, url) => ({
        key: market+':'+ticker, market, ticker, score, list:'READY', held:false, vetoes:[], warnings:[],
        company:'Industrial Equipment and Engineering Research Company Limited',
        evidence:[
          {family:'GUIDANCE', points:24, tool:'Guidance', date, url, href:'/guidance-upgrades',
            line:'Verified guidance raise in sales (multibagger chance 87%)'},
          {family:'MOMENTUM', points:10, tool:'Trend', date, line:'Relative strength above 80'}
        ]
      });
      const rows = [
        row('IN','M&M',90,'https://example.test/filing'),
        row('US','ABC.B',80,'http://example.test/unsafe'),
        row('IN','SAMPLE',70,'https://user@example.test/unsafe'),
        row('IN','PLEDGED',99,null)
      ];
      window.show = (mode) => {
        const snapshot = {
          rows:mode==='empty' ? [] : rows,
          at:mode==='stale' ? '2026-12-18T10:00:00Z' : date+'T22:00:00Z',
          sources:[{label:'Prices',state:'ok'}]
        };
        const tech = new Map(rows.map(r=>[r.key,{
          px:101, ema21:100, plg:r.ticker==='PLEDGED' ? 3 : 0,
          ...(r.market==='IN' ? {pe:20,fcfmT:-2.5} : {})
        }]));
        const result = dailyShortlist(snapshot, {
          now:new Date(date+'T22:30:00Z'), scope:mode==='US' ? 'US' : 'BOTH',
          held:mode==='loading' ? null : new Set(), unavailable:mode==='offline',
          tech:mode==='partial' ? new Map() : tech, latest:new Map(),
          calls:new Map([['M&M',['Demand']]]), partial:false
        });
        root.render(<DailyShortlist result={result}/>);
      };
    ` },
  });

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    for (const width of [320, 390, 768, 1366]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(5000);
      const errors = [], requests = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route => { requests.push(route.request().method()); return route.abort(); });
      await page.setContent('<style>*{box-sizing:border-box}body{margin:0;padding:16px;font:14px Arial}</style><main></main>');
      await page.addStyleTag({ path: 'src/styles/design-system.css' });
      await page.addStyleTag({ content: bundle.outputFiles.find(f => f.path.endsWith('.css')).text });
      await page.addScriptTag({ content: bundle.outputFiles.find(f => f.path.endsWith('.js')).text });

      const main = page.locator('main');
      const cards = main.getByRole('article');
      const fits = async () => assert.ok(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Overflow at '+width);
      async function show(mode, expected, count) {
        await page.evaluate(m => window.show(m), mode);
        await main.getByText(expected).first().waitFor();
        assert.equal(await cards.count(), count, mode);
        assert.doesNotMatch(await main.innerText(), /undefined|Invalid Date|NaN/);
        await fits();
      }
      await show('ready', '4 screened · 3 qualified · 3 shown', 3);
      assert.doesNotMatch(await main.innerText(), /PLEDGED|multibagger chance/);
      const india = cards.filter({ hasText: 'M&M' });
      assert.equal(await india.getByRole('link', { name: /M&M/ }).getAttribute('href'), '/command-center?market=IN&symbol=M%26M');
      assert.match(await india.innerText(), /P\/E 20\.0×.*FCF margin -2\.5%/);
      assert.match(await india.innerText(), /Negative trailing free cash flow/);
      await main.locator('summary').filter({ hasText: 'Why these ideas' }).press('Enter');
      await main.getByText(/Up to three unowned/).waitFor();
      for (const card of await cards.all()) await card.locator('summary').press('Space');
      await india.getByText(/38\.0% a year/).waitFor();
      await india.getByText(/Also in call streams.*Demand/).waitFor();
      assert.equal(await main.locator('a[target="_blank"]').getAttribute('href'), 'https://example.test/filing');
      await fits();

      await show('US', '1 screened · 1 qualified · 1 shown', 1);
      assert.match(await cards.innerText(), /ABC\.B/);
      assert.match(await cards.innerText(), /P\/E unavailable.*FCF margin unavailable/);
      assert.doesNotMatch(await cards.textContent(), /5× in five years/);
      await show('loading', 'Checking holdings', 0);
      await show('offline', 'Shortlist unavailable', 0);
      await show('stale', 'Waiting for a newer ranking', 0);
      await show('partial', 'No confirmed ideas', 0);
      await show('empty', 'No new opportunity', 0);
      await show('ready', '4 screened · 3 qualified · 3 shown', 3);
      assert.deepEqual(errors, []);
      assert.deepEqual(requests, []);
      await page.close();
      console.log(width, 'passed shortlist, evidence, keyboard, scope, financials, gaps and recovery');
    }
  } finally { await browser.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
