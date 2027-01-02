import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageReferences,bseRefUrl} from '../command-center/bse-index';
import {buildHistory} from '../screener/early-links';
import seed from '../../data/early-history/cross-listings.json';
import links from '../../data/early-history/filing-links.json';
import {GET} from '../../app/api/v1/command-center/early-change/route';
const day='2027-01-02';
const index={day,isins:Object.fromEntries(seed.map(([t,i])=>[t,i])),codes:Object.fromEntries(seed.map(([,i,c])=>[i,c]))};
const url='https://www.bseindia.com/xml-data/corpfiling/AttachLive/12345678-0000-0000-0000-123456789abc.pdf';
test('page references require an exact issuer, exchange link and real dated notice',()=>{
  const read=(html:string)=>pageReferences('AAA',html,new Date(day+'T11:00:00Z'));
  const li='<li class="overflow-wrap-anywhere"><a href="'+url+'" rel="noopener noreferrer">New facility <span class="ink-600 smaller"><time datetime="2026-12-31T19:00:00Z" data-time-since>recent</time></span></a></li>';
  const page='BSE: 123456</span> NSE: AAA</span><div id="company-announcements-tab">'+li+li+'</div>';
  assert.equal(read(page).length,1);
  assert.equal(read(page)[0].day,'2027-01-01');
  assert.equal(read(page)[0].url,bseRefUrl(url.replace('Live','His')));
  for(const value of ['AAA','123456</span>','2026-12-31','www.bseindia.com','company-announcements-tab']){
    assert.deepEqual(read(page.split(value).join('invalid')),[]);
  }
  assert.deepEqual(read(page.split('2026-12-31').join('2027-01-03')),[]);
  assert.equal(bseRefUrl('https://example.com/stockinfo/AnnPdfOpen.aspx?Pname=12345678-0000-0000-0000-123456789abc.pdf'),null);
});
test('all recovered BSE UUIDs use the matching code and a single canonical reference',()=>{
  const source=links.filter(x=>x[4]==='BSE');
  assert.equal(source.length,157);
  const tickers=new Set(source.map(r=>r[0]));
  assert.equal(tickers.size,33);
  for(const t of tickers){
    const found=buildHistory(t,day,index,[]).items;
    for(const entry of source.filter(x=>x[0]===t)){
      const [ticker,isin,code,date,,,link]=entry;
      assert.equal(index.isins[ticker],isin);
      assert.equal(index.codes[isin],code);
      assert.equal(found.filter(x=>x.url===bseRefUrl(link)&&x.date===date).length,1,t);
    }
  }
});
test('history includes both issuers even with no ranked signal, and protects dated evidence',()=>{
  const history=buildHistory('MARSONS',day,index,[]);
  assert.equal(history.code,'517467');
  assert.equal(history.items.filter(x=>x.venue==='Signed copy').length,10);
  assert.ok(history.items.some(x=>x.date==='2024-02-15'&&/transformer orders/.test(x.title)));
  assert.ok(buildHistory('BAFNAPH',day,index,[]).items.some(x=>x.date==='2026-01-23'&&x.title.includes('BB+')));
  assert.ok(buildHistory('MUKKA',day,index,[]).items.some(x=>x.date==='2026-10-09'&&x.title.includes('Oman')));
  assert.equal(buildHistory('MARSONS','2026-12-21',index,[]).items.length,0);
  assert.equal(buildHistory('MARSONS',day,{...index,isins:{MARSONS:index.isins.AAA}},[]).items.length,0);
  assert.equal(buildHistory('MARSONS',day,{...index,day:'2025-01-01'},[]).items.some(x=>x.venue!=='NSE'),false);
});
test('archive links deduplicate, reject future notices and never confer signal status',async()=>{
  const row={date:day,title:'Order',url,venue:'BSE'};
  const a=buildHistory('MARSONS',day,index,[row,{...row,url:url.replace('Live','His')},
    {...row,date:'2027-01-03',url:url.replace('abc','def')},{...row,url:'https://example.org/a.pdf'}]);
  assert.equal(a.items.filter(x=>x.date===day).length,1);
  assert.equal('status' in a.items[0],false);
  for(const q of ['history=','market=US&history=ABC','history=A%2FB','history=A%20B']){
    const r=await GET(new Request('https://example.com/?'+q));
    assert.equal(r.status,400);
  }
});
