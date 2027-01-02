import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createCashChecks,sameCashPage} from '../company-lab/chart-cash-cache';
import {indiaChartInputs,matchReportedCash} from '../company-lab/chart-india';
import {chartQuality} from '../command-center/chart-quality';
import {rawFromHtml} from '../screener/in-assemble';

// Reported standalone columns from https://www.screener.in/company/MBAPL/
// as checked 2 Jan 2027. In particular CFO + investing cash is −500, not −524.
const now=new Date('2027-01-02T03:00:00Z');
const tables=(cash:boolean)=>({
  a:{headers:['Mar 2025','Mar 2026','TTM'],rows:{Sales:[1058,1866,2139]}},
  q:{headers:['Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'],rows:{Sales:[450,612,395,416,715]}},
  cf:{headers:['Mar 2025','Mar 2026'],rows:{'Cash from Operating Activity':[96,-127],'Cash from Investing Activity':[-92,-373],
    ...(cash?{'Free Cash Flow':[-12,-524]}:{})}},
  bs:null,r:null,
});
const missing=indiaChartInputs({T:tables(false)},'standalone');
const reported=indiaChartInputs({T:tables(true)},'standalone');
const ttl=30*60_000;
test('MBAPL only recovers the reported FY FCF on a matching check and the ordinary read then reuses it',async()=>{
  let reads=0,clock=0;
  const cache=createCashChecks(async(t,basis)=>{
    assert.equal(t,'MBAPL');
    assert.equal(basis,'standalone');
    reads++;
    return reported;
  },ttl,()=>clock);
  assert.equal(cache.peek('MBAPL',missing),missing);
  assert.equal(reads,0);
  const a=cache.check('MBAPL',missing);
  const b=cache.check('MBAPL',missing);
  assert.equal(cache.peek('MBAPL',missing),missing);
  assert.deepEqual(await a,reported);
  assert.deepEqual(await b,reported);
  const indiaChart=cache.peek('MBAPL',missing);
  assert.equal(reads,1);
  const stats=chartQuality('IN',null,{rows:[],indiaChart},now);
  assert.equal(stats.fcf.v,'-28.1%');
  assert.equal(stats.rule.v,'30.8%');
  assert.match(stats.rule.tip!,/58.9%/);
  assert.equal(cache.peek('MBAPL2',missing),missing);
  assert.equal(cache.peek('MBAPL',{...missing,basis:'consolidated'}).fcf,null);
  assert.equal(cache.peek('MBAPL',{...missing,checkCash:{...missing.checkCash!,sales:1867}}).fcf,null);
  assert.equal(cache.peek('MBAPL',{...missing,growth:{...missing.growth!,end:'2026-12-31'}}).fcf,null);
  clock=ttl;
  assert.equal(cache.peek('MBAPL',missing),missing);
  assert.equal(reads,1);
});
test('failed or mismatched checks retry promptly, never sharing mismatched data',async()=>{
  let reads=0,clock=0;
  const cache=createCashChecks(async()=>{
    reads++;
    if(reads===1)throw Error('offline');
    return reads===2?{...reported,basis:'consolidated'}:reported;
  },ttl,()=>clock);
  assert.equal(await cache.check('MBAPL',missing),missing);
  assert.equal(await cache.check('MBAPL',missing),missing);
  assert.equal(reads,1);
  clock=60_000;
  assert.equal(await cache.check('MBAPL',missing),missing);
  assert.equal(cache.peek('MBAPL',missing),missing);
  clock*=2;
  assert.deepEqual(await cache.check('MBAPL',missing),reported);
  assert.equal(reads,3);
  assert.equal(await cache.check('MBAPL',reported),reported);
  assert.equal(await cache.check('BAD:ID',missing),missing);
  assert.equal(reads,3);
});
test('identical rounded growth does not allow restated quarterly sales to slip through',()=>{
  const changed=tables(true);
  changed.q.rows.Sales=[900,612,395,416,1430];
  const result=indiaChartInputs({T:changed},'standalone');
  assert.equal(result.growth?.value,missing.growth?.value);
  assert.equal(matchReportedCash(missing,result),missing);
});
test('KMEW relative canonical accepted only on exactly matching symbol and accounting basis',()=>{
  const html=readFileSync(join(__dirname,'fixtures/screener-company-kmew.html'),'utf8');
  const url='https://www.screener.in/company/KMEW/consolidated/';
  assert.ok(sameCashPage(html,url));
  assert.equal(indiaChartInputs(rawFromHtml(html),'consolidated').fcf?.cash,-111);
  assert.ok(sameCashPage('<link rel="canonical"\n href="'+url+'">',url));
  assert.ok(!sameCashPage(html,url.replace('consolidated/','')));
  assert.ok(!sameCashPage(html,url.replace('KMEW','OTHER')));
  assert.ok(!sameCashPage('<link rel="canonical" href="https://example.test/company/KMEW/consolidated/">',url));
  assert.ok(!sameCashPage(html+html,url));
  assert.ok(!sameCashPage('',url));
});

test('MARSONS issuer canonical requires explicit consolidated statements with matching issuer links',()=>{
  const url='https://www.screener.in/company/MARSONS/consolidated/';
  const html='<link rel="canonical" href="https://www.screener.in/company/MARSONS/"><div data-consolidated="true" id="company-info"></div>'+
    ['quarters','profit-loss','cash-flow'].map(id=>'<section id="'+id+'"><p>Consolidated Figures in Rs. Crores / <a href="/company/MARSONS/#'+id+'">View Standalone</a></p><table></table></section>').join('');
  assert.ok(sameCashPage(html,url));
  for(const bad of [html.replace('true','false'),html.replace('Standalone','Consolidated'),html.replace('MARSONS/#cash-flow','OTHER/#cash-flow'),
    html.replace('Consolidated Figures','Standalone Figures'),html.replace('MARSONS','OTHER'),html+html])
    assert.equal(sameCashPage(bad,url),false);
});
