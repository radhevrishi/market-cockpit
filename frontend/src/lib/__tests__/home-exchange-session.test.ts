import {test} from 'node:test';
import assert from 'node:assert/strict';
import {indiaSession,usSession} from '../home-status';
import {sessionOpen} from '../exchange-calendar';

test('Home shows the NYSE holiday in the Jan 1 screenshot, next Monday at 20:00 IST',()=>{
  const t=new Date('2027-01-01T21:57:00+05:30');
  const us=usSession(t);
  assert.equal(us.open,false);
  assert.equal(us.label,'Closed · opens Mon 4 Jan 09:30 ET (20:00 IST)');
  assert.equal(us.nextOpenMs,Date.parse('2027-01-04T14:30:00Z'));
  assert.equal(indiaSession(t).label,'Closed · opens Mon 4 Jan 09:15 IST');
  assert.equal(indiaSession(new Date('2027-01-01T09:15:00+05:30')).open,true);
});
test('NYSE early closes use 13:00 local, including summer and winter offsets',()=>{
  for(const [date,close,ist] of [['2025-07-03','17:00','22:30'],['2026-11-27','18:00','23:30'],['2026-12-24','18:00','23:30']]){
    const ms=Date.parse(date+'T'+close+':00Z'),before=usSession(new Date(ms-1));
    assert.equal(before.open,true);
    assert.equal(before.label,'Open · closes 13:00 ET ('+ist+' IST)');
    assert.match(before.note,/Early close/);
    const after=usSession(new Date(ms));
    assert.equal(after.open,false);
    assert.ok(after.nextOpenMs!>ms);
  }
  assert.equal(usSession(new Date('2026-12-24T18:00:00Z')).nextOpenMs,Date.parse('2026-12-28T14:30:00Z'));
});
test('next market open crosses DST in both directions and skips Good Friday and one-off closures',()=>{
  for(const [now,next] of [
    ['2027-03-12T21:01Z','2027-03-15T13:30Z'],['2027-11-05T20:01Z','2027-11-08T14:30Z'],
    ['2027-03-26T14:00Z','2027-03-29T13:30Z'],['2025-01-09T15:00Z','2025-01-10T14:30Z'],
    ['2027-07-05T16:00Z','2027-07-06T13:30Z'],
  ]){
    const t=Date.parse(next);
    assert.equal(usSession(new Date(now)).nextOpenMs,t);
    assert.equal(usSession(new Date(t-1)).open,false);
    assert.equal(usSession(new Date(t)).open,true);
  }
});
test('India honors NSE holidays and the exchange closing minute, US follows New York through IST midnight',()=>{
  assert.equal(indiaSession(new Date('2027-01-26T05:30Z')).open,false);
  for(const s of ['2027-01-25T10:00Z','2027-01-25T10:01Z','2027-01-01T03:45Z']){
    const t=new Date(s);
    assert.equal(indiaSession(t).open,sessionOpen('IN','regular',t));
  }
  assert.equal(usSession(new Date('2027-01-01T00:30:00+05:30')).open,true);
  assert.equal(usSession(new Date('2027-01-02T00:30:00+05:30')).open,false);
});
