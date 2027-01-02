import test from 'node:test';
import assert from 'node:assert/strict';
import {annualRecords,reconcileAnnual} from '../guidance-board/annual';
import {validateDoc,toIndexRow} from '../guidance-docs-store';
import {indiaRevisionQuotes,sectorRevisions} from '../guidance-board/sector-revisions';
import {tidy} from '../guidance-board/normalise';
import {priceRead} from '../guidance-board/reaction';
const today='2027-01-01',rows=annualRecords([],today,'');
const by=(t:string)=>rows.find(r=>r.t===t)!;
test('historical replay preserves issuer wording, call date, scope, endpoints and publication cutoffs',()=>{
  assert.deepEqual(rows.slice(0,8).map(x=>x.t),['ACUTAAS','COFORGE','CPPLUS','FSL','INDHOTEL','SMARTWORKS','POLYMED','ADANIPORTS']);
  assert.equal(rows.filter(r=>r.k==='RAISE').length,15);
  assert.ok(rows.every(r=>r.src.primary&&r.src.u?.includes('#page=')&&r.ch.every(c=>c.quote&&c.b)));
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
test('issuer-specific terms stay separate, with sources and comparable endpoints',()=>{
  assert.deepEqual(by('ARVSMART').ch.map(c=>[c.name,c.d,c.e]),[['Bookings',23.26,null],['Bookings growth',35,null]]);
  assert.deepEqual(by('CREDITACC').ch.map(c=>[c.name,c.bps,c.e]),[['ROA',110,null],['ROE',450,null]]);
  assert.deepEqual(by('PACEDIGITK').ch.map(c=>[c.b,c.a,c.d]),[[[3200,3400],[3300,3500],3.03]]);
  assert.deepEqual(by('AGARWALEYE').ch.map(c=>c.absolute),[5,15]);
  assert.equal(by('ACMESOLAR').k,'CONTEXT');
  assert.deepEqual(by('ACMESOLAR').ch.map(c=>[c.per,c.u,c.d]),[['By 2030','GW',50],['By 2030','GWh',100]]);
  assert.equal(by('DDEVPLSTIK').ch[0].d,13.77);
  assert.equal(by('EBGNG').ch[0].priorSource?.d,'2026-07-30');
  assert.equal(by('EBGNG').ch[0].d,10);
  assert.equal(by('SIYSIL').ch[0].d,2.5);
  assert.match(by('SIYSIL').why,/approximate/);
  assert.equal(by('SJS').k,'MIXED');
  assert.equal(by('SJS').ch[0].bps,200);
  assert.ok(by('SJS').ch[1].d!<0);
  for(const t of ['MACPOWER','KISSHT','LUMAXIND','DHOOTTRANS']){
    assert.equal(by(t).k,'CONTEXT');assert.equal(by(t).ch.length,0);assert.ok(by(t).text?.[0]);
  }
  assert.equal(annualRecords([],'2026-11-02','').find(r=>r.t==='SIYSIL'),undefined);
});
test('new sector disclosures require a management turn, no overlapping definitions or opposing moves',()=>{
  const text=(m:string,a='What changed?')=>'Moderator: Welcome to the call. Priya Kapoor: '+('Thank you for joining the conference. '.repeat(50))+m+' Analyst: '+a+' Priya Kapoor: Thank you. Moderator: We will now conclude.';
  const q=by('CREDITACC').ch[0].quote!.replace('FY27','FY2032').replace('5.8%','6.2%');
  const booking=by('ARVSMART').ch[0].quote!.replace("FY '27",'FY33');
  assert.deepEqual(indiaRevisionQuotes(text(q+' '+booking)),[q,booking]);
  assert.equal(sectorRevisions(q)[0]?.per,'FY32');
  assert.equal(sectorRevisions(booking)[0]?.per,'FY33');
  assert.deepEqual(indiaRevisionQuotes(q),[]);
  assert.deepEqual(indiaRevisionQuotes(text('Please ask your questions.',q)),[]);
  assert.deepEqual(indiaRevisionQuotes(text(q+' '+q.replace('6.2%','6.5%'))),[]);
  for(const invalid of [q.replace('ROA','credit cost'),q.replace('5.2%','3%'),q.replace('6.2%','4%'),q.replace('ROE','FY33 ROE'),
    q.replace('raised','have not raised'),booking.replace('INR2,600','INR2,60'),booking.replace('70%','30%'),booking.replace('bookings','collections')]){
    assert.deepEqual(sectorRevisions(invalid),[]);
  }
});
test('rupee ranges with a shared crore scale on each side never cross fiscal periods or scopes',()=>{
  const q=by('PACEDIGITK').ch[0].quote!;
  assert.equal(indiaRevisionQuotes(q).length,1);
  for(const invalid of [q.replace('our earlier','our FY26 earlier'),q.replace('3,300','3,100'),q.replace('3,300','3,600'),q.replace('3,400 crores','3,400 million'),q.replace('3,300','3,300 plus'),q.replace('our earlier','our standalone earlier')]){
    assert.deepEqual(indiaRevisionQuotes(invalid),[],invalid);
  }
});
test('sector pairs require current or next Indian FY on the announcement date, including rollover',()=>{
  const make=(filedAt:string,period:string)=>{
    const res=validateDoc({market:'IN',ticker:'EXAMPLE',company:'Test',docId:'0123456789abcdef0123',kind:'TRANSCRIPT',filedAt:filedAt+'T04:30:00Z',
      sourceHost:'nsearchives.nseindia.com',title:'Quarterly transcript',url:'https://nsearchives.nseindia.com/corporate/EXAMPLE.pdf',text:'A dated earnings call discussing management expectations.'},'test');
    assert.ok(res.ok);
    const x={...toIndexRow(res.doc,true,0),revisionQuotes:[by('CREDITACC').text![0].replace('FY27',period)]};
    return annualRecords([x],'2046-04-04','').find(r=>r.t==='EXAMPLE')?.k;
  };
  assert.equal(make('2026-10-29','FY24'),undefined);
  assert.equal(make('2026-10-29','FY39'),undefined);
  assert.equal(make('2026-10-29','FY28'),'RAISE');
  assert.equal(make('2046-03-31','FY46'),'RAISE');
  assert.equal(make('2046-04-01','FY46'),undefined);
  assert.equal(make('2046-04-01','FY47'),'RAISE');
});
test('a reviewed source cannot mask another valid metric or duplicate an existing pair',()=>{
  const r=by('PACEDIGITK'),url=r.src.u!.split('#')[0];
  const res=validateDoc({market:'IN',ticker:r.t,company:r.n,docId:'0123456789abcdef0123',kind:'TRANSCRIPT',filedAt:'2026-11-06T04:30:00Z',
    sourceHost:'nsearchives.nseindia.in',title:'Quarterly transcript',url,text:'A dated earnings call discussing management expectations.'},'test');
  assert.ok(res.ok);
  const x={...toIndexRow(res.doc,true,0),revisionQuotes:[r.ch[0].quote!,'We raised our FY27 EBITDA margin guidance from 19% to 21%.']};
  const items=annualRecords([x,x],today,'').filter(a=>a.t===r.t);
  assert.deepEqual(items.flatMap(a=>a.ch.map(c=>c.m)),['REVENUE','OP_MARGIN']);
  assert.ok(items.every(a=>a.d===r.d));
  assert.equal(new Set(items.map(a=>a.id)).size,items.length);
});
