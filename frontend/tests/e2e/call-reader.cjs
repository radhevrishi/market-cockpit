// Run from frontend with esbuild and playwright-core on NODE_PATH.
// Public primary transcript extracts and reviewed pages. Grades are local fixtures.
const {chromium}=require('playwright-core');
const {build}=require('esbuild');
const assert=require('node:assert/strict');
const path=require('node:path');
const {require:load}=require('tsx/cjs/api');
const {verifiedEvidence,verifiedCallSources,reviewedNotes,reviewedSignals,reviewedLedger}=load('../../src/lib/verified-call-sources.ts',__filename);
const {reviewCall}=load('../../src/lib/call-review.ts',__filename);
const {rowFromIndia,listItem}=load('../../src/lib/results-book.ts',__filename);
const {patterns}=load('../../src/lib/patterns.ts',__filename);

function fixture(ace=false){
 const ranking={market:'IN',version:'reader',at:'2026-11-17T10:00:00Z',rows:[],warnings:[]};
 const briefs={};
 for(const [ticker,company,filing_date] of ace?[['ACE','Action Construction Equipment','2026-11-12']]:[
  ['MENONBE','Menon Bearings','2026-10-29'],
  ['KMEW','Knowledge Marine & Engineering Works','2026-11-06']
 ]){
  const source=verifiedCallSources.filter(s=>s.ticker===ticker&&s.pdfSha256).sort((a,b)=>b.day.localeCompare(a.day))[0];
  const {day,url}=source;
  const {scan,voice}=verifiedEvidence(ticker,day,url);
  const notes=reviewedNotes(ticker,day,url);
  if(ticker==='KMEW')assert(notes?.points.length>=3,'KMEW requires reviewed, sourced notes');
  const doc={day,url,kind:'TRANSCRIPT',scan,notes,signals:reviewedSignals(ticker,day,url),canRead:false,excerptOnly:false};
  const row=rowFromIndia({ticker,company,quarter:'Q2 FY27',filing_date,
   ...(ticker==='MENONBE'?{sales_yoy_pct:55.6,net_profit_yoy_pct:114.3}:{})},'STRONG',filing_date);
  const result=listItem({...row,miss:[],pts:74,ph:'READY'});
  briefs[ticker]={market:'IN',ticker,warnings:[],result,documents:[doc]};
  ranking.rows.push(reviewCall(row,'IN',[{day,url,kind:doc.kind,voice,rows:[],lines:scan.entries.map(e=>e.text)}]));
 }
 return {ranking,briefs,rows:Object.values(briefs).map(x=>x.result)};
}

