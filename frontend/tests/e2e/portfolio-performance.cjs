// From frontend run node tests/e2e/portfolio-performance.cjs with esbuild, playwright-core and Chromium.
// The only browser origin is an intercepted fixture. Every mutation is rejected.
const assert = require('node:assert/strict'),
  es = require('esbuild'),
  { chromium } = require('playwright-core');
const F = process.cwd();
const src = `import React from 'react';import {createRoot} from 'react-dom/client';import Page from '@/app/(dashboard)/portfolio/page';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';let client=new QueryClient({defaultOptions:{queries:{retry:false}}});createRoot(document.querySelector('main')).render(<QueryClientProvider client={client}><Page/></QueryClientProvider>)`;
const mocks = {
  'next/navigation': `import {useState,useEffect} from 'react';let r=history.pushState.bind(history);history.pushState=(...a)=>{r(...a);window.dispatchEvent(new Event('n'))};export function useSearchParams(){const [q,s]=useState(location.search);useEffect(()=>{window.addEventListener('n',()=>s(location.search))},[]);return new URLSearchParams(q)}`,
  'next/dynamic': 'export default ()=>()=>null',
  '@/components/useAskScope': 'export const useAskScope=()=>{}',
  '@/lib/engines': 'export const openPassport=()=>{}',
  '@/lib/config': 'export const CHAT_ID="FIXTURE",BOT_SECRET="FIXTURE"',
  '@/components/conviction/Transformations':
    'export function useTrendGate(){return {stage:{enabled:false},enabled:false,pass:()=>true}};export const TrendControl=()=>null',
};
(async () => {
  const build = await es.build({
    stdin: { contents: src, resolveDir: F, loader: 'tsx' },
    bundle: true,
    jsx: 'automatic',
    write: false,
    alias: { '@': F + '/src' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    outfile: 'main.js',
    plugins: [
      {
        name: 'mocks',
        setup(b) {
          b.onResolve({ filter: /.*/ }, ({ path }) => (path in mocks ? { path, namespace: 'm' } : null));
          b.onLoad({ filter: /.*/, namespace: 'm' }, ({ path }) => ({
            contents: mocks[path],
            loader: 'tsx',
            resolveDir: F,
          }));
        },
      },
    ],
  });

  const executablePath =
    process.env.CHROMIUM_PATH ||
    (require('node:fs').existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  try {
    for (const [w, n] of [
      [1366, 3],
      [390, 3],
      [768, 3],
      [390, 1],
      [1366, 1200],
    ]) {
      const p = await browser.newPage({ viewport: { width: w, height: 1024 } });
      p.setDefaultTimeout(45000);
      const errors = [],
        writes = [];
      p.on('pageerror', (e) => errors.push(e.message));
      const holdings = Array.from({ length: n }, (_, i) => ({
        symbol: i === 0 ? 'ABC' : i === 1 ? 'M&M' : 'CO' + i,
        entryPrice: 100,
        quantity: 1,
        addedAt: '2026-01-02T00:00:00Z',
        weight: 0,
      }));
      const checked = '2026-01-02T10:15:00Z';
      const stocks = holdings.map(({ symbol: ticker }, i) => ({
        ticker,
        sector: 'Energy',
        price: n === 1 || i === 2 ? 0 : i === 0 ? 90 : 100,
        company: ticker,
        marketCap: 1500000,
        indexGroup: 'Mid',
        priceSource: 'Fixture NSE',
        quoteTime: checked,
        ...(i === 0 ? { previousClose: 100 } : {}),
      }));
      const compare = {
        checked,
        date: '2026-01-02',
        builtAt: checked,
        daily: [1, 2].map((returnPct) => ({ returnPct, from: '2026-01-01', to: '2026-01-02' })),
        positions:
          n !== 1
            ? [
                {
                  symbol: 'ABC',
                  qty: 1,
                  cost: 100,
                  value: 90,
                  lots: [{ t: Date.parse('2025-01-02T00:00:00Z'), cost: 100, indices: [110, 105] }],
                },
              ]
            : [],
      };
      await p.route('**/*', (r) => {
        const req = r.request(),
          path = new URL(req.url()).pathname;
        if (req.method() !== 'GET') {
          writes.push(path);
          return r.fulfill({ status: 409, json: {} });
        }
        if (path === '/')
          return r.fulfill({
            contentType: 'text/html',
            body: '<meta charset=utf-8><style>body{font:14px Arial;--mc-text-0:#111;--mc-text-2:#333}*{box-sizing:border-box}</style><main></main>',
          });
        let json = { rows: [], stocks: [] };
        if (path === '/api/portfolio') json = { version: 1, exists: true, holdings };
        if (path === '/api/market/quotes') json = { stocks };
        if (path === '/api/v1/portfolio/comparisons') json = compare;
        if (path.endsWith('intelligence')) json = { signals: [] };
        if (path.endsWith('company-library')) json = { items: [], at: checked };
        return r.fulfill({ json });
      });
      await p.goto('https://fixture.test/');
      await p.evaluate(() =>
        localStorage.setItem(
          'mb_usa_scored_v1',
          JSON.stringify([{ symbol: 'ABC', grade: 'A', composite: 90 }]),
        ),
      );
      for (const f of build.outputFiles)
        await (f.path.endsWith('.js')
          ? p.addScriptTag({ content: f.text })
          : p.addStyleTag({ content: f.text }));
      await p.getByText('Book totals, cash and benchmarks', {exact:true}).click();
      const panel = p.getByRole('region', { name: 'Portfolio benchmarks' });
      await panel.getByText('Open holdings vs NSE indices').waitFor();
      if (n === 1) {
        await panel.getByText(/No matching saved purchases/).waitFor();
      } else {
        await panel.getByText(/Fixture NSE/).waitFor();
        const summary = await panel.innerText();
        for (const token of [
          'Nifty 50',
          'Nifty 500',
          '-10.00%',
          '+10.00%',
          '+5.00%',
          '-20.00 pp',
          '-15.00 pp',
          '+1.00%',
          '+2.00%',
        ])
          assert.ok(summary.includes(token), token + ' in ' + summary);
        if (w > 700) {
          await p.getByRole('columnheader', { name: /OPEN XIRR/ }).press('Enter');
          assert.equal(await p.getByRole('columnheader', { name: /SCORE/ }).count(), 0);
          const row = p.locator('tr[data-ticker="ABC"]');
          assert.match(await row.innerText(), /−₹10/);
          assert.equal((await row.innerText()).match(/-10.00%/g)?.length, 3);
          assert.equal(await p.locator('tr[data-ticker="M&M"] td').nth(-2).innerText(), '—');
        } else {
          await p
            .getByText(/avg · XIRR -10.0%/)
            .first()
            .waitFor();
        }
        if (n === 1200) {
          assert.equal(await p.locator('tr[data-ticker]').count(), 100);
          await p.getByRole('button', { name: 'Show next 100' }).click();
          await p.locator('tr[data-ticker]').nth(199).waitFor();
        }
      }
      await p
        .getByRole('button', { name: /Analytics/ })
        .first()
        .click();
      if (n === 1) {
        await p.getByText(/No priced holdings. Valuation/).waitFor();
      } else {
        await p.getByText(/Valuation and risk/).waitFor();
        const txt = await p.locator('body').innerText();
        assert.match(txt, /TOTAL P&L\s+−₹10/);
        assert.match(txt, /DAY MOVE\s+-10.0%/i);
        assert.doesNotMatch(txt, /beta-adjusted|see index header|NaN|Infinity/i);
        if (n === 3) {
          assert.match(txt, /Energy\s*-5.0%/);
          assert.match(txt, /Review position sizes/);
        }
      }
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      assert.deepEqual(errors, []);
      assert.deepEqual(writes, []);
      console.log('Portfolio passed', w, n);
      await p.close();
    }
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
