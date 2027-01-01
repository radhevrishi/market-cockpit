import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boardQuery,parseBoard,startView,GB_DEFAULT,SCORE_FLOORS,filterRows,rateKeys,rateMatch,RATE_FLOORS,
} from '../guidance-board/view';
import type {GbChange,GbRow} from '../guidance-board/types';

const growth:GbChange={name:'Sales growth',per:'FY27',m:'REVENUE_GROWTH',b:[12,14],a:[15,17],d:3,e:null,cur:'',u:'%',pct:true};
const margin:GbChange={...growth,name:'EBITDA margin',m:'OP_MARGIN',b:[25,27],a:[26,27.5],d:0.75};
const stock=(t:string,ch:GbChange[],extras:Partial<GbRow>={}):GbRow=>({
  id:t,t,n:t,k:'RAISE',d:'2026-11-07',m:'IN',head:0,ch,...extras,
} as GbRow);
const scope={now:'2027-01-01',seenAt:null,held:new Set<string>()};
const list=[stock('EXPORT',[{...growth,m:'OTHER',name:'Export mix'}]),stock('GROWTH',[growth]),stock('MARGIN',[margin])];

test('amount %, growth pp and margin bp are independent, with ranges compared by midpoint',()=>{
  assert.equal(filterRows(list,{...GB_DEFAULT,size:5},scope).length,0);
  assert.deepEqual(filterRows(list,{...GB_DEFAULT,rate:'growth2'},scope).map(x=>x.t),['GROWTH']);
  assert.deepEqual(filterRows(list,{...GB_DEFAULT,rate:'margin50'},scope).map(x=>x.t),['MARGIN']);
  assert.equal(filterRows(list,{...GB_DEFAULT,rate:'margin100'},scope).length,0);
  assert.equal(filterRows(list,{...GB_DEFAULT,rate:'growth5'},scope).length,0);
  const two=stock('MULTI',[growth,margin]);
  assert.equal(rateMatch(two,'margin50'),margin);
  assert.equal(rateMatch(two,'growth2'),growth);
});

test('rate screens require an active, unambiguous upgrade and a positive change reaching the floor',()=>{
  for(const key of rateKeys){
    const floor=RATE_FLOORS[key],previous=floor.margin?margin:growth;
    const c:GbChange={...previous,b:[10,10],a:[10+floor.pp,10+floor.pp],d:floor.pp};
    assert.equal(rateMatch(stock('A',[c]),key),c);
    const excluded=[
      stock('B',[{...c,b:null}]),stock('C',[{...c,review:'Check scope'}]),
      stock('D',[{...c,a:[11,11],b:[12,12],d:-1}]),stock('E',[c],{newer:'2026-11-14'}),
      stock('F',[c],{k:'UNSURE'}),stock('G',[c],{k:'REAFFIRM'}),
      stock('H',[{...c,a:[9.9999+floor.pp,9.9999+floor.pp]}]),stock('I',[{...c,pct:false}]),
    ];
    assert.deepEqual(filterRows(excluded,{...GB_DEFAULT,rate:key},scope),[]);
  }
});

test('saved views preserve rate and lower scores while rejecting malformed thresholds',()=>{
  for(const rate of rateKeys)for(const min of SCORE_FLOORS){
    const view={...startView,f:{...GB_DEFAULT,market:'IN' as const,q:'M&M',min,rate}};
    assert.deepEqual(parseBoard(new URLSearchParams(boardQuery(view))),view);
  }
  assert.deepEqual(parseBoard(new URLSearchParams('rate=toString&min=14')),startView);
  const guarded=parseBoard(new URLSearchParams('rate=growth5&size=10&min=35')).f;
  assert.equal(guarded.size,0);
  assert.equal(guarded.rate,'growth5');
  assert.equal(guarded.min,35);
});

test('growth ranges sort by midpoint and CSV keeps numeric YoY separate from annual guidance and optional scores',async()=>{
  const {boardCsv,sortBoard,growthLabel}=await import('../guidance-board/view');
  const range=stock('RANGE',[{...growth,quote:'FY27 growth to be 15–17%'}]);
  const stated=stock('STATED',[{...growth,yoy:true,a:[14,14]}]);
  const secondary=stock('MARGIN',[margin]);
  assert.equal(growthLabel(range),'Annual target');
  assert.equal(growthLabel(stated),'Stated YoY');
  assert.equal(growthLabel(secondary),'');
  assert.deepEqual(sortBoard([stated,secondary,range],'growth',false,new Map()).map(x=>x.t),['RANGE','STATED','MARGIN']);
  const csv=boardCsv([range],{eurUsd:null,usdInr:null},{head:['Extra score'],cells:()=>['=unsafe']});
  const [headers,values]=csv.split('\n').map(line=>line.split(','));
  assert.equal(values.length,headers.length);
  assert.equal(values[headers.indexOf('Guided YoY %')],'');
  assert.equal(values[headers.indexOf('Guided growth')],'15–17%');
  assert.equal(values[headers.indexOf('Growth basis')],'Annual target');
  assert.equal(values[headers.indexOf('Extra score')],"'=unsafe");
});
