// Run from frontend with esbuild, playwright-core and Chromium. The real
// Command Center runs with a fixed session, isolated storage and no network.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');

const session = '2026-06-15';
// June 16 in India and June 15 in New York. The completed session is June 15 for both.
const stamp = session + 'T22:00:00Z';
const from = market => market === 'IN' ? '2026-05-18' : '2026-05-17';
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
    lastClose: 102, lastVwap: 100, crossings: 1, source: 'Yahoo daily',
  };
  const entry = (t, record, ema200 = 80) => ({
    t, n: t + ' Instruments', sec: 'Manufacturing', ind: 'Components',
    px: record?.hit?.lastClose ?? 132, chg: 1, ema50: 95, ema200, ipoCross: record,
    pxAt: session, scanAt: session, scanPx: record?.hit?.lastClose ?? 132,
    revQYoY: 10, rsR: 52, twSt: 2,
  });
  const checked = { session, state: 'checked' };
  const rows = [
    entry('ALREADY', {...checked,priorReclaim:'2026-02-20'}), // Still above, but did not cross in the window.
    entry('ALWAYSUP', { ...checked, hit: { ...hit, previousClose: 101 } }),
    entry('LOST', { ...checked, hit: { ...hit, lastClose: 96 } }),
    entry('ONLINE', { ...checked, hit: { ...hit, lastClose: 100 } }),
    entry(prior, { ...checked, hit }),
    entry('STALE', { ...checked, session: '2026-06-12', hit }),
    entry('PENDING', undefined),
    entry('TRUNCATED', { session, state: 'noAnchor', reason:'truncated' }),
    entry('GAP', { session, state: 'incomplete' }),
    entry('EXPIRED', { ...checked, hit: { ...hit, day: '2026-05-15', previous: '2026-05-14' } }),
    entry(noEma, { ...checked, hit: {
      ...hit, day: '2026-06-11', previous: '2026-06-10', lastClose: 101, lastVwap: 100,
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
    outdir: 'test-output', bundle: true, jsx: 'automatic', write: false, platform: 'browser',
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
      const panel = page.getByRole('region',{name:/IPO VWAP (?:reclaims|crossovers)/});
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
        await page.goto('https://fixture.test/command-center?market='+market+'&screen='+(width===390?'in-ipo-winners':width===768?'ss:in-ipo-winners':screen)+'&symbol=ALREADY');
        // An explicit IPO link wins even when the last screen only showed futures.
        if (width === 768) await page.evaluate(() => localStorage.setItem('mc:command-center:v1',
          JSON.stringify({v:3,market:'US',screen:'commodities'})));
        await page.addStyleTag({ content: bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text || '' });
        await page.addScriptTag({ content: bundle.outputFiles.find(f=>f.path.endsWith('.js')).text });
        await panel.waitFor();
        await symbols.waitFor();
        await page.getByLabel('Excluded IPO stock').getByText('ALREADY excluded').waitFor();
        assert.match(await page.getByLabel('Excluded IPO stock').innerText(),/2026-02-20 predates/);
        const gate = page.getByRole('checkbox',{name:/^Above 200 EMA$/i});
        const control = name => panel.getByRole('button',{name});
        const checkWindow = async currentMarket => {
          const content = await panel.innerText();
          assert(content.includes('IPO VWAP reclaims · '+currentMarket),content);
          assert(content.includes(from(currentMarket)) && content.includes(session),content);
          assert.match(content,/7 of 13 stocks checked/);
          assert.match(content,/4 of 4 reclaims shown/);
          assert.equal(await control(/All crosses|Still above|Back at or below/).count(),0);
          assert.match(await list.innerText(),/Reclaim date/i);
          const firstRow = await list.locator('tr[data-i]').first().innerText();
          assert(firstRow.includes(currentMarket==='IN'?'Yesterday':'Today'),firstRow);
          assert(firstRow.includes(currentMarket==='IN'?'₹102.00':'$102.00'),firstRow);
          assert(firstRow.includes('+7.84%'),firstRow);
          const distance = list.locator('th').filter({hasText:'vs VWAP'});
          assert(await distance.evaluate(el => el.getBoundingClientRect().right <= el.closest('.mc-cc-list').getBoundingClientRect().right + 1));
        };
        const noGate = async () => {
          assert.equal(await gate.count(),0);
          assert.equal(await page.getByRole('checkbox',{name:/Above both 50.200 EMA/i}).count(),0);
        };
        await noGate();
        await checkWindow(market);
        await names(all);
        assert.match(await page.locator('.sf-current').innerText(),/IPO VWAP Winners · 30 days/);
        assert.match(await list.innerText(),/110/);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
        assert.equal(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1),true);
        if (process.env.MC_SCREENSHOTS) await page.screenshot({path:process.env.MC_SCREENSHOTS+'/ipo-'+width+'.png'});
        const summary = page.locator('[aria-label="Company decision summary"]');
        assert.ok((await summary.innerText()).includes(latest));
        await summary.getByLabel('Next company in filtered list').click();
        await list.locator('tr[aria-selected="true"]').filter({hasText:all[1]}).waitFor();
        await summary.getByLabel('Previous company in filtered list').click();
        await list.locator('tr[aria-selected="true"]').filter({hasText:latest}).waitFor();
        const evidence = page.getByRole('region',{name:'IPO VWAP evidence'});
        assert.equal(await evidence.isVisible(),true,'Selecting the row reveals proof without extra fetches or opening details');
        await evidence.waitFor();
        const { rows } = fixture(market);
        for (const ticker of all) {
          if (ticker !== latest) await list.press('ArrowDown');
          await list.locator('tr[aria-selected="true"]').filter({hasText:ticker}).waitFor();
          const hit = rows.find(row=>row.t===ticker).ipoCross.hit;
          assert((await evidence.innerText()).includes(ticker+' · Crossed above IPO VWAP on '+hit.day));
          assert.match(await evidence.innerText(),market==='IN'?/₹/:/\$/);
          await evidence.getByText('Check both closes').press('Enter');
          const proof = await evidence.locator('tbody tr').evaluateAll(rs => rs.map(row => {
            const [day,close,vwap] = Array.from(row.cells,cell=>cell.innerText);
            return [day,Number(close.slice(1)),Number(vwap.slice(1))];
          }));
          const expected = [[hit.previous,hit.previousClose,hit.previousVwap],[hit.day,hit.close,hit.vwap]];
          if (hit.day !== session) expected.push([session,hit.lastClose,hit.lastVwap]);
          assert.deepEqual(proof,expected);
          assert(proof[0][1] <= proof[0][2],ticker+' had already reclaimed');
          assert(proof[1][1] > proof[1][2],ticker+' did not reclaim');
          assert(proof.at(-1)[1] > proof.at(-1)[2],ticker+' lost its reclaim');
          assert.equal(await evidence.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
          assert.match(await evidence.innerText(),/2024-06-03/);
          if (ticker===latest && process.env.MC_SCREENSHOTS) await evidence.screenshot({path:process.env.MC_SCREENSHOTS+'/proof-'+width+'.png'});
        }
        await panel.getByText('Method and coverage',{exact:false}).first().press('Enter');
        const coverage = await panel.locator('details[open]').innerText();
        assert.match(coverage,/1 pending/);
        assert.match(coverage,/1 without a verified listing anchor/);
        assert.match(coverage,/3 incomplete history/);
        assert.match(coverage,/1 stale/);
        const lookup = panel.getByLabel('Check IPO coverage');
        await lookup.fill('truncated');
        assert.match(await panel.locator('output').innerText(),/Missing listing history/);
        const downloading = page.waitForEvent('download');
        await panel.getByRole('button',{name:'Download coverage CSV'}).click();
        const download = await downloading;
        const csv = require('node:fs').readFileSync(await download.path(),'utf8');
        assert.equal(csv.trim().split('\n').length,14);
        assert.ok(csv.includes(market+',TRUNCATED,') && csv.includes('Missing listing history') && csv.includes('Active reclaim'));
        await lookup.fill('unknown');
        assert.match(await panel.locator('output').innerText(),/Outside this Command Center list/);
        await panel.locator('details[open] summary').first().press('Enter');
        const sort = list.locator('th').filter({hasText:'vs VWAP'});
        await sort.click();
        await names([latest,subEma,prior,noEma]);
        await sort.click();
        await names([noEma,prior,subEma,latest]);
        await list.locator('th').filter({hasText:'Reclaim date'}).click();
        await names(all);
        const search = page.getByLabel('Find symbol, company or industry');
        await search.fill(latest);
        await names([latest]);
        await search.fill('ALREADY');
        await names([]);
        await evidence.waitFor({state:'hidden'});
        await search.fill('OUTSIDE');
        await names([]);
        await control(/Show all 4 reclaims/).click();
        await names(all);
        assert.equal(await search.inputValue(),'');
        await noGate();
        // Going to a different screen restores its own above-EMA preference.
        await page.getByRole('group',{name:'Often used screens'}).getByRole('button',{name:/RS Leaders/}).click();
        await gate.waitFor();
        assert.equal(await gate.isChecked(),true);
        await page.locator('.sf-current').click();
        const finder = page.getByRole('dialog',{name:'Screens'});
        await finder.getByRole('searchbox').fill('IPO winners');
        await finder.locator('.sf-item button:first-child').filter({hasText:/IPO VWAP/}).first().press('Enter');
        await finder.waitFor({state:'hidden'});
        await noGate();
        await names(all);
        // The separate IPO Leaders screen must also navigate to the active-reclaims list.
        await page.locator('.sf-current').click();
        await finder.getByRole('searchbox').fill('IPO Leaders');
        await finder.locator('.sf-item button:first-child').filter({hasText:/IPO Leaders/}).first().press('Enter');
        await panel.waitFor({state:'hidden'});
        await page.getByRole('button',{name:'View IPO VWAP Winners · 30 days'}).click();
        await names(all);
        await checkWindow(market);
        const nextMarket = market==='IN'?'US':'IN';
        await page.getByRole('group',{name:'Market',exact:true}).getByRole('button').nth(nextMarket==='US'?0:1).click();
        const next = fixture(nextMarket);
        await list.locator('tr[data-i]').filter({hasText:next.latest}).waitFor();
        await names([next.latest,next.prior,next.noEma,next.subEma]);
        await noGate();
        await checkWindow(nextMarket);
        assert.equal(requests.filter(path=>path.endsWith('/stock-screener')).length<=3,true);
        // Recomputing cannot retain an old match or conflate no coverage with no crosses.
        if (width === 1366) {
          for (const [state, expected] of [
            ['pending', /Waiting for the daily history scan/],
            ['stale', /No verified listing histories/],
            ['none', /No active reclaims among the stocks checked/],
            ['mixed', /4 of 4 reclaims shown/],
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
        // A stock link from elsewhere must not silently open the first IPO winner.
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mc:command-center:v1')).screen),screen);
        await page.goto('https://fixture.test/command-center?market='+market+'&symbol=ALREADY');
        await page.addStyleTag({ content: bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text || '' });
        await page.addScriptTag({ content: bundle.outputFiles.find(f=>f.path.endsWith('.js')).text });
        await page.getByLabel('ALREADY chart fundamentals').waitFor();
        await gate.waitFor();
        assert.equal(await panel.count(),0);
        assert.deepEqual(errors,[]);
        console.log('Passed',market,width,'active reclaims only, local date window, no EMA restriction, coverage, search, market switch and keyboard');
      } catch (e) {
        console.error(errors.slice(0,4), (await page.locator('body').innerText()).slice(0,1400));
        if (process.env.MC_SCREENSHOTS) await page.screenshot({path:process.env.MC_SCREENSHOTS+'/ipo-failed-'+width+'.png'});
        throw e;
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1});
