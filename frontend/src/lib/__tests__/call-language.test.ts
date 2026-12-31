import test from 'node:test';
import assert from 'node:assert/strict';
import {CALL_SCAN_VERSION,headlineFigures,financialPhrases,growthDifferences,scanCall} from '../call-brief';
import {callNumbers,numericGuidance} from '../call-numbers';
import {reviewCall,type Document} from '../call-review';
import type {BookRow,ListItem} from '../results-book';

const menon="There will be more than 30% growth for this year, FY27, and similarly in '27-'28 also we expect, if all the things are in place, it will be more than 30% again, with the growth drivers are basically domestic and whatever export that USA exports are growing rapidly.";
const question='And my second question was that, if we look at the other expenses in FY26, our sales promotion expenses within the other expenses segment increased from around INR 4.7 crores to INR 8.15 crores.';
const restatement='In the previous con call, you mentioned that you expect the Zambia business to deliver a revenue of $25 million.';
const menonResults='EBITDA has increased by 103.8% then PBT by 123%, PAT by 117%, and similarly EPS also has -- there is a growth of 117% over last year with cash and bank balance including mutual funds is INR 25.69 crores- plus.';
test('MENONBE outlook includes explicit current export momentum as a mention only',()=>{
 const scan=scanCall([question,menon,restatement].join(' '));
 assert.equal(scan.version,CALL_SCAN_VERSION);
 assert.equal(scan.entries.length,1);
 assert.equal(scan.entries[0].kind,'Outlook');
 assert.equal(scan.entries[0].text,menon);
 assert.deepEqual(scan.entries[0].ids,[10]);
 assert.deepEqual(scan.entries[0].stages,[]);
 assert.deepEqual(financialPhrases(menon),[]);
 for(const text of ['We expect that USA exports are growing rapidly.', 'We hope exports will increase by 20%.',
  'Our industry exports are growing rapidly.', 'USA exports are not growing rapidly.', 'If exports are growing rapidly, profits might rise.',
  'You mentioned that USA exports are growing rapidly.',menon.replace('are growing rapidly','will grow rapidly')]){
   assert.deepEqual(scanCall(text).entries.flatMap(e=>e.ids),[],text);
 }
});
test('MENONBE reports profit, per-share growth and liquid balances on separate bases',()=>{
 const phrases=financialPhrases(menonResults);
 assert.equal(phrases.length,5);
 assert.equal(phrases[2],'PAT by 117%');
 assert.match(phrases[4],/including mutual funds is INR 25.69 crores- plus/);
 assert.deepEqual(growthDifferences(phrases,{pg:114.3} as ListItem),['Graded profit +114.3% YoY · Call PAT +117%']);
 assert.deepEqual(growthDifferences(phrases,{pg:117} as ListItem),[]);
 assert.deepEqual(growthDifferences(phrases,{pg:110,turn:'profit'} as ListItem),[]);
});
test('SSWL export revenue stays separate from company growth, Kross future utilisation stays outlook',()=>{
 const sswl='REVENUE Q1 (year not stated): After a soft first quarter, export revenue grew 69% Y-o-Y in Q2 to reach INR187 crores, taking H1 export revenue to INR314 crores, a growth of 16% Y-o-Y.';
 const kross='The investments we have made in the capacity expansion and operational capabilities are beginning to support our growth, and we expect the utilization of these expanded capacities to improve over the coming quarters.';
 assert.deepEqual(scanCall(sswl,false).entries[0].ids,[10]);
 assert.deepEqual(financialPhrases(sswl),['export revenue grew 69% Y-o-Y']);
 assert.deepEqual(growthDifferences(financialPhrases(sswl),{sg:30} as ListItem),[]);
 const outlook=scanCall(kross,false).entries[0];
 assert.equal(outlook.kind,'Outlook');
 assert.deepEqual(outlook.ids,[]);
});
test('later Q&A retains one excerpt per matched pattern even beyond the ordinary financial budget',()=>{
 const hits=['Operating margins expanded','We entered CDMO','Our net debt declined','We adopted robotics','We doubled capacity','We added new customers','A new parent company took over','We completed the acquisition','Product mix improved','We entered new markets','Exports increased','Utilisation rose','Recurring revenue grew','Market share rose','We turned profitable'];
 const filler=Array.from({length:4200},(_,i)=>'Sales increased by 15% for location '+i+'.').join(' ');
 assert.ok(filler.length>160000);
 const result=scanCall(filler+' '+hits.join('. ')+'. The order was cancelled.',false);
 assert.equal(result.limited,true);
 assert.deepEqual([...new Set(result.entries.flatMap(e=>e.ids))].sort((a,b)=>a-b),hits.map((_,i)=>i));
 assert.ok(result.entries.some(e=>e.kind==='Risk'&&e.text.includes('cancelled')));
 assert.ok(result.entries.length<40);
});
test('cash amounts and margin changes retain units and directions, mixed periods and ranges stay unpaired',()=>{
 const r={sg:21,pg:50} as ListItem;
 assert.deepEqual(financialPhrases('Cash and bank balances stood at Rs. 45.7 lakh.'),['Cash and bank balances stood at Rs. 45.7 lakh']);
 assert.deepEqual(financialPhrases('Operating margin expanded by 240 basis points.'),['Operating margin expanded by 240 basis points']);
 assert.deepEqual(financialPhrases('Adjusted EBITDA margin rose by 150 bps.'),['Adjusted EBITDA margin rose by 150 bps']);
 assert.deepEqual(growthDifferences(financialPhrases('Consolidated revenue fell by 12% YoY.'),r),['Graded sales +21% YoY · Call sales -12%']);
 for(const text of ['Revenue rose to 12% YoY.','Adjusted PAT grew by 80% YoY.', 'PAT grew 17% QoQ.', 'EPS increased by 10% YoY.', 'Operating profit grew 70% YoY.', 'Profit margin grew 20% YoY.', 'PAT grew by 18%.', 'Sales grew 1% YoY and sales grew 2% YoY.']){
  assert.deepEqual(growthDifferences(financialPhrases(text),r),[],text);
 }
 for(const text of ['We will increase revenue by 25%.','Revenue grew by 10% to 15%.','Sales rose 10%–20%.','Management expects PAT to increase by 20%.',question,restatement]){
  assert.deepEqual(financialPhrases(text),[],text);
 }
});
test('numeric context excludes analyst restatements, preserves units and includes complete qualifiers',()=>{
 const make=(quote:string,day:string)=>({day,kind:'TRANSCRIPT',url:'https://example.test/filing',rows:[{period:'FY27',quote,status:'NEW'}]} as Document);
 const valid='Our FY27 capacity target is 1.8 MTPA.';
 const long='The target includes '+('many different suppliers, '.repeat(13))+'totalling INR 25 lakh, subject to approval.';
 const docs=[make(valid,'2026-04-04'),make(question,'2026-04-04'),make(restatement,'2026-04-04'),make(long,'2026-04-05')];
 assert.deepEqual(numericGuidance(docs).map(x=>x.text),[long,valid]);
});
test('two forecasts of the same result preserve both statements and score the latest once',()=>{
 const r={fd:'2026-11-01',q:'Q2 FY27',url:'https://example.test/filing.pdf',salesBasis:'consolidated',sg:20,sq:[100,100,100,100,100,120],t:'ABC'} as BookRow;
 const previous=(day:string,value:number)=>({kind:'TRANSCRIPT',day,url:'https://example.test/'+day,rows:[{metric:'REVENUE_GROWTH',metricLabel:'Revenue growth',period:'Q2 FY27',periodKind:'QUARTER',unit:'%',currency:'INR',basis:'REPORTED',status:'NEW',low:value,high:null,quote:'Q2 FY27 consolidated revenue growth of '+value+'% YoY'}]} as Document);
 const row=reviewCall(r,'IN',[previous('2026-07-20',30),previous('2026-05-01',10)]);
 const numbers=callNumbers(row,4);
 assert.equal(numbers.score,'0 / 10');
 assert.equal(row.comparisons.length,1);assert.equal(row.targetsOnFile.length,2);
 assert.match(numbers.text??'',/30% target.*20% actual/);
});
test('MENONBE management export share and previous projection stay together with no driver credit',()=>{
 const actual='But how we are seeing in reality, export has remained at 34%, 35%.';
 const prior='We had predicted it will grow around 38% to 40%, but at the same time the domestic market also has picked up.';
 const entries=scanCall(menon+' '+actual+' '+prior).entries;
 const review=entries.find(x=>x.kind==='Risk')!;
 assert.equal(review.text,actual+' '+prior);
 assert.deepEqual(review.ids,[]);
 assert.deepEqual(review.stages,[]);
 const text='And if you see the results, particularly on a consolidated basis, the total income of the company for this quarter has a growth of 58.60% over last year same quarter.';
 const phrases=financialPhrases(text);
 assert.match(phrases[0],/total income.*58.60%/);
 assert.deepEqual(growthDifferences(phrases,{sg:55} as ListItem),[]);
});
test('a moderator introduction overrides an analyst inference and land purchases are not corporate acquisitions',()=>{
 const text='Moderator: We will take the next question from Athul Joby. Please go ahead. Athul Joby: Revenue grew 300% YoY. Arun Aradhye: '+('We are discussing this point. '.repeat(60))+'Revenue grew 15% YoY. Athul Joby: Our margin expanded by 10 bps. Arun Aradhye: We completed acquisition of 40 acres of land for the facility.';
 const entries=scanCall(text).entries;
 assert.ok(entries.some(x=>x.text.includes('15%')));
 assert.ok(entries.every(x=>x.speaker!=='Athul Joby'&&!x.ids.includes(7)));
});
test('secondary transactions, recycled inputs, sector trends and combined segments are not issuer inflections',()=>{
 for(const line of [
  'Two service business acquired by Ikon and Two95 International.',
  "During H1'27, the scrap utilisation increased by more than 10% year-on-year, reducing the carbon footprint in our operations.",
  'New Country Development and Exports grew 17%.',
  "India's contract manufacturing sector continues to benefit from rising consumption, premiumization and the growing preference among brands for outsourcing.",
 ])assert.deepEqual(scanCall(line,false).entries.flatMap(e=>e.ids),[],line);
 assert.deepEqual(scanCall('Our company was acquired by a new controlling shareholder.',false).entries[0].ids,[6]);
 assert.deepEqual(scanCall('Plant utilisation increased to 85%.',false).entries[0].ids,[11]);
});
test('lower credit costs, deposit costs and bad loan ratios are not deterioration',()=>{
 const scan=scanCall('Our cost of deposits declined 3 basis points during the quarter. Our GNPA was at 1.16%, declining 30 bps YOY and 12 bps QOQ; NNPA at 0.35%, declining 9 bps. Our credit cost declined by 20 basis points. Our cost‑to‑assets declined further to 2.14%. Credit costs declined, but revenue declined 10%.',false);
 assert.deepEqual(scan.entries.filter(e=>e.kind==='Risk').map(e=>e.text),['Credit costs declined, but revenue declined 10%.']);
});
test('company title and registered office footer do not replace the speaking executive',()=>{
 const speaker='Harish Shekar - ED & CFO, Siemens Energy India Limited:';
 const body=['Moderator: Welcome to the call.',speaker,'Our reported operating margin improved from 18% to 21.7%.','Regd. Off: 7th Floor, Mumbai','Our exports grew 20%.','Moderator: Thank you.','Regd. Off: 7th Floor, Mumbai',speaker,'Thank you for listening to the prepared remarks. '.repeat(34),'Our sales grew 20%.','Moderator: We now close.'].join('\n');
 const entries=scanCall(body).entries.filter(e=>e.ids.length);
 assert.deepEqual(entries.map(e=>e.speaker),['Harish Shekar','Harish Shekar']);
});