async function run(){
 const data=fixture();
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client';
  import CallReview from './src/components/results/CallReview';
  createRoot(document.querySelector('main')).render(<CallReview market="IN" rows={window.data.rows}
    version={window.data.ranking.version} isNew={()=>false} show={()=>{}}/>);`},
  bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'offline',setup(b){
   b.onResolve({filter:/useBookWatchlistSync|review-fetch/},a=>({path:a.path,namespace:'mock'}));
   b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:`
    export const readBook=async()=>({ok:true,items:[]});
    export async function reviewGet(input){
     const u=new URL(input,'https://reader.invalid'),q=u.searchParams;
     if(u.pathname!=='/api/v1/results-calls'||q.get('market')!=='IN')throw Error('Unexpected request');
     if(!q.has('history')&&!q.has('brief'))(window.rankingScopes??=[]).push(q.get('ticker'));
     if(window.holdRanking&&!q.has('ticker'))await new Promise(resolve=>window.releaseRanking=resolve);
     const ranking=window.data.ranking;
     const body=q.has('history')?{history:[]}:q.has('brief')?window.data.briefs[q.get('ticker')]:
       q.has('ticker')?{...ranking,rows:ranking.rows.filter(row=>row.t===q.get('ticker'))}:ranking;
     return Response.json(body);
    }`}));
  }}]
 });
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 try{
  for(const width of [390,1366]){
   const page=await browser.newPage({offline:true,viewport:{width,height:900}});
   const errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   page.on('request',req=>errors.push('Unexpected request '+req.url()));
   page.setDefaultTimeout(5000);
   await page.setContent(`<style>
    *{box-sizing:border-box}body{margin:0;padding:10px;font:14px Arial;--mc-bg-0:white;--mc-bg-1:#eff4fa;
    --mc-border-2:#b8c5cc;--mc-text-3:#425261;--mc-text-1:#192432;--mc-accent:#007e77;--mc-warn:#984307}
    main{max-width:1280px;margin:auto}a{color:#075b9e}summary{cursor:pointer}
    </style><small>Offline reader · public transcripts · illustrative grades</small><main></main>`);
   await page.evaluate(x=>{window.data=x},data);
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   const tickers=page.locator('table .cv-ticker');
   await tickers.nth(1).waitFor();
   const order=(await tickers.allTextContents()).map(s=>s.match(/KMEW|MENONBE/)[0]);
   assert.deepEqual([...order].sort(),['KMEW','MENONBE']);
   const card=page.locator('.cv-card');
   const button=name=>page.getByRole('button',{name});
   const save=async name=>{
    if(process.env.MC_SCREENSHOTS)await page.screenshot({path:path.join(process.env.MC_SCREENSHOTS,name+'-'+width+'.png'),fullPage:true});
   };
   const check=async(ticker,capture=true)=>{
    const source=data.briefs[ticker].documents[0];
    const section=card.getByRole('region',{name:ticker+' call and transformations'});
    const list=section.getByRole('list',{name:'Transformation patterns'});
    await list.waitFor();
    assert.equal(await card.count(),1);
    const i=order.indexOf(ticker);
    await page.locator('.cv-reader:focus').waitFor();
    assert.equal(await button(/Previous company/i).isDisabled(),i===0);
    assert.equal(await button(/Next company/i).isDisabled(),i===order.length-1);
    assert.equal(await tickers.nth(i).getAttribute('aria-expanded'),'true');
    assert(await card.evaluate(node=>{
     const bounds=node.getBoundingClientRect();
     return !node.closest('table,.cv-wrap')&&bounds.width>=.9*Math.min(1180,node.closest('.callview').clientWidth)&&
      bounds.left>=0&&bounds.right<=innerWidth+1&&node.scrollWidth<=node.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth;
    }),ticker+' reader should fill the review outside the scrolling ranking at '+width);
    assert(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),'clipped reader');
    assert.equal(await list.getByRole('listitem').count(),15);
    const labels=await list.innerText();
    for(const name of patterns)assert(labels.includes(name),name);
    const text=await card.innerText();
    const previous=ticker==='KMEW'?'MENONBE':'KMEW';
    assert(!text.includes(data.briefs[previous].result.c),'previous company still visible');
    assert(text.includes('Key takeaways'),ticker+' key takeaways missing');
    if(source.notes){
     for(const {title,body,page:n} of source.notes.points){
      const takeaway=section.getByText(title,{exact:true}).locator('..');
      assert((await takeaway.innerText()).includes(body),title);
      assert.equal(await takeaway.getByRole('link').getAttribute('href'),source.url+'#page='+n,'Missing source page '+n);
     }
     assert(text.includes(source.notes.watch),'next check missing');
    }
    if(ticker==='MENONBE'){
     for(const [label,entry] of [['What changed',source.scan.entries.find(e=>e.kind==='Reported'&&e.ids.length)],['Risk',source.scan.entries.find(e=>e.kind==='Risk')]]){
      const line=section.locator('.cr-voice[data-type="'+label+'"]').first();
      const attribution=await line.innerText();
      assert.equal(entry.speaker,'Aditya Menon');
      assert(attribution.includes(entry.speaker)&&attribution.includes(entry.text),label+' must carry the correct speaker and statement');
     }
    }
    if(capture){
     await save(ticker);
     if(process.env.MC_SCREENSHOTS)await page.screenshot({path:path.join(process.env.MC_SCREENSHOTS,ticker+'-viewport-'+width+'.png')});
    }
   };
   await save('ranking');
   await tickers.first().click();
   await check(order[0]);
   await button(/Next company/i).click();
   await check(order[1]);
   await button(/Previous company/i).click();
   await check(order[0],false);
   await button(/Back to ranking/i).click();
   await card.waitFor({state:'detached'});
   await page.locator('table .cv-ticker:focus').waitFor();
   assert.equal(await tickers.first().evaluate(el=>el===document.activeElement),true,'focus should return to the selected ticker');
   assert.deepEqual((await tickers.allTextContents()).map(s=>s.match(/KMEW|MENONBE/)[0]),order);
   assert.deepEqual(errors,[]);
   console.log(width,'passed',order.join(' → '),'→ previous → ranking, reviewed notes and source pages, attribution, 15 patterns');
   await page.close();
  }
  const delayed=await browser.newPage({offline:true});
  delayed.setDefaultTimeout(7500);
  await delayed.setContent('<main></main>');
  await delayed.evaluate(x=>{window.data=x;window.holdRanking=true},data);
  await delayed.addScriptTag({content:bundle.outputFiles[0].text});
  await delayed.getByRole('searchbox',{name:'Find a company while loading'}).fill('MENON');
  await delayed.getByRole('button',{name:/MENONBE ·/}).click();
  await delayed.locator('.cv-reader').getByText(/MENONBE · Call review/).waitFor();
  await delayed.evaluate(()=>window.releaseRanking());
  await delayed.getByRole('button',{name:'Back to ranking'}).click();
  await delayed.locator('table .cv-ticker').nth(1).waitFor();
  assert.deepEqual(await delayed.evaluate(()=>window.rankingScopes),[null,'MENONBE']);
  await delayed.close();
  console.log('A delayed ranking permits immediate selection and back navigation without a duplicate read');
  const direct=await browser.newPage({offline:true});
  direct.setDefaultTimeout(7500);
  await direct.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}));
  await direct.goto('https://reader.invalid/watchlists?tab=conviction&view=calls&ticker=LUMAXIND');
  const t='LUMAXIND',fd='2026-10-26',q='Q2 FY27';
  const ledger=reviewedLedger(t,fd,q);
  const row=rowFromIndia({ticker:t,company:'Lumax Industries',quarter:q,filing_date:fd},'STRONG',fd);
  const r=listItem({...row,miss:[],pts:50,ph:'READY'});
  data.ranking.rows.push(reviewCall(row,'IN',[],[],[],ledger));
  data.rows.push(r);
  data.briefs[t]={market:'IN',ticker:t,warnings:[],result:r,ledger,documents:[]};
  await direct.evaluate(x=>{window.data=x},data);
  await direct.addScriptTag({content:bundle.outputFiles[0].text});
  await direct.locator('.cv-reader [aria-label="Commitments and outcomes"]').getByText('Below target').waitFor();
  assert.deepEqual(await direct.evaluate(()=>window.rankingScopes),[t]);
  await direct.locator('[aria-label="Call views"]').getByText('Promises').click();
  await direct.locator('.cv-reader [aria-label="Commitments and outcomes"] b:visible').filter({hasText:'8.2%'}).waitFor();
  await direct.getByRole('searchbox',{name:'Search call reviews'}).fill('');
  await direct.locator('table .cv-ticker').nth(2).waitFor();
  assert.deepEqual(await direct.evaluate(()=>window.rankingScopes),[t,null]);
  console.log('Direct company ranking, missed target, Promises and clearing to full market passed');
  await direct.close();
  const ace=await browser.newPage({offline:true,viewport:{width:390,height:900}});
  ace.setDefaultTimeout(7500);
  await ace.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<style>*{box-sizing:border-box}</style><main></main>'}));
  await ace.goto('https://reader.invalid/watchlists?tab=conviction&view=calls&ticker=ACE');
  const example=fixture(true);
  await ace.evaluate(x=>{window.data=x},example);
  await ace.addScriptTag({content:bundle.outputFiles[0].text});
  await ace.locator('.cv-reader:focus').waitFor();
  const panel=ace.locator('.call-read');
  await panel.getByRole('region',{name:'ACE reporting basis'}).waitFor();
  const body=await panel.innerText();
  for(const s of ['₹50 crore','19.31%','18.65%','₹150 crore in FY28','Sorab Agarwal','9 of 15 transformation patterns with evidence','5 reported · 4 planned'])assert(body.includes(s),s);
  const links=await panel.locator('a').evaluateAll(nodes=>nodes.map(a=>a.href));
  for(const page of [3,4,5,6,12,14])assert(links.includes(example.briefs.ACE.documents[0].url+'#page='+page));
  const jumps=panel.getByRole('navigation',{name:'Read this disclosure'}).getByRole('button');
  for(const [index,target] of ['overview','voices','patterns','sources'].entries()){
   await jumps.nth(index).click();
   await panel.locator('[data-reading="'+target+'"]:focus').waitFor();
   assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  const filter=panel.getByRole('group',{name:'Filter transformation evidence'});
  const items=panel.getByRole('list',{name:'Transformation patterns'}).getByRole('listitem');
  for(const [name,count] of [['Reported',5],['Plans',4],['Risks',1],['All',15]]){
   await filter.getByRole('button',{name:name+' '+count,exact:true}).click();
   assert.equal(await items.count(),count);
   if(name==='Risks')assert.match(await items.first().innerText(),/Steel prices/);
  }
  const sources=panel.getByRole('search',{name:'Selected disclosure'});
  const find=sources.getByRole('searchbox');
  await find.fill('2812');
  await sources.getByText('Equipment segment margin reached 18.65%',{exact:true}).waitFor();
  assert.equal(await sources.locator('a[href$="#page=4"]').count(),1);
  await find.fill('nonexistent amount');
  await sources.getByText(/No match in the saved evidence/).waitFor();
  await sources.getByRole('button',{name:'Clear search'}).click();
  assert.equal(await find.inputValue(),'');
  await ace.close();
  console.log('ACE mobile direct reader, nine patterns, distinct margins, exceptional profit, section jumps and evidence passed');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
