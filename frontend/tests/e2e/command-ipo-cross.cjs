// Run from frontend with esbuild, playwright-core and Chromium. The real
// Command Center runs with a fixed session, isolated storage and no network.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');

const session = '2026-06-15';
const stamp = session + 'T22:00:00Z';
const screen = 'ipo-vwap-cross';

function fixture(market) {
  const india = market === 'IN';
  const latest = india ? 'M&M' : 'USNEW';
  const prior = india ? 'INDIA2' : 'USA2';
  const subEma = india ? 'INDIA3' : 'USA3';
  const noEma = india ? 'INDIA4' : 'USA4';
  const hit = {
    anchor: '2024-06-03', previous: '2026-06-11', day: '2026-06-12',
    previousClose: 99, previousVwap: 100, close: 109, vwap: 101,
    lastClose: 96, lastVwap: 100, crossings: 1, source: 'Yahoo daily',
  };
  const entry = (t, record, ema200 = 80) => ({
    t, n: t + ' Instruments', sec: 'Manufacturing', ind: 'Components',
    px: record?.hit?.lastClose ?? 132, chg: 1, ema50: 95, ema200, ipoCross: record,
    pxAt: session, scanAt: session, scanPx: record?.hit?.lastClose ?? 132,
    revQYoY: 10, rsR: 52, twSt: 2,
  });
  const checked = { session, state: 'checked' };
  const rows = [
    entry('ALREADY', checked), // Still above, but did not cross in the window.
    entry(prior, { ...checked, hit }),
    entry('STALE', { ...checked, session: '2026-06-12', hit }),
    entry('PENDING', undefined),
    entry('TRUNCATED', { session, state: 'noAnchor' }),
    entry('GAP', { session, state: 'incomplete' }),
    entry('EXPIRED', { ...checked, hit: { ...hit, day: '2026-05-15', previous: '2026-05-14' } }),
    entry(noEma, { ...checked, hit: {
      ...hit, day: '2026-06-11', previous: '2026-06-10', lastClose: 100, lastVwap: 100,
    } }, null),
    entry(subEma, { ...checked, hit: {
      ...hit, day: '2026-06-10', previous: '2026-06-09', lastClose: 103, lastVwap: 100,
    } }, 140),
    entry(latest, { ...checked, hit: {
      ...hit, day: session, previous: '2026-06-12', previousClose: 100, previousVwap: 100,
      close: 110, vwap: 102, lastClose: 110, lastVwap: 102, crossings: 2,
    } }),
  ];
  return { latest, prior, subEma, noEma, rows };
}

