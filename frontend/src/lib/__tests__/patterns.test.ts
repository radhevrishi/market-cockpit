import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classify,patterns,stages,evidenceLabels,evidenceOf} from '../patterns';

test('15 pattern families use distinct, stable indexes',()=>{
  const examples=[
    'EBITDA margin expanded by 320 bps', 'Launched custom manufacturing operations',
    'Net debt fell by 40%', 'Signed a semiconductor JV', 'Commissioned a new plant',
    'Added a new OEM', 'Became a subsidiary of another firm', 'Completed the acquisition of a division',
    'Product mix shifted towards higher-value products', 'Entered new markets',
    'Export sales grew 26%', 'Capacity utilization rose to 78%', 'Recurring revenue doubled',
    'Gained market share', 'Returned to profitability',
  ];
  assert.equal(patterns.length,examples.length);
  examples.forEach((s,i)=>assert.deepEqual(classify(s).patterns,[i],s));
  assert.deepEqual(classify('Exports grew 40%. Exports grew 40%. Net debt fell.').patterns,[2,10]);
});
test('commercial milestones require evidence and do not infer missing stages',()=>{
  const timeline=[
    'Announced a new strategy','Board approved capex','New plant commissioned',
    'Received customer approval','Secured first commercial order',
    'Booked first commercial revenue','Revenue growth accelerated',
    'Gross margins improved','Added a second client','Capacity expanded again',
  ];
  assert.equal(stages.length,timeline.length);
  assert.equal(classify('Announced a new expansion plan').stage,1);
  assert.deepEqual(classify('Increased capacity utilisation').patterns,[11]);
  timeline.forEach((s,i)=>assert.equal(classify(s).stage,i+1,s));
  assert.equal(classify('Supply agreement signed. Commercial production commenced.').stage,null);
  assert.equal(classify('Secured repeat orders').stage,null);
  assert.equal(classify('The plant was commissioned but exports may increase.').stage,3);
  assert.deepEqual(classify('Capacity was commissioned. Gross margins improved.').stage,8);
});
test('plans, denials, generic descriptions and malformed input are not proof',()=>{
  for (const s of ['',null,undefined,NaN,{},'Expansion expected.','No new plant commissioned.',
    'Commercial order received?','Plant will be commissioned by Q4','We have not secured a commercial contract.',
    'Commercial order cancelled.','Management expects EBITDA margin expansion of 250 bps.',
    'OEM approval pending.','CDMO and chemicals. EBITDA margin 17%. Debt, market share and exports.',
    'Revenue grew but EBITDA margin contracted. Net debt increased. Export sales declined.']){
    assert.deepEqual(classify(s as string),{patterns:[],stage:null},String(s));
  }
});
test('the 11-item checklist counts each type once regardless of mentions',()=>{
  const proof=[
    'Management confirmed the update','Revenue guidance of 20%','Signed a joint venture',
    'Commissioned a plant','Passed customer qualification','Received a commercial order',
    'Commercial production commenced','Order book stood at ₹400 crore','Operating margin rose',
    'Free cash flow improved','Entered two new markets',
  ];
  assert.equal(evidenceLabels.length,11);
  const x=proof.join('. ');
  assert.deepEqual(evidenceOf(x+'. '+x),proof.map((_,i)=>i));
  assert.deepEqual(evidenceOf('EBITDA margins improved.'),[8]);
});
test('filing language separates approvals, launches and orders from cancelled transactions',()=>{
 assert.deepEqual(classify('Board approved capacity expansion.'),{patterns:[4],stage:2});
 assert.deepEqual(classify('Commenced commercial production at the new plant.'),{patterns:[4],stage:3});
 assert.deepEqual(classify('Receipt of order worth Rs 200 crore.').patterns,[5]);
 assert.deepEqual(classify('Cancellation of purchase order received.').patterns,[]);
 assert.deepEqual(classify('Board meeting to consider proposed capacity expansion.').patterns,[]);
});
