import test from 'node:test';
import assert from 'node:assert/strict';
import {financialPhrases,scanCall} from '../call-brief';
import {readyToReview,conflicts} from '../conviction-focus';
import {candidate,journey} from '../transformation-view';
import type {ListItem} from '../results-book';

const menon='EBITDA has increased by 103.8% then PBT by 123%, PAT by 117%, and similarly EPS also has -- there is a growth of 117% over last year with cash and bank balance including mutual funds is INR 25.69 crores- plus.';
test('multi-metric passage retains the basis of cash and does not infer a margin gain',()=>{
 const scan=scanCall('Congrats on the great results. '+menon);
 assert.equal(scan.entries.length,1);
 assert.deepEqual(scan.entries[0].ids,[]);
 const facts=financialPhrases(scan.entries[0].text);
 assert.equal(facts.length,5);
 assert.match(facts[4],/including mutual funds.*25.69/);
 assert.equal(financialPhrases('We expect EBITDA to increase by 40%.').length,0);
 assert.equal(financialPhrases('Revenue grew by 10% to 15%.').length,0);
});
test('all transformation labels can be surfaced without inferring an order from a pilot, question or plan',()=>{
 const hits=['Operating margins expanded','We entered CDMO','We repaid debt','We adopted robotics','We doubled capacity','We added new customers','A new parent company took over','We completed the acquisition','Product mix improved','We entered new markets','Exports increased','Utilisation rose','Recurring revenue grew','Market share rose','We turned profitable'];
 const data=scanCall(hits.join('. ')+'.',false);
 assert.deepEqual([...new Set(data.entries.flatMap(e=>e.ids))].sort((a,b)=>a-b),hits.map((_,i)=>i));
 const uncertain=scanCall('We plan to expand capacity by 30%. We expect the first order worth 20 crore. Have exports increased by 40%? A pilot was discussed. The first order was cancelled.',false);
 assert.deepEqual(uncertain.entries.flatMap(e=>e.ids),[]);
 assert.ok(uncertain.entries.some(e=>e.kind==='Risk'));
});
test('support requires financial backing, price confirmation and no conflict',()=>{
 const r={ph:'READY',sx:5,ok:'pass',cash:.8} as ListItem;
 assert.ok(readyToReview(r));
 for(const patch of [{ph:'WAIT' as const},{cash:undefined},{gd:'lowered' as const},{sx:0},{om:14,omp:16}])assert.equal(readyToReview({...r,...patch}),false);
 assert.ok(readyToReview({...r,fin:true,cash:undefined}));
 assert.ok(conflicts({...r,cash:0}).length);
});
test('a cash pass must not obscure a nine point ROCE gap',()=>{
 const r={t:'TEST',tier:'STRONG',fd:'2026-11-03',sg:79.8,pg:1250,pe:14.1} as ListItem;
 const a=candidate(r,{t:r.t,facts:[],cash:3.67,roce:6,url:null},0,false);
 assert.equal(journey(a).priority,false);
 assert.match(journey(a).reasons.join(' '),/ROCE 6% needs \+9 pp/);
});
import {screenAnswer} from '../ask-selection';
test('answers stay in the displayed shortlist and disclose incomplete scoring',()=>{
 const f={values:[],qualified:1,graded:1,cuts:[],incomplete:true,research:[{t:'ABC',summary:'41/41 assessed',coverage:41,ready:true,patterns:['Debt']},{t:'OUT',summary:'Excluded',coverage:100,ready:true}]};
 assert.match(screenAnswer('Why ABC?', ['ABC'],f),/41\/41 assessed.*Partial/);
 assert.equal(screenAnswer('Why OUT?', ['ABC'],f),'');
 assert.match(screenAnswer('Which calls have full coverage?', ['ABC'],f),/none/);
 assert.match(screenAnswer('What should I review first?', ['ABC'],f),/1 of 1/);
 assert.match(screenAnswer('Which names show patterns?', ['ABC'],f),/ABC Debt/);
});
test('reported plant utilisation is a lead, not evidence for broader export expansion',()=>{
 const text='Further capacity utilization at the benzene downstream plant improved to a satisfactory level in the first half of the current financial year and has improved further in the current quarter.';
 assert.deepEqual(scanCall(text,false).entries[0].ids,[11]);
 for(const alt of ['has not improved','is expected to improve','may improve'])assert.ok(!scanCall(text.replace('improved',alt),false).entries.some(x=>x.ids.includes(11)));
});
