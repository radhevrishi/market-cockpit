import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GET} from '../../app/api/v1/command-center/early-change/route';
import {isProtectedApi} from '../site-auth';
import {scanEarly,recentFilings,type ArchivedChange} from '../screener/early-change-server';
import {earlySpecialFeed} from '../special-feed-projection';
import {readAccounts} from '../screener/in-extra';
import {addDays,marketDate} from '../exchange-calendar';
import type {SnapshotData} from '../screener/snapshot-cache';

const now=new Date('2027-01-01T04:30:00Z');
const company={t:'AAA',n:'Alpha Manufacturing Ltd',sec:'Industrial',mc:500,pxAt:'2026-12-31','adv$':8};
function snapshot(...rows:unknown[]):SnapshotData {
  return {market:'IN',builtAt:'2026-12-31T12:00:00Z',rows:(rows.length?rows:[company]) as SnapshotData['rows'],meta:{}};
}
const url='https://nsearchives.nseindia.com/corporate/AAA_update.pdf';
const bse='https://www.bseindia.com/xml-data/corpfiling/AttachLive/12345678-0000-0000-0000-123456789abc.pdf';
const text='Commenced commercial production at the new plant.';
const disclosure:ArchivedChange={ticker:'AAA',day:'2026-12-30',title:'Capacity / plant update',text,url,official:true};
const reader=(items:ArchivedChange[])=>({'NSE filings':async()=>({items})});

