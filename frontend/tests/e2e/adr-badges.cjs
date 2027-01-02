// Test the shared store with real React lifecycles in Chromium, all network mocked.
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
const assert=require('node:assert/strict');

async function run(){
  const bundle=await build({bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import {createRoot} from 'react-dom/client';
      import {AdrBadge,AdrValue} from './src/components/AdrBadge';
      const root=createRoot(document.querySelector('main'));
      window.show=(enabled)=>root.render(<>
        <div id="direct"><AdrValue value={4.5}/></div>
        <div id="bse"><AdrBadge ticker="AAA" market="IN" exchange="BSE"/></div>
        {enabled&&<>
          <div id="large">{Array.from({length:200},(_,i)=><AdrBadge ticker="AAA" key={i} market="IN"/>)}</div>
          <div id="us"><AdrBadge ticker="AAA" market="US"/></div>
          <div id="missing"><AdrBadge ticker="MISSING" market="US"/></div>
          <div id="stale"><AdrBadge ticker="STALE" market="IN"/></div>
          <div id="flat"><AdrBadge ticker="FLAT" market="IN" label={false}/></div>
        </>}
      </>);
      window.show(false);
    `}});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
  try{
    const p=await browser.newPage({viewport:{width:360,height:800}});
    p.setDefaultTimeout(10000);
    await p.clock.setFixedTime(new Date('2027-01-02T03:30:00Z'));
    const calls={IN:0,US:0},errors=[];
    p.on('pageerror',e=>errors.push(String(e)));
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.pathname==='/test')return r.fulfill({contentType:'text/html',body:'<main></main>'});
      if(u.pathname!=='/api/v1/results-trend'||u.searchParams.get('adr')!=='1')return r.abort();
      const m=u.searchParams.get('market');
      calls[m]++;
      return r.fulfill({json:{market:m,session:m==='IN'?'2027-01-01':'2026-12-31',at:'2027-01-02T02:00:00Z',
        rows:[['AAA',m==='IN'?4.5:10.1],['STALE',null,'2026-12-30'],['FLAT',0]]}});
    });
    await p.goto('http://localhost/test');
    await p.addScriptTag({content:bundle.outputFiles[0].text});
    const text=async id=>p.locator('#'+id).textContent();
    await p.locator('#direct').waitFor();
    assert.equal(await text('direct'),'4.50%');
    assert.equal(await text('bse'),'ADR —');
    assert.deepEqual(calls,{IN:0,US:0});
    await p.evaluate(()=>window.show(true));
    await p.locator('#us [title*=Elevated]').waitFor();
    await p.locator('#large [title*=Preferred]').first().waitFor();
    assert.equal(await p.locator('#large [title*=Preferred]').count(),200);
    assert.equal(await text('us'),'ADR 10.10%');
    assert.equal(await text('missing'),'ADR —');
    assert.equal(await text('bse'),'ADR —');
    assert.equal(await text('flat'),'0.00%');
    assert.match(await p.locator('#stale span').getAttribute('title'),/Stale.*2026-12-30/);
    await p.evaluate(()=>window.show(false));
    await p.locator('#us').waitFor({state:'detached'});
    await p.evaluate(()=>window.show(true));
    await p.locator('#us [title*=Elevated]').waitFor();
    assert.deepEqual(calls,{IN:1,US:1});
    assert.deepEqual(errors,[]);
    console.log('ADR passed for direct rows, 200 badges, both exchanges, cache reuse, unknown, stale and flat data.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
