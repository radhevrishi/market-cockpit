import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bseArchiveRows} from '../command-center/bse-archive';
import {linkedCodes,uniqueScripCodes,recoveredNotices,signedCopy} from '../screener/early-history';
import {earlyMatches,START} from '../command-center/early-view';
import {scanEarly} from '../screener/early-change-server';
import {earlyChange} from '../screener/early-change';
import type {SnapshotData} from '../screener/snapshot-cache';
import probes from './fixtures/early-change-disclosures.json';
import seed from '../../data/early-history/cross-listings.json';
import reviews from '../../data/early-history/project-reviews.json';

const day='2027-01-02',now=new Date(day+'T11:00:00Z');
const url='https://www.bseindia.com/xml-data/corpfiling/AttachLive/12345678-0000-0000-0000-123456789abc.pdf';
const text='Commenced commercial production at the new plant.';
const isin='INE144J01027',code='533022',index={day,isin,isins:{AAA:isin},codes:{[isin]:code}};
function snapshot(date:string,t='AAA',mc=500):SnapshotData{
  return {market:'IN',builtAt:date+'T01:00:00Z',rows:[{t,mc,pxAt:date,n:'Alpha Manufacturing Ltd','adv$':8}] as SnapshotData['rows'],meta:{}};
}
test('only unambiguous exact BSE instrument mappings survive and expire',()=>{
  const base={exchange:'BSE',segment:'BSE_EQ',instrument_key:'BSE_EQ|'+isin,isin,exchange_token:code};
  assert.deepEqual(uniqueScripCodes([base,base]),index.codes);
  assert.deepEqual(uniqueScripCodes([base,{...base,exchange_token:'555555'}]),{});
  assert.deepEqual(uniqueScripCodes([{...base,exchange:'NSE'},{...base,instrument_key:'BSE_EQ|BAD'}]),{});
  assert.equal(linkedCodes(index,day).get(code),'AAA');
  assert.equal(linkedCodes({...index,isins:{AAA:isin,BBB:isin}},day).size,0);
  assert.equal(linkedCodes(index,'2027-02-02').size,0);
  assert.equal(linkedCodes(index,'2027-01-01').size,0);
});
test('BSE archive retains the earliest instant in IST, rejecting wrong venue, malformed and future notices',()=>{
  const f={exchange:'BSE',attachment_urls:[url],symbol:code,subject:text,filing_datetime:'2027-01-01T22:00:00Z'};
  const rows=bseArchiveRows({filings:[f,{...f,filing_datetime:'2027-01-01T20:00:00Z'}, {...f,filing_datetime:'2027-01-01T17:00:00'},
    {...f,symbol:'AAA'},{...f,exchange:'NSE'},{...f,filing_datetime:'2027-01-03T11:00:00Z'},{...f,attachment_urls:['https://example.org/a.pdf']}]},now);
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].slice(2,5),[code,'2027-01-01T20:00:00.000Z',day]);
});
test('BSE aliases merge once and refuse incorrect issuers or a stale map',async()=>{
  const row={ticker:code,day,title:text,url,official:true,issuer:'Alpha Manufacturing Ltd'};
  const read=(issuer:string,date=day)=>scanEarly(snapshot(day),now,{'BSE archive':async names=>{
    assert.equal(names.includes(code),date===day);
    return {items:[{...row,issuer},{...row,issuer,url:url.replace('Live','His')}]};
  }},[],undefined,undefined,{...index,day:date});
  const result=await read(row.issuer);
  assert.equal(result.coverage.linkedDocs,1);
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].t,'AAA');
  assert.equal(result.rows[0].evidence.length,1);
  assert.equal((await read('Another Company Limited')).rows.length,0);
  assert.equal((await read(row.issuer,'2026-10-25')).rows.length,0);
  assert.deepEqual(earlyMatches(result,{...START,status:'priority'}).funnel,{recent:1,confirmed:0,pairs:0});
  assert.ok(result.rows[0].research?.blocked?.includes('Promoter pledge unverified'));
});
for(const {company,asOf,expected} of probes.filter(r=>r.company.t==='517467')){
  test('historical BSE adapter · '+asOf+' · '+expected,async()=>{
    const e=company.events[0];
    assert.ok(signedCopy(company.t,company.n,asOf,e.url));
    assert.equal(signedCopy(company.t,company.n,'2020-01-01',e.url),undefined);
    assert.equal(signedCopy(company.t,company.n,asOf,e.url.replace('.pdf','x.pdf')),undefined);
    assert.equal(signedCopy(company.t,'Different issuer',asOf,e.url),undefined);
    const replay=await scanEarly(snapshot(asOf,'OTHER',6000),new Date(asOf+'T11:00Z'),{
      archive:async()=>({items:[{ticker:company.t,day:asOf,title:'untrusted',text:'Orders cancelled',url:e.url,official:true}]})
    },[{...company,day:company.mcAt}]);
    assert.equal(replay.rows[0]?.status??'none',expected);
    assert.equal(replay.rows[0]?.research?.priority??false,false);
  });
}
test('OCR noise, non-cash exchanges, compliance and circulars do not qualify',()=>{
  for(const title of ['Appointment of auditors pursuant to CIR/CFD/CMD/27/2019','Preferential issue in lieu of Equ ity shares','Statement of deviation on rights issue']){
    const rows=earlyChange([{t:'AAA',n:'Alpha',mc:200,mcAt:day,events:[{date:day,title,url,source:'BSE',primary:true}]}],day);
    assert.deepEqual(rows,[]);
  }
});
test('dated supplements have exact ISIN, announcement, original link and no early review leakage',async()=>{
  const idx={day,isins:Object.fromEntries(seed.map(([t,i])=>[t,i])),codes:index.codes};
  const names=[...new Set(reviews.map(r=>r.t))];
  const {items}=recoveredNotices(names,'2026-07-07',day,idx);
  for(const r of reviews)assert.ok(items.some(e=>e.ticker===r.t&&e.url?.endsWith('/'+r.doc)),r.doc);
  assert.equal(recoveredNotices(names,'2026-07-07',day,index).items.length,0);
  assert.equal(recoveredNotices(names,'2026-07-07','2026-12-31',idx).items.length,0);
  assert.equal(recoveredNotices(names,day,day,idx).items.length,0);
  for(const [t,n] of Object.entries({
    "AARON": "Aaron Industries Limited",
    "CUBEXTUB": "Cubex Tubings Limited",
    "DEVX": "Dev Accelerator Limited",
    "KRYSTAL": "Krystal Integrated Services Limited",
    "MUKKA": "Mukka Proteins Limited",
    "SOUTHWEST": "South West Pinnacle Exploration Limited",
    "SRM": "SRM Contractors Limited",
    "VIVIANA": "Viviana Power Tech Limited"
})){
    const snap=snapshot(day,t);
    snap.rows[0].n=n;
    const batch=items.filter(e=>e.ticker===t&&reviews.some(r=>r.t===t&&e.url?.endsWith('/'+r.doc)));
    const result=await scanEarly(snap,now,{exchange:async()=>({items:batch})});
    assert.ok(result.rows[0],t);
    const row=result.rows[0],capital=row.evidence.find(x=>x.kind==='capital');
    assert.ok(row.evidence.some(e=>e.review),t);
    assert.equal(row.research?.priority,false);
    if(t==='MUKKA'||t==='DEVX')assert.ok((capital?.amountCr??100)<12,t);
    if(t==='CUBEXTUB'||t==='SRM'||t==='KRYSTAL')assert.equal(capital?.confirmed,false,t);
  }
});
