import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchIndiaResults,resolveIndiaStatements,saveAnnouncementStatements,restoreAnnouncementStatements} from '../guidance-board/india-results';
import type {GbRecord} from '../guidance-board/types';
import type {BookRow} from '../results-book';
import {RP_CHECK_VERSION,RP_RESULT_KEY,type RpRecord} from '../india-results-pdf';

const ticker='EXAMPLE';
const lookup='https://www.nseindia.com/companies-listing/corporate-filings-financial-results?symbol='+ticker;
function input(fy=2047,q=2){
  const n=fy-1,yr=String(fy).slice(-2),index=q-1;
  const end=[n+'-06-30',n+'-09-30',n+'-12-31',fy+'-03-31'][index];
  const filed=[n+'-08-03',n+'-11-02',fy+'-02-05',fy+'-05-04'][index];
  const period='Q'+q+' FY'+yr;
  const record={id:'a',t:ticker,n:'Example',m:'IN',d:filed,k:'RAISE',src:{u:'https://example.test/guide.pdf',primary:true},
    ch:[{per:'FY'+fy,m:'REVENUE',a:[115,115],b:[100,100],scope:'standalone',quote:'Raised to ₹115 Cr.'}]} as GbRecord;
  const row={t:ticker,q:period,d:filed,fd:filed,reportedEnd:end,cadence:'quarterly',url:lookup,
    salesBasis:'consolidated',reportedSales:300,priorSales:200,reportedPat:20,priorPat:15,sg:50} as BookRow;
  const url='https://nsearchives.nseindia.in/corporate/EXAMPLE_'+filed.split('-').reverse().join('')+'151212_OUTCOME.pdf';
  const pdf={v:1,ck:RP_CHECK_VERSION,ticker,latest_quarter_end_iso:end,filed,source_url:url,basis:'standalone',
    unit:'lakh',sales_curr_cr:20,sales_prev_cr:10,pat_curr_cr:2,pat_prev_cr:-1,eps_curr:2,eps_prev:1,
    extracted_at:filed+'T10:00:00.000Z',quotes:{revenue_line:'Revenue 2,000 1,000',net_profit_line:'Profit 200 (100)',eps_line:'Basic EPS 2 1',
      printed:{revenue_current:2000,revenue_year_ago:1000,net_profit_current:200,net_profit_year_ago:-100,eps_current:2,eps_year_ago:1}}} as RpRecord;
  return {record,row,pdf,url,period,now:filed,end};
}
test('Generic NSE lookup resolves only through a checked same-day issuer PDF, every fiscal quarter through FY2047',async()=>{
  for(let year=2027;year<=2047;year++)for(let q=1;q<=4;q++){
    const {record,row,pdf,url,period,now,end}=input(year,q);
    const found=matchIndiaResults([record],[row],now);
    assert.equal(found.get('a')?.salesCr,null);
    await resolveIndiaStatements([record],found,async keys=>{assert.deepEqual(keys,[RP_RESULT_KEY(ticker,end)]);return [pdf];},now);
    const x=found.get('a')!;
    assert.deepEqual([x.period,x.source,x.salesCr,x.sales,x.patCr,x.pat,x.priorPatCr,x.margin],[period,url,20,100,2,null,-1,null]);
  }
});
test('Reject conflicting scope, stale or future caches, opaque redirects, wrong exchange/ticker, signs and period',async()=>{
  const {record,row,pdf,url,now}=input();
  const read=async (patch:Partial<RpRecord>)=>{
    const found=matchIndiaResults([record],[row],now);
    await resolveIndiaStatements([record],found,async()=>[{...pdf,...patch}],now);
    return found.get('a');
  };
  for(const source_url of [url.replace('EXAMPLE','OTHER'),url.replace('02112046','01112046'),url.replace('nseindia.in','nseindia.in.bad.net'),
      url.replace('151212','271212'),url.replace('https:','http:'),url+'?file=elsewhere','https://www.bseindia.com/filing.pdf'])
    assert.equal((await read({source_url}))?.salesCr,null,source_url);
  for(const patch of [{ck:0},{basis:'consolidated'},{extracted_at:'2046-11-03'},{extracted_at:'2046-11-01'},{extracted_at:'bad'},
      {latest_quarter_end_iso:'2046-06-30'},{quotes:{...pdf.quotes,revenue_line:'Revenue 1000 2000'}}] as Partial<RpRecord>[])
    assert.equal((await read(patch))?.salesCr,null);
  const x=await read({quotes:{...pdf.quotes!,net_profit_line:'Profit 200 100',eps_line:'Basic EPS 2 (1)'}});
  assert.equal(x?.patCr,null);assert.equal(x?.eps,null);assert.equal(x?.salesCr,20);
  assert.equal(matchIndiaResults([record],[{...row,url:'https://www.screener.in/company/EXAMPLE/'}],now).size,0);
});
test('Warm and serialized links survive a verified next-quarter rollover, never a correction or changed disclosure',()=>{
  const {record,row,now}=input(2047,3),next=input(2047,4).row;
  const prior={...row,salesBasis:'standalone' as const};
  const found=matchIndiaResults([record],[prior],now);
  const saved=saveAnnouncementStatements([record],found,now);
  assert.equal(saved.length,1);
  const read=(r=record,b=next,s=saved,today=next.fd)=>restoreAnnouncementStatements([r],[b],new Map(),today,s).get(r.id);
  const x=read();
  assert.equal(x?.retained,true);assert.match(x?.note??'',/At announcement/);
  assert.deepEqual(read(record,next,JSON.parse(JSON.stringify(saved))),x);
  assert.equal(x?.salesCr,300);
  const second=saveAnnouncementStatements([record],new Map([['a',x!]]),next.fd);
  assert.deepEqual(read(record,next,second),x);
  const corrected={...prior,reportedSales:700};
  const newer=matchIndiaResults([record],[corrected],next.fd);
  assert.equal(restoreAnnouncementStatements([record],[corrected],newer,next.fd,saved).get('a')?.salesCr,700);
  for(const b of [{...next,reportedEnd:prior.reportedEnd},{...next,precisionExcluded:true as const},
      {...next,url:lookup+'OTHER'},{...next,q:'Q1 FY48'},{...next,fd:'2047-05-05'},prior])
    assert.equal(read(record,b),undefined);
  for(const r of [{...record,t:'OTHER'},{...record,d:'2047-02-06'},{...record,src:{...record.src,u:'https://example.test/corrected.pdf'}},
      {...record,ch:[{...record.ch[0],scope:'consolidated' as const}]},{...record,ch:[{...record.ch[0],a:[120,120] as [number,number]}]}])
    assert.equal(read(r),undefined);
  assert.equal(read(record,next,saved,'2047-08-01'),undefined);
  assert.equal(read(record,next,[{...saved[0],result:{...saved[0].result,source:lookup+'OTHER'}}]),undefined);
  assert.equal(found.get('a')?.retained,undefined);
});
