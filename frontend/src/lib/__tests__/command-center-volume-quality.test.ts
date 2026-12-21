import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addDays,isTradingDay} from '../exchange-calendar';
import {completedVolumeBars,volumeQuality,volumeQualityWithFreshness,archivedEarnings,type VolumeBar} from '../command-center/volume-quality';
function fixture(bull=true,n=260):VolumeBar[]{
 const out:VolumeBar[]=[];let d='2025-01-02',c=100;
 while(out.length<n){
  if(isTradingDay('US',d)){
   const i=out.length,up=bull?i%5!==0:i%5===0,open=c;
   c*=1+(up?1:-1)*(i%5===1?.021:.008);
   out.push({date:d,open,close:c,high:Math.max(c,open)*1.002,low:Math.min(c,open)*.998,volume:(bull===up?i%5===1?4000000:1800000:500000)});
  }
  d=addDays(d,1);
 }
 return out;
}
test('completed bars exclude future and synthetic last bar; reject invalid OHLCV',()=>{
 const r=completedVolumeBars({bars:{t:['2025-01-02','2025-01-03','2025-01-06','2025-01-07'].map(d=>Date.parse(d)),o:[10,10,10,10],h:[12,12,12,12],l:[9,9,9,9],c:[11,11,11,11],v:[100,0,100,100]},provenance:{lastBarFromQuote:true}},'2025-01-07');
 assert.deepEqual(r.map(x=>x.date),['2025-01-02','2025-01-06']);
});
test('stale or insufficient history cannot produce a current score',()=>{
 const b=fixture(),cut=b[b.length-1].date;
 assert.equal(volumeQuality(b.slice(0,40),'US',cut).score,null);
 assert.equal(volumeQuality(b.slice(0,-1),'US',cut).score,null);
 assert.equal(volumeQuality(b.filter((_,i)=>i%8!==0),'US',cut).score,null);
});
test('persistent demand outranks persistent supply and scores are bounded',()=>{
 const b=fixture(),s=fixture(false),a=volumeQuality(b,'US',b[b.length-1].date),z=volumeQuality(s,'US',s[s.length-1].date);
 assert.notEqual(a.score,null);assert.notEqual(z.score,null);
 assert.ok(a.score!>z.score!);assert.ok(a.score!<=100&&z.score!>=0);
 assert.equal(a.parts.reduce((n,p)=>n+p.max,0),100);
 assert.equal(a.coverage,80);assert.equal(a.score,a.technical);
});
test('only observed mature archived results contribute to event score',()=>{
 const b=fixture(),n=b.length,cut=b[n-1].date;
 const a=volumeQuality(b,'US',cut,[b[n-30].date]);
 assert.equal(a.coverage,100);assert.notEqual(a.parts[5].points,null);
 const recent=volumeQuality(b,'US',cut,[b[n-30].date,b[n-2].date]);
 assert.equal(recent.parts[5].points,null);
 assert.equal(volumeQuality(b,'US',cut,[addDays(cut,10)]).parts[5].points,null);
 const s=fixture(false),z=volumeQuality(s,'US',cut,[s[n-30].date]);
 assert.ok(a.parts[5].points!>z.parts[5].points!);
});
test('archive filter excludes fiscal period proxies and non-results events',()=>{
 assert.deepEqual(archivedEarnings([{date:'2025-01-02',kind:'EARNINGS',sources:['graded earnings']},{date:'2025-01-02',kind:'RESULTS',sources:['transformation archive']},{date:'2025-01-03',kind:'GUIDANCE',sources:['transformation archive']},{date:'2025-02-30',kind:'EARNINGS',sources:['graded earnings']}]),['2025-01-02']);
});

test('delayed completed session shows a dated score only within three sessions',()=>{
 const b=fixture(),cut=b[b.length-1].date;
 const old=b.slice(0,-1), report=volumeQualityWithFreshness(old,'US',cut);
 assert.notEqual(report.score,null);assert.equal(report.staleSessions,1);
 assert.equal(report.asOf,old[old.length-1].date);
 assert.match(report.warnings[0],/unavailable/);
 assert.equal(report.score,volumeQuality(old,'US',old[old.length-1].date).score);
 assert.equal(volumeQualityWithFreshness(b.slice(0,-4),'US',cut).score,null);
 assert.equal(volumeQualityWithFreshness(old.slice(-40),'US',cut).score,null);
 assert.equal(volumeQualityWithFreshness(b,'US',cut).staleSessions,0);
});

test('shortlist fallback scores verified chart history and explains sparse or mismatched inputs', async () => {
 const {tableVolumeFromChart}=await import('../command-center/table-volume');
 const b=fixture(),cut=b.at(-1)!.date;
 const pack=(bars:VolumeBar[])=>({t:bars.map(z=>Date.parse(z.date)),o:bars.map(z=>z.open),h:bars.map(z=>z.high),
  l:bars.map(z=>z.low),c:bars.map(z=>z.close),v:bars.map(z=>z.volume)});
 const raw={ok:true,market:'US',ticker:'ABC',interval:'1d',basis:'price',requestedExchange:null,bars:pack(b)};
 assert.equal(tableVolumeFromChart(raw,'US','ABC',cut)?.score,volumeQuality(b,'US',cut).score);
 assert.equal(tableVolumeFromChart({...raw,provenance:{lastBarFromQuote:true}},'US','ABC',cut)?.staleSessions,1);
 assert.match(tableVolumeFromChart({...raw,bars:pack(b.slice(-40))},'US','ABC',cut)?.warnings[0]??'',/110 valid/);
 assert.equal(tableVolumeFromChart(raw,'IN','ABC',cut),null);
 assert.equal(tableVolumeFromChart({...raw,ticker:'XYZ'},'US','ABC',cut),null);
 const bse={...raw,market:'IN',requestedExchange:'BSE',symbol:'ABC.BO'};
 assert.equal(tableVolumeFromChart(bse,'IN','ABC',cut,'BSE')?.venue,'BSE');
 assert.equal(tableVolumeFromChart({...bse,symbol:'ABC.NS'},'IN','ABC',cut,'BSE'),null);
 assert.equal(tableVolumeFromChart(bse,'IN','ABC',cut),null);
});
