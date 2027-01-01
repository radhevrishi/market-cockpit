import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HIDDEN_RULES, hiddenHref, hiddenId, hiddenKey, hiddenKeys, hiddenMatches, initialHiddenSort, validHidden } from '../command-center/hidden-view';
import { cleanLayout, DEFAULT_LAYOUT } from '../command-center/screens';
import type { HiddenPayload, HiddenRow } from '../screener/hidden-types';

const signal={day:'2026-11-26',evidence:['Reported change'],level:80};
const rows:HiddenRow[]=[
  {t:'A',n:'First company',px:100,chg:-2,signals:{crash:signal,rising:signal}},
  {t:'B',n:'Other company',px:120,chg:null,signals:{crash:{...signal,day:'2026-11-27',level:undefined}}},
  {t:'C',n:'Third',px:87,chg:0,signals:{crash:signal}},
];
const pack:HiddenPayload={ok:true,asOf:'2026-11-27',builtAt:'2026-11-27T16:30:00Z',universe:10,priced:9,notes:[],rows};
test('six India screens survive saved layouts, direct links and symbol escaping, without affecting support or US',()=>{
  assert.equal(new Set(hiddenKeys).size,6);
  for(const key of hiddenKeys){
    const id=hiddenId(key),href=new URL(hiddenHref(key,'M&M'),'http://localhost');
    assert.equal(href.searchParams.get('symbol'),'M&M');
    assert.equal(hiddenKey(href.searchParams.get('screen')),key);
    assert.ok(HIDDEN_RULES[key].rule.length>50);
    const support={above200:false,bothEMA:true,salesOnly:false};
    const layout=cleanLayout({market:'IN',screen:id,support});
    assert.equal(layout.screen,id);
    assert.deepEqual(layout.support,support);
    const usa=cleanLayout({...layout,market:'US'});
    assert.equal(usa.market,'US');assert.equal(usa.screen,DEFAULT_LAYOUT.screen);
    assert.deepEqual(usa.support,support);
  }
  for(const invalid of ['crash','ss:hidden:crash','hidden:bad','ipo-vwap-cross','hidden:constructor'])assert.equal(hiddenKey(invalid),null);
});
test('all matches from the active screen are available without EMA, size, live quotes or extra filters',()=>{
  const results=hiddenMatches(rows,'crash','',initialHiddenSort);
  assert.deepEqual(results.map(r=>r.row.t),['B','A','C']);
  assert.deepEqual(results[1].hits,['crash','rising']);
  assert.equal(results[1].gap,25);
  assert.equal(results[0].gap,null);
  assert.equal(hiddenMatches(rows,'crash',' first ',initialHiddenSort).length,1);
  assert.equal(hiddenMatches(rows,'multiple','',initialHiddenSort).length,0);
  assert.deepEqual(hiddenMatches(rows,'rising','',initialHiddenSort).map(x=>x.row.t),['A']);
});
test('missing changes sort last in both directions, ties use the ticker, and the original order is preserved',()=>{
  for(const asc of [false,true]){
    const sorted=hiddenMatches(rows,'crash','',{by:'chg',asc});
    assert.deepEqual(sorted.map(r=>r.row.t),asc?['A','C','B']:['C','A','B']);
    assert.equal(hiddenMatches(rows,'crash','',{by:'gap',asc})[2].row.t,'B');
  }
  assert.deepEqual(rows.map(x=>x.t),['A','B','C']);
});
test('an empty published scan differs from an invalid snapshot, duplicate symbols or future confirmations',()=>{
  const valid=(x:Partial<HiddenPayload>)=>validHidden({...pack,...x},pack.asOf);
  assert.ok(valid({}));assert.ok(valid({rows:[]}));
  assert.equal(valid({rows:[rows[0],rows[0]]}),false);
  assert.equal(valid({rows:[{...rows[1],signals:{guidance:{...signal,day:'2026-11-28'}}}]}),false);
  assert.equal(valid({priced:11}),false);
  assert.equal(valid({asOf:'2026-11-30'}),false);
  assert.equal(valid({builtAt:'not-a-date'}),false);
});
