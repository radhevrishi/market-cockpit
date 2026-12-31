import test from 'node:test';
import assert from 'node:assert/strict';
import { catalystPassage, betLink, companyQuestion, conditions, evidenceStatus, latestReviews, libraryLink, observe,
  positions, readEvents, reviewKey, toRef, type ReviewEvent } from '../bets-passage-review';
import type { Commitment } from '../library-history';

const statement:Commitment={
  family:JSON.stringify(['IN','ABC','ABC MACHINERY','FY27','REVENUE']),key:'IN-ABC-REPORTED-INR-consolidated',
  doc:'01234567890123456789',version:'2026-11-02T15:00:00Z',index:0,date:'2026-11-02',
  change:'Narrowed · higher midpoint',metric:'Revenue growth',label:'REPORTED · % · INR',period:'FY27',
  quote:'Consolidated revenue growth of 17–19% for FY27.',range:{low:17,high:19},
  speaker:'CFO',url:'https://example.test/filing.pdf',outcome:null,
};
const scan=(rows:Commitment[])=>observe(rows,'IN','ABC');
async function saved():Promise<ReviewEvent>{
  return {q:'growth',at:'2026-11-03T08:00:00Z',position:positions[1],condition:conditions[1],target:toRef(statement),
    action:'review',seen:await scan([statement])};
}
test('exact filing links carry the question and version but no decision or copied source text',async()=>{
  const item=await saved(), raw=JSON.stringify([item]);
  assert.deepEqual(readEvents(raw,'IN','ABC'),[item]);
  assert.ok(!raw.includes(statement.quote)&&!raw.includes(statement.url));
  const link=new URL(libraryLink('IN','ABC','growth',item.target),'https://fixture.test');
  assert.equal(link.searchParams.get('doc'),statement.doc);
  assert.equal(link.searchParams.get('version'),statement.version);
  assert.equal(link.searchParams.get('passage'),'0');
  assert.equal(link.searchParams.get('question'),'growth');
  assert.ok(!link.href.includes('condition'));
  assert.ok(betLink('IN','M&M','growth').includes('M%26M'));
  assert.equal(companyQuestion('break'),undefined);
});
test('issuer mismatch, unreadable history and same ticker in a different market fail closed',async()=>{
  const raw=JSON.stringify([await saved()]);
  assert.notEqual(reviewKey('US','ABC'),reviewKey('IN','ABC'));
  assert.throws(()=>readEvents(raw,'US','ABC'));
  assert.throws(()=>readEvents(raw,'IN','OTHER'));
  assert.throws(()=>readEvents('malformed','IN','ABC'));
  assert.throws(()=>readEvents('{"unexpected":[]}','IN','ABC'));
  await assert.rejects(observe([statement],'US','ABC'));
});
test('reviewing a revision never changes an earlier record or a second question',async()=>{
  const item=await saved(), prior=JSON.stringify(item);
  const added={...statement,doc:'2',date:'2026-11-10',version:'2026-11-10',change:'Lowered',quote:'Guidance lowered.'};
  const rows=[added,statement], now=await scan(rows);
  const state=evidenceStatus(item,now,rows);
  assert.equal(state.state,'Reopened');
  assert.match(state.reason,/Lowered/);
  const replacement:ReviewEvent={...item,seen:state.relevant,at:'2026-11-11T00:00:00Z'};
  const other:ReviewEvent={...item,q:'cash',action:'pin'};
  const events=[item,other,replacement];
  assert.equal(latestReviews(events).get('growth'),replacement);
  assert.equal(latestReviews(events).get('cash'),other);
  assert.equal(evidenceStatus(replacement,now.slice().reverse(),rows).state,'Reviewed');
  assert.equal(evidenceStatus(replacement,item.seen,[statement]).unavailable,true);
  assert.equal(latestReviews([...events,{...item,action:'stop'}]).has('growth'),false);
  assert.equal(JSON.stringify(events[0]),prior);
});
test('new extraction, contradictory text, missed outcomes and a vanished source reopen affected reviews',async()=>{
  const item=await saved();
  const outcome={date:'2027-05-01',text:'16% · Missed by 1 pp',quote:'Actual',url:'https://example.test/result'};
  for(const row of [{...statement,version:'2026-11-03'}, {...statement,change:'Conflicting statements'},
    {...statement,quote:'New wording.'}, {...statement,outcome}, {...statement,hold:'Withdrawn'}]){
    const state=evidenceStatus(item,await scan([row]),[row]);
    assert.equal(state.state,'Reopened');
    assert.equal(state.changed.length,1);
    if(row.outcome) assert.match(state.reason,/Missed by 1 pp/);
  }
  assert.equal(evidenceStatus(item,[],[]).unavailable,true);
  assert.equal(evidenceStatus(item,item.seen,[statement],true).partial,true);
  assert.equal(evidenceStatus(item,item.seen,[statement],true).unavailable,false);
  assert.equal(evidenceStatus(item,item.seen,[statement]).state,'Reviewed');
  const stale={...statement,version:'2026-11-02T09:00:00Z'};
  assert.match(evidenceStatus(item,await scan([stale]),[stale]).reason,/Older/);
});
test('unrelated periods, issuers, differently based guidance and reordered identical records leave a review closed',async()=>{
  const item=await saved();
  const rows=[statement,{...statement,key:'standalone'}, {...statement,family:statement.family.replace('MACHINERY','TECH')},
    {...statement,period:'FY28',family:statement.family.replace('FY27','FY28')}];
  assert.equal(evidenceStatus(item,await scan(rows),rows).state,'Reviewed');
  const repeat=[statement,statement];
  assert.equal(evidenceStatus(item,await scan(repeat),repeat).state,'Reviewed');
});

test('catalyst matches only one dated company quote from the same source and issuer',()=>{
  const cat={t:statement.quote,d:statement.date,url:statement.url,own:true};
  assert.equal(catalystPassage([statement],cat,'IN','ABC'),statement);
  assert.equal(catalystPassage([statement],cat,'US','ABC'),null);
  for(const changed of [{d:'2026-01-01'},{url:'https://example.test/other.pdf'},{own:false},{t:'Revenue growth'}]){
    assert.equal(catalystPassage([statement],{...cat,...changed},'IN','ABC'),null);
  }
  assert.equal(catalystPassage([statement,{...statement,index:1}],cat,'IN','ABC'),null);
});
