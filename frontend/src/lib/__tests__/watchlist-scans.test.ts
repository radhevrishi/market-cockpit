import {test} from 'node:test';
import assert from 'node:assert/strict';
import {itemKey} from '../chart-watchlist';
import {buildScanFeed,combineScans,favoriteKey,parseStars,scanCatalog,type ScanInput,type ScanList} from '../command-center/watchlist-scans';
import {CC_SCREENS,runCc,sessionDone,trendGate} from '../command-center/screens';
import type {Screen} from '../screener/filters';
import type {ScreenRow} from '../screener/types';

const builtAt='2027-01-04T22:00:00Z', today='2027-01-04', now=new Date(builtAt);
const stock=(t:string,extra:Partial<ScreenRow>={})=>({t,n:t+' Ltd',px:105,chg:6,mc:2000,sec:'Manufacturing',ema200:93,ema50:101,
  sma200:90,sma50:102,revQYoY:25,adv$:30,scanAt:today,rsR:82,twSt:2,ttOk:1,...extra} as ScreenRow);
const symbols=(list:ScanList)=>list.items.map(itemKey);
const one=(id:string,rows:ScreenRow[],patch:Partial<ScanInput>={})=>buildScanFeed('IN',[id],{rows,now,builtAt,only:[id],...patch}).favorites[0];
const custom:Screen={id:'mine',market:'IN',name:'My sales',filters:[{kind:'num',key:'revQYoY',op:'gt',v:20}]};

test('stars retain more than the twelve shortcuts, in order, and canonicalize former IPO IDs',()=>{
  const ids=scanCatalog('IN').slice(0,20).map(s=>s.id);
  assert.equal(favoriteKey('IN'),'mc:screen-finder:v1:IN-stars');
  assert.equal(favoriteKey('US'),'mc:screen-finder:v1:US-stars');
  assert.deepEqual(parseStars(JSON.stringify(['ss:in-ipo-winners',...ids,ids[0],' ',3,null])),ids);
  for (const raw of [null,'','bad','{}','42']) assert.deepEqual(parseStars(raw),[]);
});

test('one evaluation per source, per-ticker provenance and independent favorite lists',()=>{
  const rows=[stock('TEST'),stock('TEST'),stock('NO',{revQYoY:20}),stock('UNDER',{ema200:110})];
  const stars=['ss:mine','daily-gainers','ss:mine'];
  const {favorites,combined,lists,all}=buildScanFeed('IN',stars,{rows,builtAt,now,saved:[custom],only:['all-favorites']});
  assert.equal(lists.length,2);
  assert.equal(favorites.length,2);
  assert.deepEqual(symbols(favorites[0]),['IN:TEST']);
  assert.deepEqual(symbols(favorites[1]),['IN:TEST','IN:NO']);
  assert.deepEqual(symbols(combined),['IN:TEST','IN:NO']);
  assert.deepEqual(combined.items[0].screens.map(s=>s.id),stars.slice(0,2));
  assert.deepEqual(combined.items[1].screens,[{id:'daily-gainers',name:'Daily Gainers (liquid)'}]);
  assert.equal(combined.items[0].sec,'Manufacturing');
  assert.equal(favorites[0].items[0].screens.length,1);
  assert.equal(combined.pending,false);
  assert.ok(all.pending);
  assert.deepEqual(combineScans('IN','custom','Combined',[...favorites,...favorites]).items,combined.items);
});

