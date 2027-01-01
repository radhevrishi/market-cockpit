import { BET_RULES, type Bet, type BetMarket } from './bets';

export interface QualityCheck {
  name:string;
  value:string;
  rule:string;
  state:'pass'|'risk'|'unknown';
  risk:string;
}

/** Separate from the ten-question strategy. Never infer zero pledge from absence of an alert. */
export function qualityOf(b:Bet,m:BetMarket) {
  const x=b.quality, f=b.fig, checks:QualityCheck[]=[];
  const pct=(v:number|null|undefined)=>v!=null && v>=0 && v<=100 ? v : null;
  const test=(name:string, n:number|null|undefined, unit:string, rule:string, ok:(v:number)=>boolean, risk:string)=>{
    const valid=n!=null && Number.isFinite(n);
    checks.push({name,rule,risk,value:valid?Number(n.toFixed(3))+unit:'Data unavailable',state:valid?(ok(n)?'pass':'risk'):'unknown'});
  };
  test('ROCE',f.roce,'%','≥ 18%',v=>v>=BET_RULES.roce,'Low returns on capital can make expansion destroy value.');
  test('ROE',x?.roe,'%','≥ 15%',v=>v>=15,'Weak returns on equity can limit compounding.');
  if(x?.invalidDebt || f.debt===99) checks.push({name:'Debt / equity',value:'Check equity',rule:'0 to < 0.75×',state:'risk',risk:'Leverage cannot be assessed until equity is verified.'});
  else test('Debt / equity',f.debt,'×','0 to < 0.75×',v=>v>=0 && v<BET_RULES.debt,'Debt service can absorb cash needed for growth.');
  test('3Y CFO / PAT',f.cash,'×','≥ 0.8×',v=>v>=BET_RULES.cash,'Reported profit may not fund working capital or expansion.');
  if(m==='IN'){
    test('Promoter stake',pct(x?.promoter),'%','≥ 40%',v=>v>=40,'Lower promoter ownership warrants checking incentives and dilution.');
    test('Promoter pledge',pct(x?.pledge),'%','0% of stake',v=>v===0,'A price decline may force promoters to post collateral or sell shares.');
  }
  // Trailing PEG is a historical lens only. Avoid dividing by a loss or a recovery from a tiny base.
  const eps=x?.epsTtm, sales=x?.salesTtm;
  const fragile=f.once || f.low || (eps!=null && eps>100 && (sales==null || eps>5*Math.max(sales,1)));
  const peg=eps!=null && eps>0 && f.pe!=null && f.pe>0 && !fragile && Number.isFinite(f.pe/eps) ? f.pe/eps : null;
  test('TTM sales growth',sales,'%','≥ 15%',v=>v>=15,'Weak demand could leave new capacity idle.');
  test('TTM EPS growth',eps,'%','≥ 20%',v=>v>=20,'Earnings growth may fall short of the five-year case.');
  test('Trailing PEG',peg,'','≤ 1.5',v=>v<=1.5,'The valuation leaves little room for slower earnings growth.');
  test('20-day turnover',b.adv,m==='IN'?' Cr':'M',m==='IN'?'≥ ₹1 Cr/day':'≥ $1M/day',v=>v>=1,'Thin trading can make a stop difficult to execute.');
  const failed=checks.filter(q=>q.state==='risk'), missing=checks.filter(q=>q.state==='unknown');
  return {checks,failed,missing,peg,fragile,pass:!failed.length&&!missing.length,
    core:checks.slice(0,4).every(q=>q.state==='pass'), runway:checks.slice(-4,-2).every(q=>q.state==='pass')};
}
