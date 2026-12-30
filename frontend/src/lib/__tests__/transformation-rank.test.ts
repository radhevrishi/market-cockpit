import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trend,evidence,checkedLeads,rank,symbolKey} from '../transformation-rank';
test('EMA strictly above with no SMA substitution',()=>{
 assert.equal(trend(101,100),'above');
 assert.equal(trend(100,100),'below');
 for(const bad of [0,null,undefined,NaN,Infinity,'10'])assert.equal(trend(101,bad),'unknown');
 assert.equal(symbolKey('NSE:M&M.NS'),'M&M');
 assert.equal(symbolKey('BRK.B'),'BRK.B');
});
const source={date:'2026-10-10',text:'The company commissioned a new plant in Gujarat.',source:'Filing'};
test('dated statements deduplicate and reject stale and future evidence',()=>{
 const x=evidence([source,source,{...source,date:'2022-01-01'},{...source,date:'2027-01-01'}],Date.parse('2026-12-30'));
 assert.equal(x.facts.length,1);
 const result=rank({tier:'STRONG',sg:20,pg:30,pe:20},null,null,x.facts);
 assert.equal(result.priority,false);
 assert.equal(result.points.Quality,0);
});
test('AI may cite only the unresolved text for the assigned symbol',()=>{
 const lead={t:'TEST',id:4,text:source.text};
 assert.deepEqual(checkedLeads([null,{...lead,id:25},{...lead,text:'A different invented statement.'},{...lead,t:'WRONG'},lead,lead],[{t:'TEST',cash:null,roce:null,url:null,facts:[],gap:source}]),[lead]);
});
test('a document cannot generate three independent drivers by repeating one claim',()=>{
 const make=(patterns:number[])=>({...source,patterns,stage:null,checks:[]});
 const r=rank({tier:'STRONG'},null,null,[make([4,5,7]),make([0]),make([8])]);
 assert.equal(r.count,2);
 assert.equal(r.ids.length,5);
});
test('review priority requires earnings, quality and no guardrail failures',()=>{
 const facts=[4,5,7].map(i=>({...source,text:'Statement '+i,patterns:[i],stage:null,checks:[]}));
 const row={tier:'STRONG',sg:15,pg:20,pe:30};
 assert.equal(rank(row,.8,15,facts).priority,true);
 assert.equal(rank({...row,gd:'lowered'},.8,15,facts).priority,false);
 assert.equal(rank({...row,pe:51},.8,15,facts).priority,false);
 assert.equal(rank(row,.79,15,facts).priority,false);
});
