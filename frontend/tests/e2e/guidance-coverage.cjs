// Run from frontend with esbuild, playwright-core and Chromium. All network access is stubbed.
const { readFileSync }=require('node:fs');
const { build }=require('esbuild');
const { chromium }=require('playwright-core');
const assert=require('node:assert/strict');

function fixture(){
  // 329 disclosures, 257 distinct companies. Optional replay of the same snapshot with redacted rows.
  const source=process.env.MC_GUIDANCE_FIXTURE?JSON.parse(readFileSync(process.env.MC_GUIDANCE_FIXTURE,'utf8')):
    Array.from({length:329},(_,i)=>({
      i,t:'FIRM'+i%257,d:'2026-12-11',
      k:i<7?'RAISE':i<106?'UNSURE':i<169?'REAFFIRM':'INITIATE',
      status:i===6?'superseded':'current',score:i<5?53:null,hasPair:i<165,
      hasSource:true,hasPrice:i<158,reason:i<106?'One-sided target has no comparable midpoint':'',
    }));
  const rows=source.map(r=>({
    m:'IN',id:'record'+r.i,t:r.t,n:'Company '+r.i,d:r.d,k:r.k,head:0,fl:[],also:[],first:r.d,mc:1200,
    src:{u:r.hasSource?'https://example.test/filing':null},px:r.hasPrice?{pre:100,last:104}:null,
    newer:r.status==='superseded'?'2026-12-25':null,
    ch:[{name:'Sales',per:'FY27',b:r.hasPair?[100,100]:null,a:[110,110],cur:'₹',u:'Cr',pct:false,review:r.k==='UNSURE'?r.reason:undefined}],
    research:{expired:r.status==='expired',score:r.score,confidence:'Low',known:64,revision:10},
  }));
  if(!process.env.MC_GUIDANCE_FIXTURE){
    rows[0].ch=[{name:'Sales growth',m:'REVENUE_GROWTH',per:'FY27',pct:true,yoy:true,b:[12,14],a:[15,17],cur:'',u:'%',d:3}];
    rows[1].ch.push({name:'EBITDA margin',m:'OP_MARGIN',per:'FY27',pct:true,b:[16,16],a:[16.5,16.5],cur:'',u:'%',d:0.5});
  }
  const us={...rows[0],m:'US',t:'OTHER',n:'Second market',src:{u:null},k:'CUT',newer:null};
  return {rows:[...rows,us],packs:['IN','US'].map(market=>({market,builtAt:'2027-01-01T14:00:00Z',sourceAt:'2027-01-01T12:00:00Z'})),err:{},busy:false,checkedAt:Date.parse('2027-01-01T15:10:00Z')};
}