test('all-screen list uses real scans beyond starred choices and excludes passive universes',()=>{
  const rows=[stock('TEST'),stock('BIG',{mc:1e6})];
  for (const market of ['IN','US'] as const) {
    const saved:Screen[]=[custom,{...custom,id:'off',market,filters:[{...custom.filters[0],off:true}]}];
    const catalog=scanCatalog(market,saved);
    assert.equal(new Set(catalog.map(s=>s.id)).size,catalog.length);
    assert.equal(catalog.some(s=>s.id==='ss:mine'),market==='IN');
    assert.equal(catalog.some(s=>s.id==='hidden:rising'),market==='IN');
    const ignored=['my-portfolio','rs:all','ss:off',market==='IN'?'ss:in-reject':'ss:us-overall'];
    assert.equal(catalog.filter(x=>ignored.includes(x.id)&&!x.include).length,4);
    const {all,lists}=buildScanFeed(market,[],{rows,now,builtAt,only:['all-screens'],saved});
    assert.ok(lists.every(s=>!ignored.includes(s.id)&&!s.error?.includes('Could not evaluate')));
    assert.ok(all.items.some(i=>i.t==='TEST'&&i.screens.some(s=>s.id==='daily-gainers')));
    assert.ok(all.items.every(i=>i.m===market));
    assert.deepEqual(all.items.find(i=>i.t==='TEST')?.screens.map(s=>s.id),lists.filter(s=>s.items.some(i=>i.t==='TEST')).map(s=>s.id));
  }
  assert.ok(buildScanFeed('IN',['ss:in-reject'],{rows,now,builtAt}).all.items.some(i=>i.t==='BIG'&&i.screens.some(s=>s.id==='ss:in-reject')));
});

test('native lists agree with the Command Center engine across both markets',()=>{
  const rows=[stock('TEST'),stock('STRETCH',{px:170}),stock('LOW',{px:82}),stock('EXTREME',{mc:1e6}),stock('LOWVOL',{adv$:0})];
  const only=CC_SCREENS.map(s=>s.id);
  for(const market of ['IN','US'] as const){
    const c={market,now,sessionDone:sessionDone(market,now),liquidOnly:true,smallMid:true};
    const {lists}=buildScanFeed(market,only,{rows,builtAt,now,only,trendPass:t=>t!=='LOW'});
    for(const screen of CC_SCREENS){
      const expected=runCc(rows,screen,c).filter(r=>!trendGate(r)&&r.t!=='LOW').map(r=>r.t);
      assert.deepEqual(lists.find(l=>l.id===screen.id)?.items.map(i=>i.t),expected,screen.id);
    }
  }
});

test('intraday membership recomputes from fresh quotes and discloses missing move quotes',()=>{
  const rows=[stock('RISE',{chg:0}),stock('DROP')];
  const clock=new Date('2027-01-04T06:00:00Z');
  const screen='daily-gainers';
  const live={'IN:RISE':{last:110,chgPct:8},'IN:DROP':{last:104,chgPct:4}};
  const complete=one(screen,rows,{now:clock,live});
  assert.deepEqual(symbols(complete),['IN:RISE']);
  assert.equal(complete.items[0].px,110);
  assert.equal(complete.error,undefined);
  assert.match(one(screen,rows,{now:clock}).error??'',/snapshot/);
  assert.match(one(screen,rows,{now:clock,live:{'IN:RISE':live['IN:RISE']}}).error??'',/snapshot/);
});

test('support has separate EMA and strict sales controls and requires a current close',()=>{
  const rows=[stock('GOOD'),stock('OLD',{scanAt:'2026-12-31'}),stock('SALES',{revQYoY:20}),stock('EMA',{ema50:106}),
    stock('OTHER',{sma200:102,sma50:89}),stock('REJECT')];
  const opts:Partial<ScanInput>={status:t=>t==='REJECT'?'REJECTED':null,levelPass:()=>false,trendPass:()=>false,supportPass:()=>true};
  assert.deepEqual(symbols(one('support:50',rows,opts)),['IN:GOOD']);
  assert.deepEqual(symbols(one('support:200',rows,opts)),['IN:OTHER']);
  assert.deepEqual(symbols(one('support:50',rows,{...opts,supportPass:()=>false})),[]);
  assert.deepEqual(symbols(one('support:50',rows,{...opts,layout:{support:{above200:false,bothEMA:false,salesOnly:false}}})).sort(),
    ['IN:EMA','IN:GOOD','IN:SALES']);
});

