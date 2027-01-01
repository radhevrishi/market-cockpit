import test from 'node:test';
import assert from 'node:assert/strict';
import {annualRecords,reconcileAnnual} from '../guidance-board/annual';
import {validateDoc,toIndexRow} from '../guidance-docs-store';
import {tidy} from '../guidance-board/normalise';
import {priceRead} from '../guidance-board/reaction';
const today='2027-01-01',rows=annualRecords([],today,'');
const by=(t:string)=>rows.find(r=>r.t===t)!;
test('historical replay preserves issuer wording, call date, scope, endpoints and publication cutoffs',()=>{
  assert.equal(rows.length,8);
  assert.ok(rows.every(r=>r.src.primary&&r.src.u?.includes('#page=')&&r.k==='RAISE'&&r.ch.every(c=>c.quote&&c.b)));
  assert.equal(by('FSL').ch[0].basis,'CONSTANT_CURRENCY');
  assert.equal(by('FSL').ch[0].d,0.25);
  assert.equal(by('POLYMED').ch[0].scope,'standalone');
  assert.equal(by('POLYMED').ch[0].bps,75);
  assert.equal(by('CPPLUS').ch[0].d,6.4);
  assert.equal(by('SMARTWORKS').ch[0].d,5);
  assert.equal(by('ADANIPORTS').d,'2026-10-28');
  assert.deepEqual(by('ADANIPORTS').ch.map(c=>c.d),[2.27,3.92,23.08]);
  assert.ok(!annualRecords([],'2026-11-12','').some(r=>r.t==='CPPLUS'));
});
test('NSE domain aliases and BSE historical links cannot reset event dates or duplicate truncated figures',()=>{
  const r=by('SMARTWORKS'),a=by('ADANIPORTS');
  const truncated={...r,src:{...r.src,u:r.src.u!.replace('.in/','.com/').split('#')[0]},ch:[{...r.ch[0],a:[33,33] as [number,number]}],d:'2026-11-05'};
  const misdated={...a,d:'2026-10-05',src:{...a.src,u:'https://www.bseindia.com/xml-data/corpfiling/AttachHis/69b72943-f598-4937-8f18-084f50001c04.pdf'},ch:a.ch.slice(0,1)};
  const cleaned=reconcileAnnual([truncated,misdated],rows);
  assert.deepEqual(cleaned,rows);
  assert.deepEqual(tidy(reconcileAnnual(cleaned,rows)).rows.length,rows.length);
  assert.equal(reconcileAnnual([{...truncated,t:'DIFFERENT'}],rows).length,rows.length+1);
});
test('a new issuer needs no static mapping, retains management wording before text deletion and appears once',()=>{
  const res=validateDoc({market:'IN',ticker:'EXAMPLE',company:'Test',docId:'0123456789abcdef0123',kind:'TRANSCRIPT',filedAt:'2026-12-01T04:30:00Z',
    sourceHost:'nsearchives.nseindia.com',title:'Quarterly transcript',url:'https://nsearchives.nseindia.com/corporate/EXAMPLE_01122026100000_call.pdf',
    text:'We are raising our FY27 revenue growth guidance from 19% to 24%.'},'test');
  assert.ok(res.ok);
  const x=toIndexRow(res.doc,true,0);
  assert.equal(x.revisionQuotes?.length,1);
  const found=annualRecords([x,x],today,'').filter(r=>r.t==='EXAMPLE');
  assert.equal(found.length,1);assert.equal(found[0].ch[0].d,5);
  for(const item of [{...x,forwarded:true as const},{...x,market:'US' as const},{...x,filedAt:'2026-12-03'},{...x,revisionQuotes:['Could you raise annual FY27 revenue guidance from 19% to 24%?']}]){
    assert.ok(!annualRecords([item],today,'').some(r=>r.t==='EXAMPLE'));
  }
});
test('recent listings have a reaction without inventing a run-up, unavailable or stale pre-closes stay missing',()=>{
  const s={d:['2026-12-01','2026-12-02','2026-12-03'],c:[100,101,103]};
  const p=priceRead(s,s,s.d[1]);
  assert.equal(p?.run,null);assert.equal(p?.react,3);
  assert.equal(priceRead(s,s,s.d[0]),null);
  assert.equal(priceRead({...s,d:['2026-10-29',...s.d.slice(1)]},s,s.d[1]),null);
});