async function run() {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import CommandCenter from './src/components/command-center/CommandCenter';
      createRoot(document.querySelector('main')).render(<CommandCenter/>);` },
    bundle: true, jsx: 'automatic', write: false, platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    plugins: [{ name: 'navigation', setup(builder) {
      builder.onResolve({filter:/^next\/navigation$/}, () => ({ path: 'nav', namespace: 'mock' }));
      builder.onLoad({filter:/.*/, namespace:'mock'}, () => ({
        contents: 'export const useSearchParams=()=>new URLSearchParams(location.search),usePathname=()=>location.pathname,useRouter=()=>({});',
      }));
    } }],
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    for (const [market, width] of [['IN',390], ['US',768], ['IN',1366]]) {
      const page = await browser.newPage({ viewport: { width, height: 980 }, colorScheme:width===768?'dark':'light' });
      page.setDefaultTimeout(15000);
      await page.clock.setFixedTime(new Date(stamp));
      const errors = [], requests = [];
      let scenario = 'mixed';
      const {latest, prior, subEma, noEma} = fixture(market);
      const all = [latest,prior,noEma,subEma];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
      await page.route('**/*', async route => {
        const req = route.request(), u = new URL(req.url());
        if (req.isNavigationRequest()) return route.fulfill({
          contentType:'text/html',
          body:'<meta charset=utf-8><style>body{margin:0;font:14px Arial;--mc-bg-1:#eff4fa;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77}*{box-sizing:border-box}</style><small>Controlled IPO VWAP example · synthetic data</small><main/>',
        });
        const path = u.pathname;
        const m = u.searchParams.get('market') === 'US' ? 'US' : 'IN';
        requests.push(path);
        const { rows } = fixture(m);
        const json = (body) => route.fulfill({ json: body });
        if (path.endsWith('/stock-screener')) {
          if (scenario !== 'mixed') {
            for (const r of rows) {
              r.ipoCross = scenario === 'pending' ? undefined : {
                session: scenario === 'stale' ? '2026-06-12' : session, state: 'checked',
              };
            }
          }
          return json({ok:true,market:m,rows,builtAt:stamp});
        }
        if (path.endsWith('/results-trend')) {
          const values = rows.map(r => [r.t,r.px,r.ema200]);
          values.push(['OUTSIDE',140,100]); // The trend feed must never expand the stock universe.
          return json({market:m,at:stamp,rows:values});
        }
        // Unrelated services are intentionally offline. No request reaches a real account.
        return json({ok:false, error:'Unavailable in fixture'});
      });
      const panel = page.getByRole('region',{name:'IPO VWAP crossovers'});
      const list = page.getByRole('listbox',{name:'Screen results'});
      const symbols = list.locator('tr[data-i] .rt-name b').first();
      const names = async expected => {
        await page.waitForFunction(n => document.querySelectorAll('.mc-cc-list tr[data-i]').length === n, expected.length);
        const actual = await list.locator('tr[data-i]').evaluateAll(rs => rs.map(r => r.querySelector('.rt-name b').textContent));
        assert.deepEqual(actual, expected);
        if (expected.length) {
          const labels = await list.locator('td.rt-name').allTextContents();
          assert.doesNotMatch(labels.join(' '),/below 200d|no 200d yet|stretched/i);
        }
      };
      try {
        await page.goto('https://fixture.test/command-center?market='+market+'&screen='+screen);
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        await panel.waitFor();
        await symbols.waitFor();
        const gate = page.getByRole('checkbox',{name:/Above 200 EMA/i});
        const control = name => panel.getByRole('button',{name});
        const noGate = async () => {
          assert.equal(await gate.count(),0);
          assert.equal(await page.getByRole('checkbox',{name:/Above both 50.200 EMA/i}).count(),0);
        };
        await noGate();
        assert.match(await panel.innerText(),/2026-05-17.*2026-06-15/);
        assert.match(await panel.innerText(),/5 of 10 stocks checked/);
        assert.match(await panel.innerText(),/4 of 4 crosses shown/);
        assert.match(await panel.innerText(),/Still above 2/);
        assert.equal(await control(/All crosses/).getAttribute('aria-pressed'),'true');
        await names(all);
        assert.match(await page.locator('.sf-current').innerText(),/IPO VWAP/);
        assert.match(await list.innerText(),/110/);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
        assert.equal(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1),true);
        if (process.env.MC_SCREENSHOTS) await page.screenshot({path:process.env.MC_SCREENSHOTS+'/ipo-'+width+'.png'});
        const evidence = page.getByRole('region',{name:'IPO VWAP evidence'});
        assert.equal(await evidence.isVisible(),true,'Selecting the row reveals proof without extra fetches or opening details');
        await evidence.waitFor();
        assert.match(await evidence.innerText(),/102/);
        assert.match(await evidence.innerText(),market==='IN'?/₹/:/\$/);
        await evidence.getByText('Check both closes').press('Enter');
        assert.equal(await evidence.locator('tbody tr').count(),2);
        assert.equal(await evidence.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
        assert.match(await evidence.innerText(),/2024-06-03/);
        if (process.env.MC_SCREENSHOTS) await evidence.screenshot({path:process.env.MC_SCREENSHOTS+'/proof-'+width+'.png'});
        await list.press('ArrowDown');
        await list.locator('tr[aria-selected="true"]').filter({hasText:prior}).waitFor();
        await evidence.getByText('Check both closes').press('Enter');
        assert.equal(await evidence.locator('tbody tr').count(),3);
        assert.match(await evidence.innerText(),/2026-06-11/);
        assert.match(await evidence.innerText(),/2026-06-12/);
        assert.match(await evidence.innerText(),/-4.00%/);
        await panel.getByText('Method and coverage',{exact:false}).first().press('Enter');
        const coverage = await panel.locator('details[open]').innerText();
        assert.match(coverage,/1 pending/);
        assert.match(coverage,/1 without a verified listing anchor/);
        assert.match(coverage,/2 incomplete history/);
        assert.match(coverage,/1 stale/);
        await panel.locator('details[open] summary').first().press('Enter');
        const sort = list.locator('th').filter({hasText:'vs VWAP'});
        await sort.click();
        await names([latest,subEma,noEma,prior]);
        await sort.click();
        await names([prior,noEma,subEma,latest]);
        await control(/Still above/).click();
        await names([latest,subEma]);
        await control(/Back at or below/).click();
        await names([prior,noEma]);
        assert.match(await list.innerText(),/On line/);
        await control(/All crosses/).click();
        await names(all);
        const search = page.getByLabel('Find symbol, company or industry');
        await search.fill(latest);
        await names([latest]);
        await search.fill('OUTSIDE');
        await names([]);
        await control(/Show all 4 crosses/).click();
        await names(all);
        assert.equal(await search.inputValue(),'');
        await noGate();
        // Going to a different screen restores its own above-EMA preference.
        await page.getByRole('group',{name:'Often used screens'}).getByRole('button',{name:/RS Leaders/}).click();
        await gate.waitFor();
        assert.equal(await gate.isChecked(),true);
        await page.locator('.sf-current').click();
        const finder = page.getByRole('dialog',{name:'Screens'});
        await finder.getByRole('searchbox').fill('IPO VWAP');
        await finder.locator('.sf-item button:first-child').filter({hasText:/IPO VWAP/}).first().press('Enter');
        await finder.waitFor({state:'hidden'});
        await noGate();
        await names(all);
        const nextMarket = market==='IN'?'US':'IN';
        await page.getByRole('group',{name:'Market',exact:true}).getByRole('button').nth(nextMarket==='US'?0:1).click();
        const next = fixture(nextMarket);
        await list.locator('tr[data-i]').filter({hasText:next.latest}).waitFor();
        await names([next.latest,next.prior,next.noEma,next.subEma]);
        await noGate();
        assert.equal(requests.filter(path=>path.endsWith('/stock-screener')).length<=3,true);
        // Recomputing cannot retain an old match or conflate no coverage with no crosses.
        if (width === 1366) {
          for (const [state, expected] of [
            ['pending', /Waiting for the daily history scan/],
            ['stale', /No verified listing histories/],
            ['none', /No upward crosses/],
            ['mixed', /4 of 4 crosses shown/],
          ]) {
            scenario = state;
            await control(/Refresh scan/).click();
            await panel.getByText(expected).waitFor();
            if (state === 'mixed') {
              await names([next.latest,next.prior,next.noEma,next.subEma]);
            } else {
              await names([]);
              await evidence.waitFor({state:'hidden'});
            }
          }
        }
        assert(!requests.some(path=>path.includes('/chart/OUTSIDE')));
        assert.deepEqual(errors,[]);
        console.log('Passed',market,width,'crossovers, no EMA restriction, state filters, coverage, search, market switch and keyboard');
      } catch (e) {
        console.error(errors.slice(0,4), (await page.locator('body').innerText()).slice(0,1400));
        if (process.env.MC_SCREENSHOTS) await page.screenshot({path:process.env.MC_SCREENSHOTS+'/ipo-failed-'+width+'.png'});
        throw e;
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1});
