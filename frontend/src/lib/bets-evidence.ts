import { BET_RULES as B, CORE, QUESTIONS, type Bet, type QId } from './bets';
import { CHART_RULES as C } from './bets-chart';
import { CAT_DAYS } from './bets-catalyst';
import { riskBlock } from './bets-risk';

export const evidenceRule: Record<QId,string> = {
  theme: 'Two of three signals must agree. Look for structural demand, industry growth at least '+B.indUp+' points ahead of the median and positive flows without negative relative performance.',
  edge: 'A single event confirmed by the company within '+CAT_DAYS+' days. Size must reach 25% of annual sales or fixed assets, 10% of market value or 50% of capacity.',
  growth: 'Quarterly sales growth ≥15% and EPS growth ≥25%. Check the low-base exception, deceleration, latest result grade and guidance cuts.',
  change: 'Operating margin must rise by at least 1 percentage point and return on capital must hold or improve.',
  trust: 'Forensic score ≥'+B.forensic+', with no promoter pledges and share count growth ≤3% where reported. Only available checks count.',
  cash: 'Three-year cash/profit ≥'+B.cash+', return on capital ≥'+B.roce+'% and debt/equity below '+B.debt+'.',
  triple: 'Five-year growth ≥'+B.need+'% a year at a positive P/E up to 60. Check cyclicality and exceptional income.',
  trend: 'Close above a rising 50-day EMA above a rising 200-day EMA, with positive relative strength over 20 sessions.',
  base: 'Cup, handle, flat base or VCP. Look for volume ≤'+C.dry+'× and no heavy breakdown.',
  break: 'Breakout close within 3% above the pivot, volume ≥'+C.volX+'×, close in the top quarter, volume score ≥'+C.score+' and stop distance ≤'+C.maxStop+'%. Retests use separate rebound rules.',
};
export function firstBlocker(b:Bet){
  const failed = b.qs.find(q => q.s === 'no' && CORE.includes(q.id)) ??
    b.qs.find(q => q.s === 'no' && q.id === 'change');
  const required = b.qs.find(q => CORE.includes(q.id) && q.s !== 'yes');
  const risk = riskBlock(b.ch);
  const chart = b.qs.find(q => ['trend','base','break'].includes(q.id) && q.s !== 'yes');
  const q = failed ?? required ?? (risk ? b.qs.find(q=>q.id==='break') : chart) ?? b.qs.find(q => q.s !== 'yes');
  if(!q) return null;
  const question = QUESTIONS.find(x=>x.id===q.id)!;
  return { ...question, reason: (q.id==='break' && risk) || q.lines.find(l=>l.s==='no')?.t ||
    q.lines.find(l=>l.s!=='yes')?.t || q.hand || 'Further evidence needed.' };
}
export function dilutionCase(b:Bet, dilution:number){
  const {pe,g5} = b.fig;
  if (!b.mult || pe == null || pe <= 0 || !b.px || b.px <= 0 || g5 == null ||
      !Number.isFinite(dilution) || dilution < 0 || dilution>100) return null;
  const shares = 1+dilution/100;
  return { eps:b.px/pe, needed:100*(3**(1/B.years)*shares-1),
    multiple:b.mult.same/shares**B.years, stress:b.mult.stress/shares**B.years };
}