test('early change is protected and rejects other markets explicitly',async()=>{
  const path='/api/v1/command-center/early-change';
  assert.equal(isProtectedApi(path),true);
  const response=await GET(new Request('https://localhost'+path+'?market=US'));
  assert.equal(response.status,400);
  assert.match(response.headers.get('Cache-Control')??'',/private, no-store/);
});
test('NSE close day, price conflicts, unique symbols and crore units determine eligibility before reading',async()=>{
  const snap=snapshot({...company,mc:5000},...[
    {t:'BIG',mc:5000.1},{t:'MISSING',mc:null},{t:'OLD',pxAt:'2026-11-30'},
    {t:'BOTH',pxConflict:true},{t:'DUP'},{t:'DUP'},{t:'FUTURE',pxAt:'2027-01-02'},
  ].map(p=>({...company,...p})));
  const result=await scanEarly(snap,now,{filings:async(names,from,to)=>{
    assert.deepEqual(names,['AAA']);
    assert.equal(from,addDays('2027-01-01',-179));
    assert.equal(to,'2027-01-01');
    return {items:[disclosure,{...disclosure,ticker:'BIG'}]};
  }});
  const c=result.coverage;
  assert.deepEqual([c.universe,c.eligible,c.overCap,c.missingCap,c.stale,c.conflicts],[8,1,1,1,2,3]);
  assert.equal(result.rows[0].mc,5000);
  assert.equal(result.rows[0].exchange,'NSE');
  assert.equal(result.rows[0].evidence[0].confirmed,true);
});
test('the 180-day IST window ignores future times, invalid dates, unknown issuers and duplicate PDFs',async()=>{
  const first=addDays('2027-01-01',-179);
  const filing={...disclosure,day:first};
  const items=[filing,{...filing,url:url+'?copy=1',day:'2026-12-30'},
    ...['2026-11-31','2027-01-01T04:31:00Z','2027-01-02','2027-01-01T01:00:00',addDays(first,-1)]
      .map((day,i)=>({...disclosure,day,url:url+'?d='+i})),
    {...filing,ticker:'BBB'}, {...filing,ticker:'US:AAA'}, {...filing,url:'javascript:alert(1)'},
    {...filing,text:'Different Industries Limited has informed the Exchange that it won an order.',url:url.replace('AAA','DDD')}];
  const r=await scanEarly(snapshot(),now,reader(items));
  assert.equal(r.coverage.sources[0].count,2);
  assert.equal(r.coverage.events,1);
  assert.equal(r.rows[0].date,first);
});
test('BSE-only requires exact code, dated cap, exchange PDF and no duplicate issuer. Missing coverage remains visible',async()=>{
  const entry={t:'511110',n:'Beta Industries Ltd',day:'2026-12-22',mc:300};
  const report={...disclosure,ticker:entry.t,url:bse};
  const r=await scanEarly(snapshot(),now,{updates:async()=>({items:[
    report,{...report,url:bse.replace('Live','His')},{...report,ticker:'511111'},
    {...report,ticker:'511112'},{...report,ticker:'511113'},{...report,ticker:'511114'},
    {...report,ticker:'511115',url},{...report,ticker:'511116',official:false},
  ]})},[entry,{...entry,t:'511111',n:'Other Co',day:null},{...entry,t:'511112',n:'Alpha Manufacturing Limited'},
    {...entry,t:'511113',n:'Missing',mc:null}]);
  assert.deepEqual(r.coverage.bse,{available:true,observed:4,eligible:1,overCap:0,missingCap:1,stale:1,conflicts:1,unmatchedCodes:1});
  assert.equal(r.coverage.events,1);
  assert.deepEqual(r.rows.map(x=>[x.exchange,x.t]),[['BSE','511110']]);
});
test('current India filings must agree on exchange and timestamp, IST rolls across midnight',async()=>{
  const record={exchange:'NSE',symbol:'AAA',subject:text,attachment_urls:[url],filing_datetime:'2026-12-31T20:00:00Z'};
  const batch=recentFilings({filings:[record,{...record,exchange:'BSE',attachment_urls:[bse],symbol:'511110'},
    {...record,exchange:'BSE',attachment_urls:[bse]},{...record,attachment_urls:[bse]},
    {...record,attachment_urls:['https://www.sec.gov/a.pdf']}]});
  assert.equal(batch.items.length,2);
  const r=await scanEarly(snapshot(),now,{latest:async()=>batch});
  assert.equal(r.rows[0].date,'2027-01-01');
});
test('a generated title alone is insufficient and failed sources stay distinct from zero matches',async()=>{
  const items=[{...disclosure,title:text,text:null}];
  const failure=async()=>{throw Error('offline');};
  const r=await scanEarly(snapshot(),now,{...reader(items),offline:failure,limited:async()=>({items:[],truncated:true})},null);
  assert.deepEqual(r.rows,[]);
  assert.equal(r.coverage.bse.available,false);
  assert.equal(r.coverage.sources[1].available,false);
  assert.equal(r.coverage.sources[2].truncated,true);
  await assert.rejects(scanEarly(snapshot(),now,{all:failure}),/No available archives/);
  await assert.rejects(scanEarly(snapshot({...company,pxAt:null}),now,reader([])),/No usable/);
  await assert.rejects(scanEarly({...snapshot(),market:'US'},now,reader([])),/No India snapshot/);
});
test('special situations projection only admits confirmed, resolved India rows',()=>{
  const issuer={state:'RESOLVED',market:'IN',ticker:'AAA'};
  const final={source_url:url,evidence_state:'CONFIRMED',issuer,provenance:'FILED',event_date:'2026-12-30'};
  const e={event_id:'x',tier:'TIER_1',event_type:'PLANT',primary_filing:{title:text,link:url},final};
  const final_events=[e,{...e,excluded_from_equity_radar:true},{...e,tier:'NOISE'},
    {...e,final:{...final,evidence_state:'PENDING'}},{...e,final:{...final,issuer:{...issuer,market:'US'}}},
    {...e,final:{...final,issuer:{...issuer,state:'UNKNOWN'}}}] as unknown as Parameters<typeof earlySpecialFeed>[0]['final_events'];
  const press=[{...e,primary_filing:{title:text,link:'https://example.test/press'}}] as unknown as typeof final_events;
  assert.equal(earlySpecialFeed({final_events:press},now.getTime()).items[0].official,false);
  assert.deepEqual(earlySpecialFeed({final_events},now.getTime()).items,[{ticker:'AAA',day:'2026-12-30',title:text,url,kind:'PLANT',official:true}]);
});

