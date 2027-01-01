import test from 'node:test';
import assert from 'node:assert/strict';
import {usReleaseBrief} from '../us-release-brief';
import {validateDoc} from '../guidance-docs-store';

const table=`CONDENSED CONSOLIDATED STATEMENTS OF OPERATIONS
(In thousands, except per share amounts)
Three Months Ended September 30, | Nine Months Ended September 30,
2026 | 2025 | 2026 | 2025
Revenue, net | $ | 240,000 | $ | 200,000 | $ | 350,000 | $ | 390,000
Income from operations | 48,000 | 20,000 | 10,000 | 50,000
Net income (loss) | 20,000 | (5,000) | 12,000 | 1,000
Earnings per share—diluted | 0.53 | (0.15) | 0.88 | 0.08`;

test('release uses the quarter columns and does not invent growth from a loss',()=>{
 for(const data of [table,table.split(' | ').join('\n')]){
  const brief=usReleaseBrief(data);
  assert.ok(brief);
  assert.match(brief.lead[0],/240.0 million vs \$200.0 million \(\+20.0% YoY\)/);
  assert.match(brief.lead[1],/20.0 million vs −\$5.0 million. Diluted EPS \$0.53 vs −\$0.15/);
  assert.doesNotMatch(brief.lead[1],/%/);
  assert.match(brief.points[2].body,/20.0% vs 10.0% \(\+10.0 pp YoY\)/);
 }
});

test('rejects uncertain periods, cells, scale and currencies rather than inferring a comparison',()=>{
 for(const data of [
  table.replace('2026 | 2025','2025 | 2026'),table.replace('Three Months','Six Months'),
  table.replace('September 30','January 1'),table.replace('240,000','240,00'),table.replace('200,000','[…]'),
  table.replace('thousands','billions'),table.replace('In thousands','Canadian dollars in thousands'),
 ])assert.equal(usReleaseBrief(data),undefined,data);
});

test('release language stays separate from call claims, forward plans, boilerplate and unsupported topics',()=>{
 const text='Revenue was $86 million for the quarter.\nThe full-year revenue guidance increased to $350 million.\nThe company expects to expand manufacturing capacity by 30%.\nSafe Harbor Statement\nPotential delays could jeopardize $20 million of orders.';
 const brief=usReleaseBrief(text)!;
 assert.deepEqual(brief.points.map(p=>[p.title,p.kind]),[['Growth','Reported'],['Outlook','Outlook']]);
 assert.equal(usReleaseBrief('The company will host a conference call to discuss results.'),undefined);
 assert.equal(usReleaseBrief('Guidance\nRevenue of $350 million for 2027.')?.points[0].kind,'Outlook');
});

test('KNSA exact SEC fallback shows the filed results, revised product guidance and clinical timing separately',()=>{
 const source={ticker:'KNSA',day:'2026-10-27',url:'https://www.sec.gov/Archives/edgar/data/1730430/000173043026000037/knsa-ex99d1.htm'};
 const brief=usReleaseBrief(undefined,source)!;
 assert.match(brief.lead[0],/286.0 million.*58.1%/);
 assert.match(brief.lead[1],/47.3 million.*0.56/);
 assert.ok(brief.points.some(p=>p.title==='Margins'&&p.body.includes('19.0% vs 13.3%')));
 assert.ok(brief.points.some(p=>p.kind==='Outlook'&&p.body.includes('ARCALYST')&&p.body.includes('$980 million')));
 assert.ok(brief.points.some(p=>p.kind==='Outlook'&&p.body.includes('Phase 3')));
 assert.ok(!brief.points.some(p=>p.title==='Order book'||p.title==='Capacity'));
 for(const change of [{ticker:'OTHER'},{day:'2026-10-28'},{url:source.url+'?revision=2'}]){
  assert.equal(usReleaseBrief(undefined,{...source,...change}),undefined);
 }
});

test('new EDGAR releases are summarized before guidance passages are shortened',()=>{
 const input={docId:'f'.repeat(20),market:'US',ticker:'DEMO',company:'Demo',kind:'RESULTS_RELEASE',
  title:'Earnings release',url:'https://www.sec.gov/Archives/edgar/data/1/ex99.htm',
  sourceHost:'www.sec.gov',filedAt:'2026-10-25',text:'Dividend guidance is unchanged.\n'.repeat(1500)+table};
 const result=validateDoc(input,'edgar');
 assert.equal(result.ok,true);
 assert.equal(result.doc.callVoice,undefined);
 assert.equal(result.doc.callScan,undefined);
 assert.match(result.doc.releaseBrief!.lead[0],/240.0 million/);
});
