// Self-contained browser test. No server, login or market network requests.
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
const assert=require('node:assert/strict');

async function run(){
  const bundle=await build({bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import {createRoot} from 'react-dom/client';
      import {StageTwoControl,useStageTwo,setStageTwo} from './src/components/StageTwoFilter';
      window.setGate=setStageTwo;
      function Panel({id,scope}) {
        const gate=useStageTwo('ALL',scope);
        return <section id={id}><StageTwoControl gate={gate}/>
          <output>{[gate.state('AAA','IN'),gate.state('AAA','US'),gate.state('AAA','IN','BSE'),gate.state('UNKNOWN','IN'),gate.pass('AAA','IN')?'shown':'hidden'].join('/')}</output>
        </section>;
      }
      createRoot(document.querySelector('main')).render(<><Panel id="a" scope="same"/><Panel id="b" scope="same"/><Panel id="c" scope="other"/><Panel id="d" scope=""/></>);
    `}});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const p=await browser.newPage({viewport:{width:360,height:800}});
    p.setDefaultTimeout(5000);
    await p.clock.setFixedTime(new Date('2027-01-02T03:30:00Z'));
    const calls={IN:0,US:0},errors=[];
    p.on('pageerror',e=>errors.push(String(e)));
    await p.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.pathname==='/stage-tests')return r.fulfill({contentType:'text/html',body:'<main></main>'});
      if(u.pathname!=='/api/v1/results-trend'||u.searchParams.get('stage')!=='2')return r.abort();
      const m=u.searchParams.get('market');
      calls[m]++;
      if(m==='IN'&&calls.IN===1)return r.fulfill({status:503,body:'unavailable'});
      if(u.searchParams.get('since'))return r.fulfill({status:204});
      return r.fulfill({json:{market:m,week:m==='IN'?'2027-01-01':'2026-12-31',at:'2027-01-02T02:00:00Z',rows:[['AAA',m==='IN'?2:1]],unknown:1}});
    });
    async function open(){
      await p.goto('http://localhost/stage-tests');
      await p.addScriptTag({content:bundle.outputFiles[0].text});
    }
    await open();
    const box=id=>p.locator('#'+id).getByRole('checkbox',{name:'Stage 2 only',exact:true});
    const result=(id,value)=>p.locator('#'+id+' output').getByText(value,{exact:true}).waitFor();
    await result('a','unknown/unknown/unknown/unknown/shown');
    assert.deepEqual(calls,{IN:0,US:0});
    await box('a').check();
    await result('b','unknown/other/unknown/unknown/hidden');
    assert.ok(await box('b').isChecked());
    assert.ok(!(await box('c').isChecked()));
    assert.deepEqual(calls,{IN:1,US:1});
    await p.locator('#a').getByRole('button',{name:'Retry'}).click();
    await result('a','pass/other/unknown/unknown/shown');
    await result('b','pass/other/unknown/unknown/shown');
    assert.deepEqual(calls,{IN:2,US:2});
    await box('c').check();
    await result('c','pass/other/unknown/unknown/shown');
    assert.deepEqual(calls,{IN:2,US:2});
    await p.evaluate(()=>{window.setGate('same',false);window.setGate('',true);});
    await result('a','unknown/unknown/unknown/unknown/shown');
    assert.ok(!(await box('b').isChecked()));
    assert.ok(!(await box('d').isChecked()));
    await open();
    await result('c','pass/other/unknown/unknown/shown');
    assert.ok(!(await box('a').isChecked()));
    assert.deepEqual(errors,[]);
    console.log('Stage 2 scopes, disabled state, partial failure, shared retry, caching, BSE and persisted choice passed.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
