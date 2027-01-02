import {test} from 'node:test';
import assert from 'node:assert/strict';
import {viewRows,flatRows,stepRow,itemKey,copySymbolText,type WlList,type WlItem} from '../chart-watchlist';
import {stageSymbol} from '../screener/stage-two';

test('a weekly-stage view filters across markets before counts and keyboard navigation without editing saved sections',()=>{
  const list:WlList={name:'Weekly review',id:'w',sections:[
    {name:'Research',id:'r',collapsed:false,items:[
      {m:'IN',t:'ONE',x:'NSE',flag:'orange'},{m:'IN',t:'TWO',x:'BSE',flag:'orange'},
      {m:'US',t:'ONE',x:'NASDAQ'},{m:'US',t:'NEXT',note:'check'},{m:'US',t:'UNKNOWN'},
    ]},
    {name:'Book',id:'b',collapsed:true,items:[{m:'IN',t:'TWO',flag:'orange',note:'check'},{m:'IN',t:'LATE'}]},
  ]};
  const saved=JSON.stringify(list);
  const known=new Set(['IN:ONE','IN:TWO','US:NEXT']);
  const include=(it:WlItem)=>known.has(it.m+':'+stageSymbol(it.t,it.m,it.x));
  assert.deepEqual(viewRows(list,null,{},null,{include}).map(g=>[g.matches,g.rows.length]),[[2,2],[1,0]]);
  const rows=flatRows(list,null,{},null,{include});
  assert.equal(stepRow(rows,itemKey(rows[0].item),1)?.item.t,'NEXT');
  assert.equal(rows.map(r=>copySymbolText(r.item)).join(','),'NSE:ONE,NEXT');
  const found=flatRows(list,null,{},'orange',{include,market:'IN',query:'check'});
  assert.deepEqual(found.map(r=>r.item.t),['TWO']);
  assert.equal(JSON.stringify(list),saved);
  assert.deepEqual(viewRows(list,null,{},null).map(g=>[g.matches,g.rows.length]),[[5,5],[2,0]]);
});
