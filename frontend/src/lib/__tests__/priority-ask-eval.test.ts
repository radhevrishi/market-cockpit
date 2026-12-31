import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeAsk, priorityAskCases } from '../priority-ask-eval';
import { scopedSearch, selectionAnswer, validReferences } from '../ask-selection';

test('50 distinct offline questions with five per area and ten cross-tab probes',()=>{
  assert.equal(new Set(priorityAskCases.map(c=>c.question)).size,50);
  assert.equal(new Set(priorityAskCases.map(c=>c.id)).size,50);
  for (const area of ['command','portfolio','bets','rotation','gainers','conviction','change','library','cross'])
    assert.equal(priorityAskCases.filter(c=>c.area===area).length,area==='cross'?10:5);
});
for (const c of priorityAskCases) test('Offline rubric checks · '+c.id+' · '+c.question,()=>{
  assert.ok(c.sources.length && c.sources.every(s=>c.fixture[s]));
  assert.ok(c.required.length && c.forbidden.length && c.destination.startsWith('/'));
  const anchor = {text:c.required.join(' · '),sources:c.sources,destination:c.destination};
  assert.deepEqual(gradeAsk(c,anchor).missing,[]);
  assert.equal(gradeAsk(c,anchor).pass,true);
  for(const bad of [{text:''},{text:anchor.text+' · '+c.forbidden[0]},{sources:[]},{sources:[...c.sources,'invented']},{destination:'/wrong'}])
    assert.equal(gradeAsk(c,{...anchor,...bad}).pass,false);
});

test('deterministic Ask handles 101 members and rejects a fabricated citation',async()=>{
  const item = priorityAskCases.find(c=>c.id==='cross-2')!;
  const symbols=item.fixture.selection.split(',');
  assert.equal(selectionAnswer('How many companies are in this selection?',symbols),'101 distinct symbols');
  assert.equal(selectionAnswer('Is CO101 in this selection?',symbols),'CO101 is included');
  const hits=[...Array.from({length:80},()=>({ticker:'UNRELATED'})),{ticker:'CO101'}];
  const result=await scopedSearch(symbols,async batch=>({ok:true,results:hits.filter(h=>batch.includes(h.ticker)).slice(0,80)}),new AbortController().signal);
  assert.deepEqual(result.results,[{ticker:'CO101'}]);
  assert.equal(validReferences('Order won [D99]',[{id:'D1',excerpt:'No order'}]),false);
});
