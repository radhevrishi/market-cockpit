import test from 'node:test';
import assert from 'node:assert/strict';
import { commitmentHistory } from '../library-history';
import type { GuidanceDocIndexRow } from '../guidance-docs-types';

function delivery(period:string, targetBase:string, actualBase:string, report:string, market:'IN'|'US'='IN', issued='2026-04-04') {
  const docs = [issued, report].map((filedAt,i)=>({
    ticker:'ABC',company:'ABC Machinery',market,filedAt,docId:String(i).repeat(20),url:'https://example.test/'+i,
  })) as GuidanceDocIndexRow[];
  const results = docs.map((doc,i)=>({...doc,docUrl:doc.url,extractedAt:doc.filedAt,status:'ok',rows:[{
    quote:'We expect consolidated revenue growth of 15–20%'+targetBase+' in '+period+'.',
    period,periodKind:period.startsWith('Q')?'QUARTER':'ANNUAL',basis:'REPORTED',currency:market==='IN'?'INR':'USD',
    unit:'%',metricLabel:'Revenue growth',metric:'REVENUE_GROWTH',low:15,high:20,status:'NEW',
    priorActual:i?{period,value:16,quote:period+' consolidated revenue grew 16%'+actualBase+'.'}:null,
  }]}));
  return commitmentHistory(docs,results,Date.parse('2028-01-01')).rows.find(r=>r.doc===docs[0].docId)!.outcome;
}

test('Indian Q2 FY27 only closes after September, even with a matching basis',()=>{
  assert.equal(delivery('Q2 FY27',' sequentially','','2026-05-04'),null);
  assert.equal(delivery('Q2 FY27',' sequentially',' QoQ','2026-09-30'),null);
  assert.equal(delivery('Q2 FY27',' sequentially',' QoQ','2026-10-01')?.text,'16% · Achieved · within range');
  assert.equal(delivery('Q2 FY27',' sequentially',' QoQ','2026-11-02','IN','2026-10-01'),null);
});

test('quarterly growth requires the same explicit baseline on both sides',()=>{
  for (const [target,actual] of [['',''],[' YoY',''],['',' QoQ'],[' YoY',' sequentially'],[' QoQ',' YoY'],[' YoY and QoQ',' YoY']]) {
    assert.equal(delivery('Q2 FY27',target,actual,'2026-11-01'),null);
  }
  assert.ok(delivery('Q2 FY27',' year-over-year',' YoY','2026-11-01'));
});

test('calendar periods, March fiscal year ends and unverified US fiscal calendars stay separate',()=>{
  assert.equal(delivery('FY27','','','2027-03-31'),null);
  assert.ok(delivery('FY27','','','2027-04-01'));
  assert.equal(delivery('FY27',' sequentially','','2027-04-01'),null);
  assert.equal(delivery('FY27','','','2027-04-01','US'),null);
  assert.equal(delivery('Q2 CY2026',' YoY',' YoY','2026-06-30','US'),null);
  assert.ok(delivery('Q2 CY2026',' YoY',' YoY','2026-07-01','US'));
  assert.equal(delivery('CY26','','','2026-12-31','US'),null);
  assert.ok(delivery('CY26','','','2027-01-01','US'));
});
