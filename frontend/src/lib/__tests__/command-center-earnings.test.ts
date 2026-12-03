import {test} from 'node:test';
import assert from 'node:assert/strict';
import {periodDate,quarterGrowth} from '../command-center/earnings-growth';
test('period matching uses same fiscal quarter instead of adjacent observations',()=>{
 const rows=quarterGrowth([{date:'2025-03-31',revenue:100,eps:1},{date:'2025-06-30',revenue:200,eps:-1},{date:'2026-03-31',revenue:125,eps:2},{date:'2026-06-30',revenue:220,eps:1},{date:'2027-03-31',revenue:999,eps:999}],'2026-12-03');
 assert.equal(rows.length,4);assert.equal(rows[2].revenueYoY,25);assert.equal(rows[2].epsYoY,100);assert.equal(rows[3].epsYoY,null);assert.equal(rows[0].revenueYoY,null);
});
test('Indian fiscal month labels and invalid dates are handled',()=>{
 assert.equal(periodDate('Sep 2026'),'2026-09-30');assert.equal(periodDate('Feb 2024'),'2024-02-29');assert.equal(periodDate('2026-02-30'),null);assert.equal(periodDate('TTM'),null);
});
