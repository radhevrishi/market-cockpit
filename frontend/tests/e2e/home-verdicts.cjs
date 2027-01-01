// Home's India release feed. Offline fixtures only, including the revised filing.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');

async function run() {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import RecentEarnings, {useRecentEarnings} from './src/app/(dashboard)/_home/RecentEarnings';
      const root = createRoot(document.querySelector('main'));
      const row = {ticker:'HEGAM', company:'HEG Advanced Materials', filing_date:'2027-01-01',
        filing_iso:'2027-01-01T04:35:00Z', quarter:'Q2 FY27', revised:true, tier:null,
        reason:'Revised figures under review', filing_url:'https://fixture.invalid/revised.pdf'};
      window.reads=0;
      window.fetch = async (url, opts) => {
        if (url !== '/api/v1/earnings/recent-verdicts' || opts.cache !== 'no-store') throw Error();
        window.reads++;
        if (window.fail) return new Response(null,{status:503});
        const graded = {company:'Demo', filing_date:row.filing_date, tier:'MIXED', sales_yoy_pct:0, net_profit_yoy_pct:-3.7};
        return Response.json({ok:true,feedOk:true,at:new Date().toISOString(),today:row.filing_date,rows:[
          window.grade ? {...row,reason:'Profit and EPS unchanged.',grade_date:'2026-11-03',tier:'MIXED',conviction:null,sales_yoy_pct:144.3,net_profit_yoy_pct:58.5} : row,
          {...graded,ticker:'M&M',tier:'BLOCKBUSTER',conviction:false,composite_score:89},
          {...graded,ticker:'HEG', tier:'STRONG',turn:'profit',composite_score:76,conviction:true}, {...graded,ticker:'OTHER',tier:'AVOID'},
        ]});
      };
      function Demo({india}) {
        const feed = useRecentEarnings(india);
        return india && <RecentEarnings feed={feed} held={new Set(['IN:OTHER'])} watched={t=>t==='HEG'}/>;
      }
      window.render = india=>root.render(<Demo india={india}/>);
      window.render(true);
    ` },
    bundle:true, jsx:'automatic', write:false, outdir:'out', platform:'browser',
    define:{'process.env.NODE_ENV':'"production"'},
  });
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    for (const width of [375,768,1366]) {
      const page = await browser.newPage({viewport:{width,height:820}});
      page.setDefaultTimeout(5000);
      await page.route('**/*',route=>route.abort());
      await page.setContent(`<style>body{padding:10px;font:14px/1.45 Arial;--mc-cyan:#006456;--mc-text-1:#0e2230;
        --mc-text-3:#485f72;--mc-bullish:#007151;--mc-bearish:#ae2034;--mc-warn:#8a5100;
        --mc-border-1:#d3d9db;--mc-border-2:#b8c5d0;--mc-bg-2:#f8fafc}</style><main></main>`);
      await page.addStyleTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.css')).text});
      await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
      const feed=page.getByRole('region'), rows=feed.getByRole('article');
      await feed.getByText('Awaiting grade').waitFor();
      assert.equal(await rows.count(),3);
      for (const s of ['HEGAM','Revised','Q2 FY27','10:05 IST','Revised figures under review','Held','AVOID','Watchlist','STRONG','Sales 0% · Profit -3.7% YoY','Sales 0% · Loss → profit YoY','Score 76'])
        assert.ok((await feed.innerText()).includes(s),s);
      assert.equal(await feed.getByText('Review calls →').getAttribute('href'),'/command-center?view=calls&market=IN&ticker=HEG');
      assert.equal(await feed.getByText('Filing →').getAttribute('href'),'https://fixture.invalid/revised.pdf');
      if(process.env.MC_SCREENSHOTS) await feed.screenshot({path:process.env.MC_SCREENSHOTS+'/verdict-'+width+'.png'});
      await feed.getByText('Show all 4').click();
      await feed.getByText('BLOCKBUSTER').waitFor();
      assert.match(await feed.getByText('M&M').getAttribute('href'),/ticker=M%26M/);
      assert.equal(await feed.getByText('Conviction Beats →').count(),1);
      assert.equal(await feed.getByText('Conviction Beats →').getAttribute('href'),'/watchlists?tab=conviction&ticker=HEG');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await feed.getByRole('searchbox').fill('heg am');
      assert.equal(await rows.count(),1);
      await page.evaluate(()=>{window.grade=true;window.dispatchEvent(new Event('online'))});
      await feed.getByText('MIXED').waitFor();
      assert.ok((await feed.innerText()).includes('Sales +144.3% · Profit +58.5% YoY'));
      assert.equal(await feed.getByText('Revised',{exact:true}).count(),1);
      assert.equal(await feed.getByText('HEGAM',{exact:true}).getAttribute('href'),'/earnings-opportunities?ticker=HEGAM&d=2026-11-03');
      assert.equal(await feed.getByText('Conviction Beats →').count(),0);
      await page.evaluate(()=>{window.fail=true; window.dispatchEvent(new Event('online'))});
      await feed.getByText(/Refresh failed/).waitFor();
      assert.equal(await feed.getByText('MIXED').count(),1);
      await page.evaluate(()=>window.render(false));
      await feed.waitFor({state:'hidden'});
      await page.evaluate(()=>window.dispatchEvent(new Event('online')));
      assert.equal(await page.evaluate(()=>window.reads),3);
      await page.close();
      console.log(width,'passed pending, revised, all four grades, scope, updates, search and retained results');
    }
  } finally { await browser.close(); }
}
run().catch(e=>{ console.error(e); process.exitCode=1; });
