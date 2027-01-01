import test from 'node:test';
import assert from 'node:assert/strict';
import {rowFromIndia,convictionParts} from '../results-book';
import {datedSalesBasis,needsSalesBasis,needsSalesHistory,type StoredSales} from '../results-book-history';
import {indiaComparisons,type Trail} from '../india-call-consensus';
import {reviewCall} from '../call-review';

const table:StoredSales={ticker:'ACME',basis:'consolidated',
  headers:['Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'],sales:[61,86,86,100,95,120]};
const row=rowFromIndia({ticker:'ACME',quarter:'Q2 FY27',filing_date:'2026-10-25',sales_curr_cr:120,
  sales_yoy_pct:39.5,eps_curr:2.1,quarters_sales:table.sales,cash_basis:'standalone'},'MIXED','2026-10-25')!;
const trail:Trail={ticker:'ACME',observations:[{day:'2026-10-20',end:'Q2026-09-30',revenue:1.15e9,eps:null}],
 history:[{end:'2026-09-30',estimate:2,actual:2.1}]};

test('complete history can still need a sales basis, which unlocks only comparable beats',()=>{
 assert.equal(needsSalesHistory(row),false);
 assert.equal(needsSalesBasis(row),true);
 assert.equal(datedSalesBasis(row,table),'consolidated');
 assert.equal(datedSalesBasis({...row,t:'ACME-BE'},table),'consolidated');
 const updated={...row,salesBasis:datedSalesBasis(row,table)};
 assert.equal(needsSalesBasis(updated),false);
 assert.deepEqual(convictionParts(row,null,'IN'),convictionParts(updated,null,'IN'));
 assert.equal(updated.tier,row.tier);
 assert.equal(row.salesBasis,undefined);
 const print=indiaComparisons(updated,trail,'2026-10-30')!.print;
 assert.equal(reviewCall({...updated,callPrint:print},'IN',[]).parts[1].available,12);
 const standalone=datedSalesBasis(row,{...table,basis:'standalone'});
 assert.equal(standalone,'standalone');
 for(const salesBasis of [standalone,undefined]){
  assert.deepEqual(indiaComparisons({...row,salesBasis},trail,'2026-10-30')?.print,{});
 }
});

test('a different period, unknown scope or even a slight disagreement cannot supply scope',()=>{
 for(const patch of [{salesBasis:'standalone' as const},{t:'OTHER'},{q:'Q3 FY27'},{q:'H1 FY27'},
  {fd:'2026-10-32'},{fd:'2027-03-01'},{fd:'2026-09-12'},{sg:39.6},{sg:null},{reportedSales:120.01},
  {sq:[61,87,86,100,95,120]},{sq:[86,100,94,120]},{sq:[86,100,95,121]},{precisionExcluded:true as const}]){
  assert.equal(datedSalesBasis({...row,...patch},table),undefined);
 }
 for(const patch of [{basis:'unknown'},{basis:null},{ticker:'OTHER'},
  {headers:['Sep 2025','Mar 2026','Sep 2026'],sales:[86,90,120]},
  {headers:[...table.headers!,'Sep 2026'],sales:[...table.sales!,120]},
  {sales:[61,86,86,100,95,120.01]},{sales:[61,86,86,100,null,120]}]){
  assert.equal(datedSalesBasis(row,{...table,...patch}),undefined);
 }
});
