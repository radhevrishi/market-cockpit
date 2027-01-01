import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedFocusResult} from '../gu-focus-evidence';
import {aiFocusRows,noDocResult,quoteInText,type AiCheckResult} from '../gu-ai-check';

const now=new Date('2027-01-02');
const doc={kind:'presentation',filedAt:'2026-12-16',url:'https://example.test/x',title:'Presentation',via:'stored' as const};
const target={market:'IN' as const,ticker:'HNDFDS',company:'Hindustan Foods'};
const row:AiCheckResult={
 ...noDocResult(target,'new',now,''),doc,decision:'ADD',period:'FY27',years:1,metric:'PAT',
 growthLow:34.2,growthHigh:34.2,growthHow:'WORKED_OUT',baseText:'FY26 ₹149 Cr (from the document)',targetText:'₹200 Cr by FY27',
 quoteFound:true,quote:'Our FY27 profit guidance of around INR200 crores and announced project take our gross block to around INR2,500 crores by March 2027.',
};
const ok=(change:Partial<AiCheckResult>,date=now)=>checkedFocusResult({...row,...change},date).decision==='ADD';
test('recompute stored growth from the disclosed base and recheck when fiscal year ends',()=>{
 assert.ok(ok({}));
 for(const change of [{baseText:'FY25 ₹149 Cr'},{baseText:'FY26 ₹150 Cr'},{targetText:'₹210 Cr'},
    {doc:{...doc,filedAt:'2027-02-01'}},{period:'Q1 FY27'},{quoteFound:false},{growthLow:38}]) assert.ok(!ok(change));
 assert.ok(!ok({},new Date('2027-03-31T18:30Z')));
});
test('preserve valid ranges and reject unsupported percentages, reversed bands, plans and below-threshold claims',()=>{
 const stated={period:'FY25-FY29',metric:'REVENUE' as const,years:4,growthHow:'STATED' as const,growthLow:30,growthHigh:35,
 quote:'Our earlier aspiration was to achieve approximately INR1,000 crores in revenue by FY28, supported by our stated target of 30% to 35% revenue CAGR between FY25 and FY29.'};
 assert.ok(ok(stated));
 for(const changes of [{growthHigh:36},{growthLow:35,growthHigh:30},{quote:'We aspire to do 30–35% over the next 4 years.'},
  {quote:'Sales growth guidance is 28%',growthLow:28,growthHigh:28},{quote:'Is management considering 30 to 35%?'}])assert.ok(!ok({...stated,...changes}));
 const text='We are currently investing in our second factory and are about to launch a new product. '.repeat(4);
 assert.ok(!quoteInText(text+'Sales guidance increased to 35%.',text));
});

test('the INDSWFTLAB sales floor is preserved without reviving an earlier PAT target',()=>{
  const [f]=aiFocusRows([{...row,ticker:'INDSWFTLAB',metric:'REVENUE',growthLow:50,growthHigh:50,growthHow:'STATED',
    quote:'We reiterate our full-year guidance of more than 50% revenue growth in FY27.'}],new Set(),()=>({size:null,capText:null}),now);
  assert.equal(f.growthOpen,true);
  assert.match(f.growth!,/more than 50%/);
});