test('BSE account reads keep the observed cap date, exclude dual listings and reject an incorrect code',async()=>{
  const table=(id:string,label:string)=>'<section id="'+id+'"><tr><th></th><th>Mar 2026</th></tr><tr><td>'+label+'</td><td>12</td></tr></section>';
  const html='<h1>Beta Industries</h1>BSE: 511110 <li><span class="name">Market Cap</span><span class="nowrap value"><span class="number">1,200</span></span></li>'+
    table('profit-loss','Net Profit')+table('balance-sheet','Total Assets');
  const get=async()=>({html,ageMs:3*86400000,cache:'prefetched'});
  const before=Date.now();
  const record=await readAccounts('511110',get);
  assert.equal(record.acc?.bseCode,'511110');
  assert.equal(record.acc?.mc,1200);
  assert.ok([before,Date.now()].map(t=>marketDate('IN',new Date(t-3*86400000))).includes(record.acc?.mcAt??''));
  assert.equal((await readAccounts('511111',get)).acc?.bseCode,undefined);
  assert.equal((await readAccounts('511110',async()=>({html:html+' NSE: BETA'}))).acc?.bseCode,undefined);
  assert.equal((await readAccounts('511110',async()=>({html,cache:'hit'}))).acc?.mcAt,undefined);
});

test('server slices keep a complete issuer together and sort across the slice boundary',async()=>{
  const one=Array.from({length:201},(_,i)=>({...disclosure,url:url.replace('update','update'+i)}));
  const two={...disclosure,ticker:'BBB',url:url.replace('AAA','BBB'),day:'2026-12-31'};
  const r=await scanEarly(snapshot(company,{...company,t:'BBB',n:'Beta Industries'}),now,reader([...one,two]));
  assert.deepEqual(r.rows.map(x=>x.t),['BBB','AAA']);
  assert.equal(r.coverage.events,202);
});

test('existing PDF cache can resolve an award, never a conflicting document or a proposal',async()=>{
  const header='Alpha Manufacturing Ltd has informed the Exchange about Bagging/Receiving of orders/contracts';
  const feed=reader([{...disclosure,text:header}]);
  const proof='Alpha Manufacturing Ltd. The Company has received order worth Rs. 9297.57 million (including taxes) from Customer Ltd.';
  const run=(text:string,link=url)=>scanEarly(snapshot(),now,feed,[],async keys=>{
    assert.equal(keys.length,1);
    return [{text,url:link}];
  });
  const result=await run(proof);
  assert.equal(result.coverage.recovered,1);
  assert.equal(result.rows[0].status,'signal');
  assert.match(result.rows[0].why,/929.757 Cr/);
  for(const [body,link] of [[proof,url+'x'],[proof.replace('Alpha','Delta'),url],[proof+' Backlog Rs 100 crore.',url],
    [proof+' The order is subject to further approval.',url],[proof+' A JV is responsible for execution.',url],[proof.replace('received','not received'),url]]){
    const scan=await run(body,link);
    assert.equal(scan.coverage.recovered,0);
    assert.equal(scan.rows[0].status,'watch');
  }
  const failure=await scanEarly(snapshot(),now,feed,[],async()=>{throw Error()});
  assert.equal(failure.rows[0].status,'watch');
  assert.ok(failure.notes.some(s=>s.includes('Cached order')));
});

test('each Bafna board resolution survives same-PDF grouping and sparse rating notices stay unverified',async()=>{
  const texts=[
    'Resignation of the managing director from the company.',
    'Appointment of a Chief Executive Officer of the company.',
    'Allotment of 21290701 securities pursuant to Preferential Issue.',
  ];
  const batch=texts.map(text=>({...disclosure,text}));
  const r=await scanEarly(snapshot(),now,reader([...batch,batch[1]]));
  assert.equal(r.coverage.events,1);
  assert.deepEqual(r.rows[0].evidence.map(e=>e.kind).sort(),['capital','leadership']);
  assert.equal(r.rows[0].status,'watch');
  const review=async(text:string)=>(await scanEarly(snapshot(),now,reader([{...disclosure,text}]))).rows[0];
  const credit=await review('Revision in Outlook of the Credit Ratings assigned to the bank loan facilities of the Company by ICRA Limited.');
  assert.equal(credit.status,'watch');
  assert.match(credit.why,/direction unverified/);
  assert.equal(credit.evidence[0].confirmed,false);
  assert.equal(await review('Revision in outlook of the credit ratings to negative.'),undefined);
  const purchase=await review('The Board of Directors of the Company in its meeting approved the proposal for acquisition of 90% of the Shares of a Japanese manufacturer, subject to conditions.');
  assert.equal(purchase.status,'watch');
  assert.equal(purchase.evidence[0].kind,'acquisition');
});