test('IPO reclaim ignores ordinary trend, default review, cap, liquidity and stretch restrictions',()=>{
  const reading:ScreenRow['ipoCross']={session:today,state:'checked',hit:{
    day:today,anchor:'2025-01-02',previous:'2027-01-01',previousClose:75,previousVwap:90,close:104,vwap:91,lastClose:104,lastVwap:91,
    crossings:1,source:'NSE daily'}};
  const rows=[stock('CROSS',{ipoCross:reading,mc:1,adv$:0,ema200:200,revQYoY:10}),stock('OLD',{ipoCross:{...reading,session:'2027-01-01'}})];
  const patch:Partial<ScanInput>={status:()=> 'REJECTED',trendPass:()=>false,levelPass:()=>false,salesOnly:true,bothEMA:true};
  const list=one('ss:in-ipo-winners',rows,patch);
  assert.deepEqual(symbols(list),['IN:CROSS']);
  assert.match(list.error??'',/1 of 2/);
  assert.deepEqual(symbols(one('ipo-vwap-cross',rows,{...patch,ipoSales:true})),[]);
  assert.deepEqual(symbols(one('ipo-vwap-cross',rows,{...patch,ipoReview:'active'})),[]);
});

test('failures are separate from empty results, missing providers remain pending, partial hits survive',()=>{
  const rows=[stock('TEST')], stars=['technicals-best','conviction-beats','ai-setups','hidden:rising','daily-gainers'];
  const state=buildScanFeed('IN',stars,{rows,now,builtAt,only:stars,failures:{'hidden:rising':'Hidden offline'},
    researchLists:{'conviction-beats':{hits:[{ticker:'TEST'},{ticker:'NOT-SCANNED'}]}}});
  assert.ok(state.favorites[0].pending);
  assert.ok(state.favorites[1].error);
  assert.ok(state.favorites[2].pending);
  assert.equal(state.favorites[3].error,'Hidden offline');
  assert.ok(!state.favorites[3].pending);
  assert.ok(state.combined.pending&&state.combined.error);
  assert.deepEqual(state.combined.items[0].screens.map(s=>s.id),['conviction-beats','daily-gainers']);
  assert.ok(one('ss:deleted',rows).error);
  assert.deepEqual(symbols(one('conviction-beats',rows,{researchLists:{'conviction-beats':{hits:[{ticker:'TEST',late:true}]}}})),[]);
});

test('Hidden Strength matches only the current India session and bypasses unrelated switches',()=>{
  const hidden:ScanInput['hidden']={ok:true,asOf:today,builtAt,priced:2,universe:2,notes:[],rows:[
    {t:'R',n:'R co',px:88,chg:4,signals:{rising:{day:today,evidence:['rising']}}},
    {t:'F',n:'F co',px:112,chg:-2,signals:{failed:{day:today,evidence:['recovered']}}}]};
  const opts:ScanInput={rows:[stock('R'),stock('F')],now,builtAt,hidden,trendPass:()=>false,salesOnly:true,status:()=> 'REJECTED'};
  assert.deepEqual(symbols(one('hidden:rising',[],opts)),['IN:R']);
  assert.deepEqual(symbols(one('hidden:failed',[],opts)),['IN:F']);
  assert.deepEqual(symbols(one('hidden:rising',[],{...opts,hidden:{...hidden,asOf:'2026-12-31'}})),[]);
  assert.deepEqual(buildScanFeed('US',['hidden:rising'],{...opts,only:['hidden:rising']}).combined.items,[]);
});

test('active rows preserve BSE identity, ignore rules and the current result order',()=>{
  const id='daily-gainers';
  const active={id,rows:[stock('X',{exch:['BSE']}),stock('BOGUS'),stock('X'),stock('X'),stock('Y')]};
  const list=one(id,[],{active,ignored:new Set(['BOGUS','IN:Y']),trendPass:()=>false});
  assert.deepEqual(symbols(list),['IN:BSE:X','IN:X']);
});

test('review, levels, and both EMA filters are applied in the correct order',()=>{
  const rows=[stock('ONE'),stock('TWO',{ema200:110}),stock('THREE',{ema50:110})];
  const patch:Partial<ScanInput>={saved:[custom],bothEMA:true};
  assert.deepEqual(symbols(one('ss:mine',rows,patch)),['IN:ONE']);
  assert.deepEqual(symbols(one('ss:mine',rows,{...patch,levelPass:t=>t!=='ONE'})),['IN:TWO','IN:THREE']);
  assert.deepEqual(symbols(one('ss:mine',rows,{...patch,review:'flagged',flag:t=>t==='ONE'?1:undefined})),['IN:ONE']);
  assert.deepEqual(symbols(one('ss:mine',rows,{...patch,status:t=>t==='ONE'?'REJECTED':null})),[]);
});

