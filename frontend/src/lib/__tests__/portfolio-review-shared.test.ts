import {test} from 'node:test';
import assert from 'node:assert/strict';
import {portfolioReview} from '../thesis/portfolio-review';
import type {ThesisAssessment,ThesisStatus} from '../thesis/status';
const a=(status:ThesisStatus):Pick<ThesisAssessment,'status'|'checked'|'triggered'>=>({status,checked:[],triggered:[]});
test('portfolio and exit views use held-only fundamental evidence; unknown is not neutral',()=>{
 const r=portfolioReview([{symbol:'A',origin:'book',state:'done',assessment:a('WEAKENING')},{symbol:'B',origin:'bench',state:'done',assessment:a('BROKEN')},{symbol:'C',origin:'both',state:'idle',assessment:null},{symbol:'D',origin:'book',state:'done',assessment:a('NEUTRAL'),capex:{state:'commissioned_not_earning'}}]);
 assert.equal(r.held.length,3);assert.deepEqual(r.flagged.map(x=>x.symbol),['A']);assert.equal(r.unassessed,1);assert.equal(r.counts.NEUTRAL,1);assert.equal(r.unread,1);assert.deepEqual(r.capexWatch.map(x=>x.symbol),['D']);
});