test('long-range aspirations are outlook and scoped amounts retain their subject',()=>{
 const plan='We remain focused on our Vision 2029, which is to achieve revenue of INR1,000 crores, revenue CAGR above 25% and profitability CAGR above 33%.';
 assert.equal(scanCall(plan).entries[0]?.kind,'Outlook');
 for(const line of [plan,'Garmenting reported a revenue of INR577 crores, which is a growth of 9%.','Moving on to advanced material, this business reported a record revenue of INR805 crores, up 81%.','Phase Transfer Catalyst, it recorded revenue of INR311 million, registering an 11% sequential growth.']){
  assert.deepEqual(financialPhrases(line),[]);
 }
});

test('negated delays and earlier projections stay out of current risk and actuals',()=>{
 const body='None of them are facing any delay penalties. We should not have any substantial risk in terms of any delay in any of the projects. So initially, we used to project EBITDA margins between 35% to 40%. The new plant was delayed until May 2028.';
 const rows=scanCall(body,false).entries;
 assert.equal(rows.length,1);
 assert.equal(rows[0].kind,'Risk');
 assert.match(rows[0].text,/plant was delayed/);
});

test('turnover and business-line figures keep their full scale and scope',()=>{
 assert.deepEqual(financialPhrases('Our average daily turnover grew to INR12.6 lakh crores, and this is a 20% increase.'),['average daily turnover grew to INR12.6 lakh crores']);
 for(const text of ['Our overall market share based on turnover stood at 19.7%.','In Solar business, EBITDA of INR0.73 crores.','Domestic branded formulations revenue stood at INR132 crores.','Export API revenue was INR62.6 crores.']){
  assert.deepEqual(financialPhrases(text),[]);
 }
 for(const text of ['Without further delay I would like to invite the MD.','There is no delay or no postponement.','The margin will not come under pressure.']){
  assert.equal(scanCall(text,false).entries.filter(x=>x.kind==='Risk').length,0);
 }
});

test('scoped and half-year snippets keep the complete sentence instead of a misleading headline',()=>{
 assert.equal(headlineFigures(menonResults).length,5);
 assert.deepEqual(headlineFigures('Our revenue grew by 29% YoY.'),['revenue grew by 29% YoY']);
 for(const text of ['FCF to PAT came in at 90%.','India revenue grew 6% YoY.','The top five customers’ revenue grew by 38.9% YoY.','Revenue grew by 99% YoY in H1FY27.','DET PAT stood at INR20 crores.','Sales grew 75% YoY in India.'])assert.deepEqual(headlineFigures(text),[]);
});

test('contextual costs and explicitly negated delays cannot imply an expansion or warning',()=>{
 const body='We paid the creditors without delay resulting in decline in creditors. This would not require substantial time delayed testing. These are running expenses for this increased capacity. However, the second project is delayed.';
 const rows=scanCall(body,false).entries;
 assert.deepEqual(rows.flatMap(e=>e.ids),[]);
 assert.deepEqual(rows.filter(e=>e.kind==='Risk').map(e=>e.text),['However, the second project is delayed.']);
});