test('US class-share aliases join screener quotes, preserve venue, and remain separate from other classes and Indian tickers',()=>{
  const rows=[stock('BRK.B',{exch:['NYSE']}),stock('BRK.A',{exch:['NYSE']}),stock('HAL')];
  const ids=['my-portfolio','conviction-beats','ai-setups'];
  const {combined,favorites}=buildScanFeed('US',ids,{rows,builtAt,now,only:ids,held:['NYSE:BRK-B','BRK/B','BRK.B','NSE:HAL'],
    researchLists:{'conviction-beats':{hits:[{ticker:'brk/b'},{ticker:'BRK-A'},{ticker:'BSE:HAL'}]}},
    ai:{hits:[{ticker:'BRK-B',source:'PUTS',detail:'',score:85}]}});
  assert.deepEqual(symbols(favorites[0]),['US:BRK.B']);
  assert.deepEqual(symbols(favorites[1]),['US:BRK.B','US:BRK.A']);
  assert.deepEqual(symbols(favorites[2]),['US:BRK.B']);
  assert.equal(combined.items[0].x,'NYSE');
  assert.equal(combined.items[0].px,105);
  assert.deepEqual(combined.items[0].screens.map(s=>s.id),ids);
  assert.deepEqual(symbols(combined),['US:BRK.B','US:BRK.A']);
});

test('same-ticker listings cannot borrow another exchange price and invalid aliases stay out',()=>{
  const rows=[stock('HAL'),stock('HAL',{exch:['BSE'],px:108}),stock('BAJAJ-AUTO')];
  const list=one('my-portfolio',rows,{held:['HAL.NS','BSE:HAL','HAL.BO','NYSE:HAL','BAJAJ-AUTO','bad ticker']});
  assert.deepEqual(symbols(list),['IN:HAL','IN:BSE:HAL','IN:BAJAJ-AUTO']);
  assert.equal(list.items[1].px,108);
  const review=one('conviction-beats',[stock('HAL')],{researchLists:{'conviction-beats':{hits:[{ticker:'BSE:HAL'}]}}});
  assert.equal(review.items.length,0);
  assert.ok(review.error);
  const active=one('daily-gainers',[],{active:{id:'daily-gainers',rows:[stock('532067'),stock('BSE:532067'),stock('NYSE:HAL')],error:'Limited prices'}});
  assert.deepEqual(symbols(active),['IN:BSE:532067']);
  assert.equal(active.error,'Limited prices');
});

test('saved variants use market-specific rules and duplicate IDs select the first saved copy',()=>{
  const id='ss:mine', saved:Screen[]=[{...custom,market:'US',filters:[]},custom,{...custom,filters:[]}];
  const rows=[stock('SELL',{revQYoY:2}),stock('BUY')];
  assert.deepEqual(symbols(one(id,rows,{saved})),['IN:BUY']);
  const us=buildScanFeed('US',[id],{rows,now,builtAt,saved,only:[id]});
  assert.deepEqual(symbols(us.combined),['US:SELL','US:BUY']);
  for (const bad of ['ss:us-overall','ss:not-present','commodities','xyz','__proto__']) {
    const unavailable=one(bad,rows,{active:{id:bad,rows}});
    assert.ok(unavailable.error);
    assert.deepEqual(unavailable.items,[]);
  }
});

test('new setups include dated price, research, history, and AI signals once each within the seven-day window',()=>{
  const rows=['TODAY','HISTORY','RESEARCH','AI','TOOOLD','LATER'].map(t=>stock(t,{chg:0}));
  const list=one('new-setups',rows,{now:new Date('2027-01-04T12:00:00Z'),setups:{entries:[
    {ticker:'TODAY',source:'price',date:today},{ticker:'HISTORY',source:'a',date:'2026-12-29'},
    {ticker:'TOOOLD',source:'a',date:'2026-12-28'},{ticker:'LATER',source:'a',date:'2027-01-05'}]},
    researchLists:{'conviction-beats':{hits:[{ticker:'RESEARCH',date:'2026-12-30'},{ticker:'TODAY',date:'2027-01-01'}]},
      'special-situations':{hits:[]},'transformational-gainers':{hits:[]},'transformation-radar':{hits:[]}},
    ai:{hits:[{ticker:'AI',source:'PROOF',score:94,detail:'',date:'2026-12-31'}]}});
  assert.deepEqual(symbols(list),['IN:TODAY','IN:AI','IN:RESEARCH','IN:HISTORY']);
  assert.ok(!list.pending&&!list.error);
});

