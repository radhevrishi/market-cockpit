// Run from frontend with esbuild, playwright-core and Chromium. The real
// Command Center runs with a fixed session, isolated storage and no network.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');

const session = '2026-06-15';
// June 16 in India and June 15 in New York. The completed session is June 15 for both.
const stamp = session + 'T22:00:00Z';

const screen='early-business-change';
function fixture(){
  const rows=['INDIA1','INDIA2'].map(t=>({t,n:t+' Industries',mc:400,px:12,ema200:22,scanAt:session,pxAt:session}));
  return {rows};
}
function scan() {
  const item=(t,status,kind,mc,date=session)=>({t,n:t+' Industries',mc,mcAt:session,date,exchange:t==='517467'?'BSE':'NSE',status,
    research:{priority:false,clue:t!=='INDIA2',confirmed:status==='signal'?1:0,headline:'Event to research',caution:'Check terms',cfo:0,sales:400,year:'Mar 2026',basis:'standalone',quarter:'Mar 2026',eps:0,revenue:22.6},
    why:'Business update',risks:status==='watch'?['Thin trading']:[],next:'Check cash collection',
    evidence:[{kind,date,label:kind,title:'Filing',text:'Filed change',confirmed:status==='signal',source:'Exchange',url:'https://example.org/disclosure'}]});
  return {asOf:'2026-06-16',market:'IN',from:'2025-12-19',builtAt:stamp,notes:[],capBasis:'Sample',coverage:{eligible:3,universe:3,companies:3,overCap:0,missingCap:0,conflicts:0,stale:0,sources:[]},
    rows:[item('INDIA1','signal','control',400),item('INDIA2','signal','capacity',220,'2026-05-01'),item('517467','watch','capital',150)]};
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
    for (const [market, width] of [['IN',390], ['IN',768], ['IN',1366]]) {
      const page = await browser.newPage({ viewport: { width, height: 980 }, colorScheme:width===768?'dark':'light' });
      page.setDefaultTimeout(15000);
      await page.clock.setFixedTime(new Date(stamp));
      const errors = [], requests = [];

      let offline=true;
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
      await page.route('**/*', async route => {
        const req = route.request(), u = new URL(req.url());
        if (req.isNavigationRequest()) return route.fulfill({
          contentType:'text/html',
          body:'<meta charset=utf-8><style>body{margin:0;font:14px Arial;--mc-bg-1:#eff4fa;--mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77}*{box-sizing:border-box}</style><small>Controlled early change example · synthetic data</small><main/>',
        });
        const path = u.pathname;
        const m = u.searchParams.get('market') === 'US' ? 'US' : 'IN';
        requests.push(path);
        const { rows } = fixture(m);
        const json = (body) => route.fulfill({ json: body });

        if(path.endsWith('/early-change')&&u.searchParams.has('history')){
          const t=u.searchParams.get('history');
          return json({t,items:t==='MARSONS'?Array.from({length:14},(_,i)=>({date:i?'2024-02-15':'2023-04-06',venue:'BSE',title:'Record '+i,url:'https://example.org/'+i})):[]});
        }
        if(path.endsWith('/early-change'))return json(offline?{error:'offline'}:scan());
        if(path.endsWith('/stock-screener'))return json({ok:true,market:m,rows,builtAt:stamp});
        return json({ok:false,error:'Unavailable in fixture'});
      });
      const panel=page.locator('[data-early-change]');
      const focus=t=>panel.locator('[data-early-selected="'+t+'"]').waitFor();
      const names=()=>panel.locator('[data-early-symbol]').evaluateAll(rs=>rs.map(r=>r.dataset.earlySymbol));
      const change=(name,value)=>panel.getByLabel(name,{exact:true}).selectOption(value);
      const click=name=>panel.getByRole('button',{name}).first().click();
      try{
        await page.goto('https://fixture.test/command-center?market='+market+'&screen='+screen);
        await page.addStyleTag({ content: bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text || '' });
        await page.addScriptTag({ content: bundle.outputFiles.find(f=>f.path.endsWith('.js')).text });
        await panel.getByRole('alert').waitFor();
        offline=false;
        await click('Refresh');
        await focus('INDIA1');
        assert.deepEqual(await names(),['INDIA1','INDIA2']);
        assert.equal(await panel.locator('blockquote + a').first().getAttribute('href'),'https://example.org/disclosure');
        await click('Research first · 0');
        assert.deepEqual(await names(),[]);
        assert.match(await panel.innerText(),/Why the shortlist is empty/);
        assert.match(await panel.innerText(),/0 qualifying pairs/);
        await click('Inspect 2 early clues');
        assert.deepEqual(await names(),['INDIA1','517467']);
        assert.match(await panel.innerText(),/Operating cash ₹0 Cr/);
        assert.match(await panel.innerText(),/EPS 0%/);
        await click('Signals · 2');
        await click('Full screen');
        await change('Sort companies','small');
        assert.deepEqual(await names(),['INDIA2','INDIA1']);
        await change('Maximum market cap','250');
        assert.deepEqual(await names(),['INDIA2']);
        await change('Lead event date','7');
        assert.deepEqual(await names(),[]);
        await click('Reset');
        await change('Business change','control');
        assert.deepEqual(await names(),['INDIA1']);
        await click('Reset');
        await click('Watch ·');
        await focus('517467');
        assert.match(await panel.innerText(),/Thin trading/);
        await click('All ·');
        const input=panel.getByLabel('Search early changes');
        await input.fill('not-here');
        assert.deepEqual(await names(),[]);
        await input.fill('india');
        await panel.locator('[data-early-symbol="INDIA2"]').click();
        await focus('INDIA2');
        await click('Exit full screen');
        await focus('INDIA2');
        assert(await panel.evaluate(el=>el.clientWidth>150 && el.clientHeight>120 && el.scrollWidth<=el.clientWidth+2));
        const archive=panel.locator('[data-early-history]');
        await archive.locator('summary').click();
        await click('MARSONS');
        await archive.getByText('MARSONS · 14 links').waitFor();
        await click('More filings');
        assert.equal(await archive.locator('a').count(),14);
        await change('Filing year','2023');
        assert.equal(await archive.locator('a').count(),1);
        await click('BAFNAPH');
        await archive.getByText(/No linked records/).waitFor();
        await archive.locator('summary').click();
        await focus('INDIA2');
        if(process.env.MC_SCREENSHOTS)await page.screenshot({path:process.env.MC_SCREENSHOTS+'/early-'+width+'.png'});
        assert.deepEqual(errors,[]);
        console.log(width,'passed');
      }catch(e){
        console.error((await page.locator('main').innerText()).slice(0,800));
        throw e;
      }finally{await page.close();}
    }
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
