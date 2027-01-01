import test from 'node:test';
import assert from 'node:assert/strict';
import { peerEvidence } from '../rotation-engine/peer-confirmation';
import type { RotationPayload, StockRow } from '../rotation-engine/types';
import { breakoutRead } from '../chart-breakout-read';

const session = '2026-12-30';
const stock = (t: string, x1: number): StockRow => ({t,x1,x3:3,rs:80,rs1:75,rs4:60,v50:15,udv:1.6,
  fl:[],priceDate:session,ind:'ind:Test'} as unknown as StockRow);
const payload = (xs: number[]) => ({session,indexClose:session,stocks:xs.map((x,i)=>stock('S'+i,x))} as RotationPayload);

test('one company cannot confirm itself, and duplicate rows cannot boost breadth', () => {
  const p=payload([12,1,3,-2,-1]);
  p.stocks.push(p.stocks[0]);
  const s=peerEvidence(p).get('S0')!;
  assert.equal(s.mode,'solo');
  assert.equal(s.spread,12);
  assert.deepEqual([s.peers,s.ahead,s.strengthening],[4,2,4]);
  p.stocks[4].x1=2;
  const r=peerEvidence(p).get('S0')!;
  assert.equal(r.mode,'backed');
  assert.equal(r.spread,10.5);
  assert.equal(r.ahead,3);
});

test('same-day liquid industry medians agree with brute-force removal, ties and odd or even groups', () => {
  for (let n=5;n<=27;n++) {
    const p=payload(Array.from({length:n},(_,i)=>i*11%9-2));
    const actual=peerEvidence(p);
    for(const s of p.stocks){
      const peers=p.stocks.filter(r=>r!==s).map(r=>r.x1!).sort((a,b)=>a-b);
      const med=(peers[Math.floor((n-2)/2)] + peers[Math.floor((n-1)/2)])/2;
      assert.equal(actual.get(s.t)?.spread,s.x1!-med);
    }
  }
});

test('unmatched benchmarks, stale dates, different industries and sparse coverage cannot support leadership', () => {
  const p=payload([12,1,2,4,5,6]);
  assert.equal(peerEvidence({...p,indexClose:'2026-12-29'}).size,0);
  p.stocks[5].priceDate='2026-12-29';
  p.stocks[4].ind='ind:Other';
  assert.equal(peerEvidence(p).get('S0')?.spread,null);
  assert.equal(peerEvidence(p).has('S5'),false);
  const sparse=payload([12,1,2,4,5,6,7,8,9,10]);
  sparse.stocks.slice(5).forEach(s=>s.rs1=null);
  assert.equal(peerEvidence(sparse).get('S0')?.mode,'missing');
});

test('fading takes precedence and conflicts distinguish a warning from missing volume', () => {
  const p=payload([12,1,2,4,5,6]);
  const mode=()=>peerEvidence(p).get('S0')?.mode;
  p.stocks[0].udv=null;
  assert.equal(mode(),'missing');
  p.stocks[0].eps=-1;
  assert.equal(mode(),'conflict');
  p.stocks[0].rs=55;
  p.stocks[0].x1=-2;
  assert.equal(mode(),'fading');
});

const bars = () => Array.from({length:21},(_,i)=>({t:i,h:i<15?102:101,l:i<15?98:99,c:100,o:100,v:100}));
test('20-bar resistance, up-to-date volume and prior volatility windows omit latest candle', () => {
  const b=bars();
  Object.assign(b[20],{h:110,c:101,v:300});
  const read=breakoutRead(b)!;
  assert.equal(read.volume,3);
  assert.equal(read.setup,'Breakout faded');
  assert.equal(read.high,102);
  assert.ok(Math.abs(read.squeeze!-0.5)<1e-12);
  b[20].c=104;
  assert.equal(breakoutRead(b)?.setup,'Above resistance');
  Object.assign(b[20],{l:95,h:100,c:99});
  assert.equal(breakoutRead(b)?.setup,'Support recovered');
});

test('insufficient, unpriced and unordered candles do not produce artificial breakouts', () => {
  const b=bars();
  assert.equal(breakoutRead(b.slice(1)),null);
  b[10].v=0;assert.equal(breakoutRead(b)?.volume,null);
  b[12].l=105;assert.equal(breakoutRead(b),null);
  const repeated=bars();repeated[20].t=19;assert.equal(breakoutRead(repeated),null);
});
