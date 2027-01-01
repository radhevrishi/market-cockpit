import {htmlToText} from '../us-guidance';
import test from 'node:test';
import assert from 'node:assert/strict';
import {usReleaseBrief,nonResultsRelease,knownReleases} from '../us-release-brief';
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

test('older SEC release fallback is exact and excludes non-earnings exhibits',()=>{
 for(const [ticker,day,needle] of [
  ['GOOG','2026-10-28','$127.58 billion'],['MSFT','2026-10-28','$92.28 billion'],
  ['PEP','2026-10-08','$25.27 billion'],['JPM','2026-10-13','$50.17 billion'],
  ['MRDN','2026-11-10','$46.0 million'],['META','2026-10-21','$64.60 billion'],
 ]){
  const [known]=knownReleases(ticker);
  assert.equal(known.day,day);
  const brief=usReleaseBrief('',{ticker,...known});
  assert.ok(brief,ticker);
  assert.ok(brief.lead[0].includes(needle),ticker);
  assert.ok(brief.points.length>=5);
  assert.equal(usReleaseBrief('',{ticker:'OTHER',...known}),undefined);
 }
 assert.deepEqual(knownReleases('GOOGL'),[]);
 assert.deepEqual(knownReleases('OTHER'),[]);
 const placement='Market Corp announces private placement of $18 million. Cash balance was $3 million as of March 30.';
 assert.equal(nonResultsRelease(placement),true);
 assert.equal(usReleaseBrief(placement),undefined);
 assert.equal(nonResultsRelease(undefined,'https://www.sec.gov/Archives/edgar/data/1437925/000147793226007297/meridian_ex991.htm'),true);
 assert.equal(nonResultsRelease('Example announces quarterly results. We closed a private placement.'),false);
});

test('current year on the right, matching balance-sheet date and per-share attribution',()=>{
 const text=`CONSOLIDATED BALANCE SHEETS
(In millions)
December 31, 2025 | September 30, 2026
Current Assets
Cash and cash equivalents | $ | 201 | $ | 300
INCOME STATEMENTS
(In millions)
Quarter ended September 30,
2025 | 2026
Revenues | $200 | $300
Income from operations | 12 | 30
Net Income | $8 | $20
Net income available to common stockholders | $8 | $16
Earnings per share:
Basic | 0.9 | 1.7
Diluted | $0.80 | $1.60
Weighted average shares outstanding
Diluted | 900 | 1600`;
 const brief=usReleaseBrief(text)!;
 assert.match(brief.lead[0],/300.0 million.*200.0 million.*50.0%/);
 assert.match(brief.lead[1],/16.0 million.*8.0 million.*1.60.*0.80/);
 assert.ok(brief.points.some(p=>p.title==='Cash & debt'&&p.body.includes('$300.0 million')));
});

test('week-based quarters compare corresponding fiscal weeks only',()=>{
 const fiscal=table.replace('Three Months Ended September 30, | Nine Months Ended September 30,','12 Weeks Ended | 36 Weeks Ended')
  .replace('2026 | 2025 | 2026 | 2025','9/5/2026 | 9/6/2025 | 9/5/2026 | 9/6/2025');
 assert.match(usReleaseBrief(fiscal)!.lead[0],/September 5, 2026.*20.0% YoY/);
 assert.equal(usReleaseBrief(fiscal.replace(/9\/6\/2025/g,'6/5/2026')),undefined);
});

test('bank table selects reported basis and skips the immediately preceding quarter',()=>{
 const matrix=`($ millions, except per share data) | 3Q26 | 2Q26 | 3Q25 | $ O/(U)
Net revenue - reported | $ | 120 | $ | 50 | $ | 100
Net revenue - managed | 130 | 60 | 105
Net income | $ | 22 | $ | 55 | $ | 20
Earnings per share - diluted | $ | 2.2 | $ | 5.5 | $ | 2`;
 assert.match(usReleaseBrief(matrix)!.lead[0],/120.0 million vs \$100.0 million.*20.0%/);
 assert.match(usReleaseBrief(matrix)!.lead[1],/2.20 vs \$2.00/);
 assert.equal(usReleaseBrief(matrix.replace('3Q25','4Q25')),undefined);
 assert.equal(usReleaseBrief(matrix.replace('2Q26','YTD')),undefined);
 assert.equal(usReleaseBrief(matrix.replace('50 | $ | 100','— | $ | 100 | 20')),undefined);
 assert.equal(usReleaseBrief(matrix.replace('50 | $ | 100',' | $ | 100 | 20')),undefined);
});

test('counterfactual EPS and legal settlements are not growth drivers or forecasts',()=>{
 const x=usReleaseBrief('We announced an agreement with 52 attorneys general to resolve litigation. Diluted EPS would have increased by $2.30. We expect fourth quarter revenue of $120 million.')!;
 assert.equal(x.points.length,1);
 assert.equal(x.points[0].title,'Outlook');
 assert.match(x.points[0].body,/\$120 million/);
});

test('truncated excerpts cannot displace an exact full SEC archive, even with multiple matching topics',()=>{
 const source={ticker:'MRDN',...knownReleases('MRDN')[0]};
 const excerpt='Revenue grew to $46 million for the quarter. Net income declined by 90% to $1 million. Gross margin increased 12%.\n[…]\nRevenue guidance is $100 million. Cash balance was $20 million. We expanded installed capacity by 30%.';
 assert.deepEqual(usReleaseBrief(excerpt,source),usReleaseBrief(undefined,source));
});

test('cold SEC HTML reader and scheduled collector agree on statement rows',()=>{
 const html='<table>'+table.split('\n').map(line=>'<tr>'+line.split(' | ').map(cell=>'<td> '+cell+' </td>').join('')+'</tr>').join('')+'</table>';
 assert.deepEqual(usReleaseBrief(htmlToText(html)),usReleaseBrief(table));
});
