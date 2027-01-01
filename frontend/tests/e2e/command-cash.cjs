// Run from frontend with esbuild and playwright-core on NODE_PATH. No market data or external requests.
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');
const assert = require('node:assert/strict');

async function run() {
  const source = readFileSync('src/components/command-center/CommandCenter.tsx', 'utf8');
  const css = source.split('const CC_CSS = `')[1].split('`')[0];
  const bundle = await build({
    bundle: true, write: false, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {ChartFigures} from './src/components/command-center/ChartFigures';
      import {chartFundamentals} from './src/lib/command-center/chart-fundamentals';
      const root = createRoot(document.querySelector('main'));
      window.show=(ticker,cash3,loading=false)=>{
        const rows=cash3.years.map(y=>({...y,netIncome:y.pat}));
        const stats=chartFundamentals(null,loading?undefined:{cash3,rows});
        root.render(<ChartFigures key={ticker} ticker={ticker} stats={stats} loading={loading}/>);
      };
    ` },
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox'] });
  try {
    const p = await browser.newPage({ viewport: { width: 360, height: 800 } });
    p.setDefaultTimeout(5000);
    await p.route('**/*', r => r.abort());
    await p.setContent('<main></main>');
    await p.addStyleTag({ content: 'body{font:14px Arial}*{box-sizing:border-box}' + css });
    await p.addScriptTag({ content: bundle.outputFiles[0].text });
    const data = {
      basis: 'Consolidated', unit: '₹ crore', ratio: 0.8,
      years: [[10, 20], [5, -10], [65, 90]].map(([cfo, pat], i) => ({
        cfo, pat, end: (2024 + i) + '-03-31', label: 'Mar ' + (2024 + i),
      })),
    };
    const show = (ticker, cash, loading = false) => p.evaluate(args => window.show(...args), [ticker, cash, loading]);
    await show('FIRST', data, true);
    await p.getByText('Loading filings…').waitFor();
    const pair = p.getByRole('button', { name: /CFO \/ PAT · FY.*CFO \/ PAT · 3Y/ });
    await pair.press('Enter');
    await p.getByText('Reading annual filings…').waitFor();
    await show('FIRST', data);
    const pane = p.getByRole('region', { name: 'FIRST cash conversion' });
    await pane.getByText('3Y total').waitFor();
    assert.deepEqual(await pair.locator('b').allTextContents(), ['0.72×', '0.80×']);
    assert.match(await pane.innerText(), /80 ÷ 100 = 0.80×.*Includes a loss year/);
    assert.deepEqual(await pane.locator('tbody th').allTextContents(), ['31 Mar 2024', '31 Mar 2025', '31 Mar 2026']);
    assert.match(await pane.innerText(), /Consolidated · ₹ crore/);
    for (const width of [320, 390, 768, 1366]) {
      await p.setViewportSize({ width, height: 800 });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width);
    }
    await show('NEXT', { ratio: null, years: [], reason: 'Missing operating cash flow for 2025.' });
    await p.locator('[aria-label="NEXT chart fundamentals"]').waitFor();
    assert.equal(await pair.getAttribute('aria-expanded'), 'false');
    assert.equal(await pane.count(), 0);
    await pair.click();
    await p.getByText('Missing operating cash flow for 2025.', { exact: true }).waitFor();
    assert.equal(await p.locator('tfoot').count(), 0);
    await pair.press('Space');
    assert.equal(await pair.getAttribute('aria-expanded'), 'false');
    await show('US', {
      ...data, basis: 'SEC · US GAAP', unit: 'USD million', ratio: null,
      years: data.years.map((y, i) => ({ ...y, label: 'FY' + (i + 2024), pat: i === 2 ? -10 : y.pat })),
      reason: 'Combined net profit over the three years is zero or negative.',
    });
    await p.locator('[aria-label="US chart fundamentals"]').waitFor();
    await pair.click();
    assert.deepEqual(await pair.locator('b').allTextContents(), ['n/m · loss FY2026', '—']);
    const us = p.getByRole('region', { name: 'US cash conversion' });
    assert.match(await us.innerText(), /SEC · US GAAP · USD million/);
    assert.match(await us.innerText(), /Combined net profit over the three years is zero or negative/);
    assert.deepEqual(await us.locator('tfoot td').allTextContents(), ['80', '0']);
    assert.doesNotMatch(await us.innerText(), /NaN|Infinity|÷ 0/);
    console.log('Command Center FY and 3Y conversion, loss years, missing history, keyboard and four screen widths passed');
  } finally { await browser.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
