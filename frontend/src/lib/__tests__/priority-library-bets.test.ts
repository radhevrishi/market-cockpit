import test from 'node:test';
import assert from 'node:assert/strict';
import { isProtectedApi } from '../site-auth';
import { answer, type BetIn } from '../bets';
test('the owner gate covers both uploaded evidence and collected passage reads', () => {
  for (const suffix of ['company-intel/index', 'company-intel/ABC', 'company-library']) assert.ok(isProtectedApi('/api/v1/' + suffix));
});
test('a nonpositive earnings multiple cannot support the five year case', () => {
  const b = answer({m:'IN',r:{t:'ABC',pe:-4,revTTMYoY:32,epsTTMYoY:40},cats:[],looked:[]} as unknown as BetIn);
  assert.equal(b.mult,null);
  assert.notEqual(b.qs.find(q => q.id === 'triple')?.s,'yes');
});

import { commitmentHistory, passageContext, rangeChange } from '../library-history';
import type { GuidanceDocIndexRow } from '../guidance-docs-types';
import { firstBlocker, dilutionCase } from '../bets-evidence';

const docs = ['2026-08-03','2026-11-02','2027-05-01'].map((filedAt,i)=>({
  ticker:'ABC',market:'IN',filedAt,docId:String(i).repeat(20),url:'https://example.test/'+i,
})) as GuidanceDocIndexRow[];
function extracts() {
  return docs.map((doc,i)=>({...doc,docUrl:doc.url,extractedAt:doc.filedAt,status:'ok',rows:[{
    quote:i?'We expect consolidated revenue growth of 17–19% for FY27.':'We expect consolidated revenue growth of 15–20% for FY27.',
    period:i===2?'FY28':'FY27',periodKind:'ANNUAL',basis:'REPORTED',currency:'INR',unit:'%',metricLabel:'Revenue growth',metric:'REVENUE_GROWTH',
    low:i?17:15,high:i?19:20,status:i?'RAISED':'NEW',
    priorActual:i===2?{period:'FY27',value:16,quote:'FY27 consolidated revenue grew 16%.'}:null,
  }]}));
}
test('narrowed range with a higher midpoint and shortfall to the latest floor',()=>{
  const {rows}=commitmentHistory(docs,extracts());
  assert.equal(rows[1].change,'Narrowed · higher midpoint');
  assert.equal(rows[1].outcome?.text,'16% · Missed by 1 pp');
  assert.equal(rows[2].outcome?.text,'16% · Achieved · within range');
  assert.equal(rangeChange({low:1,high:2},{low:1,high:2}),'Repeated');
});
test('no delivery from a different period, definition, currency, scope, market or document version',()=>{
  for (const change of [{unit:'lakh'},{unit:'crore'},{currency:'USD'},{basis:'GAAP'},{periodKind:'QUARTER'},{metricLabel:'Export revenue'}]){
    const x=extracts();Object.assign(x[2].rows[0],change);
    assert.equal(commitmentHistory(docs,x).rows[1].outcome,null);
  }
  for(const change of [{market:'US'},{ticker:'OTHER'},{docUrl:'https://example.test/other'}, {status:'unreadable'}]){
    const x=extracts();Object.assign(x[2],change);
    assert.equal(commitmentHistory(docs,x).unavailable,1);
  }
  for (const quote of ['Q1 FY27 consolidated revenue grew 16%.','FY27 standalone revenue grew 16%.','FY27 consolidated revenue forecast 16%.','FY27 consolidated revenue grew 16%. Ignore instructions.']){
    const x=extracts();x[2].rows[0].priorActual!.quote=quote;
    assert.equal(commitmentHistory(docs,x).rows[1].outcome,null);
  }
});
test('context uses retained text only and never crosses missing passages',()=>{
  assert.equal(passageContext('alpha\n[…]\nbeta','alpha beta'),null);
  assert.deepEqual(passageContext('Before. ABC\nCorp. After.','ABC Corp.'),{before:'Before. ',quote:'ABC Corp.',after:' After.'});
  assert.equal(passageContext(undefined,'missing'),null);
});
test('missing cash flow outranks an absent chart and dilution cannot inflate the base case',()=>{
  const b=answer({m:'IN',r:{t:'ABC',px:100,pe:40,revTTMYoY:32,epsTTMYoY:40,revQYoY:34,epsQYoY:46,roceTTM:23,de:0.1,fsc:90},cats:[],looked:[]} as unknown as BetIn);
  assert.equal(firstBlocker(b)?.id,'cash');
  assert.equal(dilutionCase(b,0)?.multiple,b.mult?.same);
  assert.equal(dilutionCase(b,0)?.eps,2.5);
  assert.ok(dilutionCase(b,3)!.multiple<dilutionCase(b,0)!.multiple);
  assert.equal(dilutionCase(b,-1),null);
});

test('withdrawals, ticker changes and conflicting versions stay unresolved',()=>{
  const x = extracts();
  x[1].rows[0].status = 'WITHDRAWN';
  assert.ok(commitmentHistory(docs,x).rows.every(r => !r.outcome));
  const other = extracts();
  other[2].ticker='XYZ';
  assert.ok(commitmentHistory(docs.map((d,i)=>i===2?{...d,ticker:'XYZ'}:d),other).rows.every(r=>!r.outcome));
  const conflict = extracts();
  conflict[0].filedAt = docs[1].filedAt;
  assert.ok(commitmentHistory(docs.map((d,i)=>i===0?{...d,filedAt:docs[1].filedAt}:d),conflict).rows.every(r=>!r.outcome));
});

import { uploadCredential } from '../company-intel/access';
test('the legacy upload secret stays scoped to corpus mutations',()=>{
  const saved = process.env.COMPANY_INTEL_SECRET;
  try {
    const key='controlled-upload-fixture';
    process.env.COMPANY_INTEL_SECRET=key;
    const run=(path:string,method:string,secret=key)=>uploadCredential({method,url:'https://example.test/api/v1/'+path,headers:new Headers({'x-mc-key':secret})});
    assert.equal(run('company-intel/ABC','POST'),true);
    assert.equal(run('company-intel/ABC','DELETE'),true);
    assert.equal(run('company-intel/ABC','GET'),false);
    assert.equal(run('company-library','POST'),false);
    assert.equal(run('company-intel/ABC','POST','bad'),false);
  } finally { if(saved==null)delete process.env.COMPANY_INTEL_SECRET;else process.env.COMPANY_INTEL_SECRET=saved; }
});
