import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePortfolioState,requirePortfolioRevision,PortfolioConflict} from '../portfolio-durable';
test('legacy holdings remain visible and version starts at zero',()=>{
 const x=decodePortfolioState(['SYNTH']);
 assert.equal(x.exists,true);assert.equal(x.version,0);assert.equal(x.holdings[0].symbol,'SYNTH');
 assert.equal(decodePortfolioState(null).exists,false);
 assert.equal(decodePortfolioState({holdings:[],updatedAt:'2026-12-04'}).exists,true);
 assert.throws(()=>decodePortfolioState({holdings:null}),/Invalid/);
});
test('full replacement requires exact revision; stale or missing revisions fail closed',()=>{
 for(const expected of [undefined,null,0,3,'4',NaN])assert.throws(()=>requirePortfolioRevision(4,expected,true),PortfolioConflict);
 assert.doesNotThrow(()=>requirePortfolioRevision(4,4,true));
 assert.doesNotThrow(()=>requirePortfolioRevision(4,undefined,false));
 assert.throws(()=>requirePortfolioRevision(4,3,false),PortfolioConflict);
});