test('BSE-only AI and dated research hits cannot migrate to a same-name NSE quote',()=>{
  const rows=[stock('TEST',{chg:0}),stock('TEST',{exch:['BSE'],px:108,chg:0})];
  const options:Partial<ScanInput>={live:{'IN:TEST':{last:111,chgPct:3}},
    ai:{hits:[{ticker:'BSE:TEST',source:'PROOF',score:85,date:today,detail:''}]}};
  for (const id of ['ai-setups','new-setups']) {
    const list=one(id,rows,options);
    assert.deepEqual(symbols(list),['IN:BSE:TEST']);
    assert.equal(list.items[0].px,108);
  }
});

test('duplicate research hits do not use up the 40-name shortlist or cap Conviction Beats',()=>{
  const rows=Array.from({length:44},(_,i)=>stock('TEST'+i));
  const hits=rows.flatMap(r=>[{ticker:r.t},{ticker:'NSE:'+r.t}]);
  const options:Partial<ScanInput>={researchLists:{'special-situations':{hits},'conviction-beats':{hits}}};
  assert.equal(one('special-situations',rows,options).items.length,40);
  assert.equal(one('conviction-beats',rows,options).items.length,44);
});

test('combining New Stocks and AI includes former signals only in the dated list',()=>{
  const ids=['new-setups','ai-setups'],rows=['CURRENT','RECENT','OLD'].map(t=>stock(t,{chg:0}));
  const signal=(ticker:string,date:string)=>({ticker,date,source:'PUTS',detail:'',score:0});
  const input={now,builtAt,rows,only:ids,ai:{hits:[signal('CURRENT',today)],history:[signal('RECENT','2027-01-01'),signal('OLD','2026-12-10')]}};
  const {favorites:[dated,current],combined}=buildScanFeed('IN',ids,input);
  assert.deepEqual(symbols(dated),['IN:CURRENT','IN:RECENT']);
  assert.deepEqual(symbols(current),['IN:CURRENT']);
  assert.deepEqual(combined.items.find(x=>x.t==='RECENT')?.screens.map(s=>s.id),['new-setups']);
});

test('exchange-specific review and price filters cannot cross listings',()=>{
  const rows=[stock('TEST'),stock('TEST',{exch:['BSE']})], saved=[custom];
  assert.deepEqual(symbols(one('ss:mine',rows,{saved,status:t=>t==='TEST'?'REJECTED':null})),['IN:BSE:TEST']);
  assert.deepEqual(symbols(one('ss:mine',rows,{saved,levelPass:t=>t==='TEST'})),['IN:TEST']);
  assert.deepEqual(symbols(one('ss:mine',rows,{saved,trendPass:t=>t==='BSE:TEST'})),['IN:BSE:TEST']);
  assert.deepEqual(symbols(one('ss:mine',[rows[0],stock('TEST',{exch:['BSE'],ema200:120})],{saved})),['IN:TEST']);
});

test('scanner ADR comes from the same completed session, independent of price changes and BSE lookalikes',()=>{
  const id='daily-gainers';
  const d=Date.parse(today)/86400000;
  const rows=[stock('EQUAL',{adrP:0}),stock('DATED',{adrP:4.7,scanAt:'2026-12-30'}),
    stock('LIVE',{adrP:18,sesD:d,scanAt:'2027-01-05',cc:{adrP:3.72}}),
    stock('BSE:LOOK',{adrP:7}),stock('NONE')];
  const visible=one(id,rows,{active:{id,rows}});
  assert.equal(visible.items.length,rows.length);
  const bySymbol=new Map(visible.items.map(it=>[it.t,it.adr]));
  assert.equal(bySymbol.get('EQUAL')?.value,0);
  assert.equal(bySymbol.get('DATED')?.status,'stale');
  assert.equal(bySymbol.get('DATED')?.value,null);
  assert.equal(bySymbol.get('LIVE')?.value,3.72);
  assert.equal(bySymbol.get('LOOK'),undefined);
  assert.equal(bySymbol.get('NONE')?.status,'unknown');
});
