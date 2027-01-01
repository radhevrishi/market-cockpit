// Home should not fetch a hidden track record or repeat delayed requests
// when other dashboard panels render. Run from frontend with playwright-core.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');

async function run() {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import ActionList from './src/components/action-list/ActionList';
      import {useSince} from './src/app/(dashboard)/_home/useSince';
      const root=createRoot(document.querySelector('main'));
      const a='IN:ABC:2026-10-12', b='US:DEF:2026-11-12', c='IN:GHI:2026-11-13';
      const read={list:{at:'2026-12-30T12:00:00Z',rows:[],watch:[],failed:[]},state:'ready',decided:{}};
      function Card({keys}) {
        const data=useSince(keys);
        return <p>{keys.map(x=>data[x]?.pct??'pending').join('/')}</p>
      }
      window.calls=[];window.historyReads=[];
      window.fetch=async (url,options)=>{
        const u=new URL(url,'https://fixture.invalid');
        if(u.pathname==='/api/v1/list-record'){
          const market=u.searchParams.get('market');
          window.historyReads.push(market);
          return Response.json({ok:true,market,lists:[]});
        }
        if(u.pathname!=='/api/v1/transformational/since')throw Error('Unexpected request');
        const {keys}=JSON.parse(options.body); window.calls.push(keys);
        await new Promise(resolve=>setTimeout(resolve,560));
        return Response.json({ok:true,moves:Object.fromEntries(keys.map(k=>[k,{pct:k===a?12:k===b?34:56}]))});
      };
      window.render=(n=0)=>root.render(<>
        <ActionList scope="BOTH" read={read} open={true}/>
        <Card keys={n%2?[a,b]:[b,a]}/><Card keys={n>18?[b,c]:[b]}/>
      </>);
      window.render();
    ` },
    bundle: true, jsx: 'automatic', write: false, platform: 'browser',
    define: { 'process.env.NEXT_PUBLIC_CHAT_ID': '"fixture"', 'process.env.NEXT_PUBLIC_BOT_SECRET': '""', 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'unused-row-actions', setup(b) {
      b.onResolve({ filter: /\/(NavLink|QuickActions)$/ }, a => ({ path: a.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default ()=>null' }));
    }}],
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  try {
    for (const width of [390, 1366]) {
      const page = await browser.newPage({ offline: true, viewport: { width, height: 900 } });
      page.setDefaultTimeout(7500);
      await page.setContent('<main></main>');
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      await page.evaluate(async () => {
        for (let i=1;i<=35;i++) {
          window.render(i);
          await new Promise(r=>setTimeout(r,18));
        }
      });
      await page.getByText('34/56', { exact: true }).waitFor();
      await page.getByText('12/34', { exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.calls),
        [['IN:ABC:2026-10-12','US:DEF:2026-11-12'],['IN:GHI:2026-11-13']]);
      assert.deepEqual(await page.evaluate(() => window.historyReads), []);
      const toggle = page.getByText('How this list decides', { exact: true });
      const records = page.getByTestId('list-record');
      await toggle.click();
      await records.nth(1).waitFor();
      await toggle.click();
      await records.first().waitFor({ state: 'hidden' });
      assert.equal(await records.count(), 2);
      await toggle.click();
      await records.nth(1).waitFor();
      assert.deepEqual(await page.evaluate(() => window.historyReads.sort()), ['IN','US']);
      console.log(width, 'passed 35 rerenders, shared/reordered price reads, no hidden record reads, first open and reopen');
      await page.close();
    }
  } finally { await browser.close(); }
}

run().catch(e => { console.error(e); process.exitCode = 1; });