async function run(){
  const mocks={
    './use-board':'export const useBoard=()=>window.payload',
    './GuForensic':'export const useGuForensic=()=>()=>null,GuForensicChip=()=>null',
    './GuBoardDetail':'export const GuBoardDetail=({r})=>r.n',
    './GuBoardStudy':'export const GuBoardStudy=()=>null',
    './BoardScores':'export const DecisionText=()=>null,Num=()=>null,PeerText=()=>null',
    '@/components/rotation/bits':'export const saveFile=()=>{}',
  };
  const bundle=await build({
    bundle:true,jsx:'automatic',write:false,outfile:'board.js',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import {createRoot} from 'react-dom/client';
      import {GuidanceLevels} from './src/components/guidance-upgrades/GuidanceLevels';
      import {GuBoard} from './src/components/guidance-upgrades/GuBoard';
      createRoot(document.querySelector('main')).render(<GuidanceLevels><GuBoard held={[]} scores={new Map()} state={{}} onAllSizes={()=>{}}/></GuidanceLevels>);
    `},
    plugins:[{name:'fixture',setup(b){
      b.onResolve({filter:/.*/},({path})=>path in mocks?{path,namespace:'mock'}:undefined);
      b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}));
    }}],
  });
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox']});
  try{
    for(const width of [360,1366]){
      const p=await browser.newPage({viewport:{width,height:900}});
      await p.clock.setFixedTime(new Date('2027-01-02T03:00:00Z'));
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(4000);
      await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}));
      await p.goto('http://localhost/board?gb=1&market=IN&levels=false');
      await p.evaluate(rows=>{window.payload=rows},fixture());
      await p.addStyleTag({content:'body{font:14px Arial}*{box-sizing:border-box}'+bundle.outputFiles.find(x=>x.path.endsWith('.css')).text});
      await p.addScriptTag({content:bundle.outputFiles.find(x=>x.path.endsWith('.js')).text});
      const button=name=>p.getByRole('button',{name,exact:typeof name==='string'});
      const rows=p.locator('tbody tr');
      const coverage=p.locator('summary').filter({hasText:'329 records · 257 companies'});
      await coverage.waitFor();
      if(!process.env.MC_GUIDANCE_FIXTURE){
        const audit=p.locator('[data-issuer-audit]');
        assert.match(await audit.innerText(),/6 of 257 companies/);
        await audit.locator('summary').focus();
        await p.keyboard.press('Enter');
        await audit.getByText('Unscored raise · 1',{exact:true}).click();
        await audit.getByText('FIRM5 · IN',{exact:true}).waitFor();
        await audit.getByRole('textbox').fill('unmatched');
        await audit.getByText('0 matches',{exact:true}).waitFor();
        await audit.getByRole('textbox').fill('');
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'audit overflow at '+width);
        await audit.locator('summary').click();
      }
      await p.getByText(/Disclosure refresh overdue/).first().waitFor();
      assert.match(await coverage.innerText(),/7 upgrades · 6 active · 5 scored/);
      assert.equal(await rows.count(),6);
      const level=p.getByRole('checkbox',{name:'Above 200 EMA or IPO VWAP'});
      const raised=fixture().rows.filter(x=>x.k==='RAISE'&&!x.newer);
      const levels=raised.map(({t},i)=>[t,100,...[[101,null,90],[null,98,110],[90,null,null],[100,null,100],[null,null,null],[null,120,null]][i]]);
      let count=0;
      await p.route('**/results-trend?**',r=>r.request().url().includes('market=US')?r.fulfill({json:{market:'US',session:'2026-12-31',levels:[['OTHER',100,105,null,null]]}}):++count===1?r.fulfill({status:503}):r.fulfill({json:{market:'IN',session:'2027-01-01',levels}}));
      await level.check();
      await button('Retry').click();
      await p.getByText('IN 2027-01-01',{exact:false}).first().waitFor();
      assert.equal(await rows.count(),3);
      assert.equal(new URL(p.url()).searchParams.get('levels'),'true');
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'price filter overflow');
      const searchBox=p.getByRole('searchbox',{name:'Search company'});
      await searchBox.fill(raised[3].t);
      await p.getByText(/Hidden by price filter/).waitFor();
      await p.getByText(/Close 100 · 200 EMA 100 · IPO VWAP 100/).waitFor();
      await button('Show without price filter').click();
      assert.equal(await level.isChecked(),false);
      assert.equal(new URL(p.url()).searchParams.get('levels'),'false');
      await searchBox.fill('');
      await coverage.waitFor();
      await p.getByText(/Disclosure refresh overdue/).first().waitFor();
      assert.equal(await rows.count(),6);
      await coverage.click();
      await p.getByText(/329 of 329 have a document link/).waitFor();
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow at '+width);
      await button('Active without a score · 1').click();
      assert.equal(await rows.count(),1);
      await button('Past upgrades 1').click();
      assert.match(await rows.innerText(),/Superseded/);
      await button('First & repeated 223').click();
      await p.getByText('1–40 of 223 · Page 1 of 6').waitFor();
      await button('Next page').click();
      await p.getByText('41–80 of 223 · Page 2 of 6').waitFor();
      await button('Cuts & mixed 0').click();
      await p.getByText(/No confirmed cuts or mixed revisions/).waitFor();
      await button('Needs review 99').click();
      await p.getByText('1–40 of 99 · Page 1 of 3').waitFor();
      await button(/^Range or threshold unclear ·/).click();
      assert.equal(new URL(p.url()).searchParams.get('evidence'),'range');
      assert.match(await rows.first().innerText(),/range|threshold|one-sided|approximate/i);
      await button('No price history · 11').click();
      assert.equal(await rows.count(),11);
      await button('All guidance 329').click();
      assert.equal(new URL(p.url()).searchParams.has('evidence'),false);
      if(width<700)await button('Filters').click();
      await p.getByLabel('Minimum upgrade score').selectOption('45');
      await button('Include other guidance types').click();
      await button('Upgrades 6').click();
      assert.equal(await rows.count(),6);
      const floor=p.getByLabel('Minimum upgrade score');
      await floor.selectOption('75');
      assert.equal(await rows.count(),0);
      await p.getByText(/Highest score with other filters/).waitFor();
      await button('Clear score filter').click();
      assert.equal(await rows.count(),6);
      await floor.selectOption('20');
      assert.ok(await rows.count()>0);
      await button('Clear score filter').click();
      if(!process.env.MC_GUIDANCE_FIXTURE){
        const rate=p.getByLabel('Size of the change');
        await rate.selectOption('growth2');
        assert.equal(await rows.count(),1);
        assert.equal(new URL(p.url()).searchParams.get('rate'),'growth2');
        assert.match(await rows.innerText(),/FIRM0/);
        await rate.selectOption('margin50');
        assert.equal(await rows.count(),1);
        assert.match(await rows.innerText(),/Matched · EBITDA margin FY27 .*50 bp/);
        await button(/Clear rate filter/).click();
      }
      const search=p.getByLabel('Search company');
      await search.fill('avalon');
      assert.equal(await rows.count(),0);
      await p.getByText('Call 2026-11-13 · Filed 2026-11-19').waitFor();
      await p.getByText('Around 30%',{exact:true}).waitFor();
      assert.match(await p.getByRole('link',{name:/Original disclosure/}).getAttribute('href'),/#page=5/);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'filing overflow');
      await search.fill('Company 301');
      await button('Search all guidance in this market and period').click();
      assert.ok(await rows.count()>0);
      await search.fill('AVALON');
      await p.getByLabel('Market',{exact:true}).selectOption('US');
      assert.equal(await p.getByText(/Avalon Technologies/).count(),0);
      await search.fill('');
      await button('No source link · 1').click();
      await rows.first().click();
      await p.getByRole('dialog',{name:'Guidance research for OTHER'}).waitFor();
      assert.deepEqual(errors,[]);
      console.log(width,'passed');
      await p.close();
    }
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
