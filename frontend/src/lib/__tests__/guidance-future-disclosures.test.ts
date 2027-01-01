import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fromFirst, tidy} from '../guidance-board/normalise';
import {periodLabel} from '../guidance-board/comparison';
import type {GbRecord} from '../guidance-board/types';

const first=(day:string,per:string,quote:string,low:number,high=low,url='https://exchange.example/'+day+'.pdf'):GbRecord=>{
  const r=fromFirst({id:day,ticker:'ISSUER',market:'IN',company:'Issuer',status:'first_guidance',figures:[quote],
    firstPoints:[{period:per,metric:'REVENUE_GROWTH',low,high,midpoint:(low+high)/2,raw:quote,isGrowthRate:true,unit:'%'}],
    sources:[{name:'Issuer',tier:'PRIMARY',date:day,url}],primarySourceUrl:url,primarySourceState:'read_numbers_found',
    taxonomy:'first_guidance',reason:'',announcement_date:day},day);
  assert.ok(r);return r;
};
test('new disclosures link quoted fiscal labels, exact ranges and sources through FY2047',()=>{
  for(let y=2027;y<=2047;y++){
    const span='FY '+(y-1)+'–'+String(y).slice(-2),per='FY'+String(y).slice(-2);
    const older=first((y-1)+'-08-03',span,'Our '+span+' consolidated revenue growth guidance is 10–12%.',10,12);
    for(const [verb,low,kind] of [['raising',13,'RAISE'],['lowering',8,'CUT'],['reiterating',10,'REAFFIRM']] as const){
      const quote='We are '+verb+' our fiscal year '+y+' consolidated revenue growth guidance '+(kind==='REAFFIRM'?'of ':'to ')+low+'–'+(low+2)+'%.';
      const newer=first((y-1)+'-11-03','financial year '+y,quote,low,low+2);
      const {rows,fixed}=tidy([newer,older]);
      assert.equal(rows[1].k,kind,quote);assert.equal(fixed,1);
      const c=rows[1].ch[0];assert.equal(c.per,per);assert.equal(c.d,low-10);
      assert.deepEqual(c.b,[10,12]);assert.equal(c.quote,quote);assert.equal(c.priorQuote,older.ch[0].quote);
      assert.deepEqual(c.priorSource,{u:older.src.u,d:older.d});
      assert.equal(tidy(rows).rows[1].k,kind);
    }
  }
});
test('a repeated number requires explicit confirmation, exact endpoints, matching year, basis and scope',()=>{
  const prior=first('2046-08-01','FY47','Our FY47 consolidated revenue growth guidance is 10–12%.',10,12);
  const statement="We reaffirm our FY '47 consolidated revenue growth guidance of 10–12%.";
  const check=(q:string,lo=10,hi=12)=>tidy([prior,first('2046-11-01','FY47',q,lo,hi)]).rows[1].k;
  assert.equal(check(statement),'REAFFIRM');
  for(const q of [
    statement.replace('reaffirm','publish'),statement.replace('reaffirm','do not reaffirm'),
    statement.replace('We reaffirm','An analyst says we reaffirm'),statement.replace('10–12','around 10–12'),
    statement.replace('10–12','at least 10–12'),statement.replace('10–12','≈10–12'),
    statement.replace('consolidated','standalone'),statement.replace('consolidated','consolidated constant currency'),
    statement.replace("FY '47",'FY 2045/47'),statement.replace("FY '47",'FY48'),
    statement.replace("FY '47",'Q2 FY47'),statement.replace("FY '47",'FY47 and FY48'),
    statement+' Subject to approvals.', statement.replace('10–12','over 10–12'),
  ])assert.equal(check(q),'INITIATE',q);
  assert.equal(check(statement.replace('10–12','9–13'),9,13),'INITIATE');
  assert.equal(periodLabel('FY 2046-47','US'),'FY 2046-47');
  assert.equal(periodLabel('Financial year 2046—2047','IN'),'FY47');
  assert.equal(check(statement.replace("FY '47",'FY 2046/2047')),'REAFFIRM');
});
test('the two exchange archive hostnames cannot turn one PDF into a new confirmation',()=>{
  const q='We reaffirm our FY47 revenue growth guidance of 12%.';
  for(const [a,b] of [
    ['https://nsearchives.nseindia.com/corporate/A.pdf#page=1','https://nsearchives.nseindia.in/corporate/A.pdf#page=3'],
    ['https://www.bseindia.com/xml-data/corpfiling/AttachHis/A.pdf','https://www.bseindia.com/xml-data/corpfiling/AttachLive/A.pdf'],
  ]){
    const cards=[first('2046-07-12','FY47',q,12,12,a),first('2046-10-12','FY47',q,12,12,b)];
    assert.equal(tidy(cards).rows[1].k,'INITIATE');
  }
});
