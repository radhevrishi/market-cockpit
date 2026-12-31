import test from 'node:test';
import assert from 'node:assert/strict';
import { scanCall } from '../call-brief';
import { numericGuidance, callNumbers } from '../call-numbers';
import { reviewCall, type Document } from '../call-review';
import type { BookRow } from '../results-book';
import type { StoredDoc } from '../guidance-docs-store';
import type { GuidanceExtractResult, ExtractedGuidance } from '../guidance-docs-types';
import { matchesSource } from '../call-source';

const filing = {
  ticker:'ABC', docId:'0123456789abcdef0123', kind:'TRANSCRIPT' as const,
  filedAt:'2026-07-23T12:00:00Z', url:'https://www.bseindia.com/xml-data/corpfiling/AttachHis/01234567-89ab-cdef-0123-456789abcdef.pdf',
};
const stored:StoredDoc={...filing,market:'IN',sourceHost:'www.bseindia.com',company:'ABC Ltd',title:'Quarterly call',
  collector:'fixture',textChars:0,collectedAt:'2026-07-24T11:00:00Z'};
const extract:GuidanceExtractResult={market:'IN',ticker:filing.ticker,docId:filing.docId,docUrl:filing.url,docKind:filing.kind,
  filedAt:filing.filedAt,company:'ABC Ltd',extractedAt:'2026-07-25T10:00:00Z',model:null,status:'ok',rows:[],dropped:0};
test('doc ID alone cannot bind a transcript or extract to an issuer, market, filing date or URL',()=>{
  for(const record of [stored,extract]){
    assert.equal(matchesSource('IN',filing,record),true);
    assert.equal(matchesSource('US',filing,record),false);
    assert.equal(matchesSource('IN',{...filing,ticker:'ABCD'},record),false);
    assert.equal(matchesSource('IN',{...filing,docId:'aaaaaaaaaaaaaaaaaaaa'},record),false);
    assert.equal(matchesSource('IN',{...filing,kind:'RESULTS_RELEASE'},record),false);
    assert.equal(matchesSource('IN',{...filing,filedAt:'2026-07-24'},record),false);
    assert.equal(matchesSource('IN',{...filing,url:'https://www.bseindia.com/other.pdf'},record),false);
  }
  assert.equal(matchesSource('IN',{...filing,ticker:null},{...stored,ticker:null}),false);
});
test('equivalent BSE viewer and canonical attachment are one document',()=>{
  const docUrl='https://www.bseindia.com/stockinfo/AnnPdfOpen.aspx?Pname=01234567-89ab-cdef-0123-456789abcdef.pdf';
  assert.equal(matchesSource('IN',filing,{...extract,docUrl}),true);
});

const issuer={t:'ABC',url:'https://example.test/filing.pdf',salesBasis:'consolidated',q:'Q2 FY27',fd:'2026-10-25',sq:[100,100,100,110,110,130],sg:30,reportedSales:130} as BookRow;
const statement='Q2 FY27 consolidated revenue growth of 25% YoY';
const guide:ExtractedGuidance={metric:'REVENUE_GROWTH',metricLabel:'Revenue growth',low:25,high:null,period:'Q2 FY27',
  periodKind:'QUARTER',unit:'%',currency:'INR',status:'NEW',basis:'REPORTED',quote:statement,confidence:1};
const doc=(g:Partial<ExtractedGuidance>={},day='2026-07-23'):Document=>({kind:'TRANSCRIPT',day,url:filing.url,rows:[{...guide,...g}]});

test('scored growth comparison shows the actual figure, target and signed percentage-point gap',()=>{
  const result=reviewCall(issuer,'IN',[doc()]);
  const display=callNumbers(result,4);
  assert.equal(display.score,'10 / 10');
  assert.match(display.detail,/Q2 FY27.*\+5 pp/);
  assert.match(display.text??'',/25%.*30%/);
  const missed=callNumbers(reviewCall({...issuer,sg:0},'IN',[doc()]),4);
  assert.equal(missed.score,'0 / 10');
  assert.match(missed.detail,/-25 pp/);
});

test('an explicit conflicting period or currency in extracted guidance cannot prove quarterly delivery',()=>{
  for(const g of [{quote:statement.replace('Q2','Q1')},{quote:statement.replace('Q2 FY27','FY27')},{currency:'USD'},
    {quote:statement.replace('consolidated','standalone')},{quote:statement.replace('consolidated','organic')}]){
    const a=reviewCall(issuer,'IN',[doc(g)]);
    assert.equal(a.parts[4].available,0,JSON.stringify(g));
    assert.equal(a.comparisons.length,0);
  }
});
test('cancelled or ambiguous ledger commitments stay visible for review and never earn points',()=>{
  for(const text of [statement+' cancelled',statement+' withdrawn',statement+' for Q3 FY27',statement+'?',statement.replace('YoY','QoQ')]){
    const a=reviewCall(issuer,'IN',[],[],[{day:'2026-07-23',text,url:filing.url}]);
    assert.equal(a.parts[4].available,0,text);
    assert.equal(a.targetsOnFile[0]?.text,text);
    assert.equal(callNumbers(a,4).score,null);
  }
});
test('numeric context preserves units, drops questions and duplicates, and does not invent an outcome',()=>{
  const source=doc({period:'FY27',periodKind:'ANNUAL',quote:'Our FY27 capacity target is 150 MW.',metric:'OTHER'},'2026-10-26');
  const question=doc({quote:'Could the capacity be 230 MW?'},'2026-10-26');
  assert.deepEqual(numericGuidance([source,question,source,{...source,url:''}]).map(x=>x.text),['Our FY27 capacity target is 150 MW.']);
  const a=reviewCall(issuer,'IN',[source,question]);
  assert.equal(callNumbers(a,4).score,null);
  assert.equal(a.parts[1].available,0);
});
test('source excerpts split reported results, outlook and delay, excluding analyst questions',()=>{
  const text='Revenue climbed 13% in our last quarter. We expect sales growth of 15% for FY27. Could you confirm sales growth of 99%? Construction was delayed by 140 days. Revenue climbed 13% in our last quarter.';
  const {entries}=scanCall(text,false);
  assert.equal(entries.filter(x=>x.text.includes('13%')).length,1);
  assert.ok(entries.every(x=>!x.text.includes('99%')));
  assert.equal(entries.find(x=>x.text.includes('13%'))?.kind,'Reported');
  assert.equal(entries.find(x=>x.text.includes('15%'))?.kind,'Outlook');
  assert.equal(entries.find(x=>x.text.includes('140 days'))?.kind,'Risk');
  assert.ok(entries.filter(x=>x.kind!=='Reported').every(x=>!x.ids.length&&!x.stages.length));
});
test('speakerless transcript excerpts and an input limit are both disclosed',()=>{
  const brief=scanCall('Revenue growth was 15% this quarter. '+' '.repeat(160100)+' Margin was 82%.');
  assert.equal(brief.limited,true);
  assert.equal(brief.entries[0].kind,'Excerpt');
  assert.equal(brief.entries[0].speaker,'');
  assert.ok(brief.entries.every(x=>!x.text.includes('82%')));
});
