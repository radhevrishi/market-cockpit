import {test} from 'node:test';
import assert from 'node:assert/strict';
import {homeLocation,rooms,sections} from '../home-focus';
import {nextCoverage} from '../screener/hidden-candles';
test('each Home section and focused research link opens only the intended view',()=>{
  for(const [key] of sections)assert.equal(homeLocation('#home-'+key).section,key);
  for(const [room] of rooms)assert.deepEqual(homeLocation('#home-research-'+room),{section:'research',room});
  assert.equal(homeLocation('#home-act').section,'book');
  assert.equal(homeLocation('#home-data-freshness').room,'checks');
  for(const hash of ['','#home-strong','#recent-earnings','#home-other'])assert.equal(homeLocation(hash).section,'today');
});
test('partial archive recovery waits for meaningful coverage advances without delaying a newly usable screen',()=>{
 for(const n of [2,61,63,84,121,245])assert.equal(nextCoverage(n-1,245),n);
 assert.equal(nextCoverage(130,245),155);
});

import {indiaWatch,eventDay,recentNews} from '../home-focus';
test('watchlist symbols are unique across supported formats, with US explicitly separate',()=>{
 assert.deepEqual(indiaWatch(['NSE:ABC','abc.ns',{ticker:'DEF.NS'},{symbol:'DEF'},'US:XYZ',null,7]),['ABC','DEF']);
 assert.deepEqual(indiaWatch(null),[]);
});
test('upcoming dates span the year end and headlines must have a genuine recent timestamp',()=>{
 assert.equal(eventDay('2027-01-05','2026-12-29'),7);
 assert.equal(eventDay('2027-01-06','2026-12-29'),null);
 const now=Date.parse('2027-01-01T04:30:00Z');
 assert.ok(recentNews('2026-12-31T22:15:00Z',now,24));
 for(const x of ['2027-01-02','2026-12-29',null,'bad'])assert.equal(recentNews(x,now,24),false);
});
