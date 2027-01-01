import type {ListItem} from './results-book';

export type Print = Pick<ListItem,'t'|'sg'|'pg'|'turn'|'cash'|'fin'|'gd'|'sx'|'pe'> & {
  eg?:number; fd?:string; q?:string; tier?:string;
};
const known=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export const groups = {
  split:'Conflicting figures', recovery:'Back in profit', supported:'Growth with cash',
  lagging:'Growth lagging the index', watch:'Other', missing:'Needs evidence'
} as const;
export type Lane = keyof typeof groups;
export function earningsLens(r:Print):{lane:Lane;check:string;facts:string[]} {
  const {sg:s,pg:p,eg:e,cash:c,sx:x}=r;
  const facts:string[]=[];
  if(known(s))facts.push('Sales '+s+'%');
  if(r.turn) facts.push(r.turn==='profit'?'Loss → profit':r.turn==='toloss'?'Profit → loss':'Still loss-making');
  else if(known(p)) facts.push('PAT '+p+'%');
  if(known(e)&&!r.turn)facts.push('EPS '+e+'%');
  if(known(c)&&!r.fin&&!r.turn)facts.push('CFO/PAT '+Number(c.toFixed(3))+'×');
  if(known(x))facts.push(x+' pp vs index since reaction');
  if(known(r.pe)&&r.pe>0)facts.push('P/E '+r.pe+'×');
  if(r.gd) facts.push('Guidance '+r.gd);
  const mark=(lane:Lane,check:string)=>({lane,check,facts});
  if(r.turn==='loss'||r.turn==='toloss')return mark('watch','Check liquidity and the path to break-even.');
  if(r.gd==='lowered'&&(r.turn==='profit'||(known(p)&&p>0)))return mark('split','Profit improved but guidance fell. Check which assumptions changed.');
  if(r.turn==='profit')return mark('recovery','Check whether operations or one-off gains drove the return to profit.');
  if(known(p)&&known(e)&&((p>0&&e<=0)||(e>0&&p<=0)))
    return mark('split','PAT and EPS disagree. Reconcile the share count and earnings basis.');
  if(!known(s)||!known(p))return mark('missing','Verify both year-ago comparisons in the filing.');
  if(s>0&&p<=0)return mark('split','Sales rose without profit growth. Check costs, margins and interest.');
  if(s<=0&&p>0)return mark('split','Profit grew without sales growth. Check other income and tax.');
  if(s<=0||p<=0)return mark('watch','Look for a recovery in sales and earnings.');
  if(!r.fin&&known(c)&&c<1)return mark('split','Cash flow trails reported profit. Check the cash-flow period and working capital.');
  if(known(x)&&x<0)return mark('lagging','Sales and profit rose. Check the relative trend and valuation before assuming a bargain.');
  if(!r.fin&&known(c)&&c>=1)return mark('supported','Check whether cash conversion can persist after working-capital swings.');
  return mark('watch',r.fin?'Review asset quality and provisions.':'Check operating cash flow before relying on profit growth.');
}

export function comparePrints(a:Print,b:Print) {
  const match=!!a.q?.trim() && a.q===b.q && a.t!==b.t;
  const delta=(x?:number,y?:number)=> match&&known(x)&&known(y)?Number((x-y).toFixed(2)):null;
  return {match,sales:delta(a.sg,b.sg),pat:a.turn||b.turn?null:delta(a.pg,b.pg),
    eps:a.turn||b.turn?null:delta(a.eg,b.eg)};
}

type ScanInput = Pick<import('../app/(dashboard)/earnings/types').EarningsScanCard,
 'symbol'|'period'|'reportType'|'grade'|'revenueYoY'|'patYoY'|'epsYoY'|'isBanking'|'pe'|'dataAge'|'dataQuality'|'dataStatus'> &
 {quarters: {period:string;pat:number;eps:number}[]};
export function scanPrint(c:ScanInput):Print {
 const period=c.period?.trim();
 const m=/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (20\d\d)$/.exec(period);
 const now=c.quarters?.find(r=>r.period===period);
 const prior=m?c.quarters?.find(r=>r.period===m[1]+' '+(Number(m[2])-1)):undefined;
 const base={t:c.symbol, q:m?[period,c.reportType].filter(Boolean).join(' · '):undefined};
 if(!m||!now||c.dataQuality==='PRICE_ONLY'||c.dataAge==='stale'||c.dataAge==='missing'||
   c.dataStatus==='MISSING'||c.dataStatus==='ESTIMATED')return base;
 const pat=now.pat, prev=prior?.pat;
 const turn=known(pat)&&pat<0?(known(prev)&&prev>=0?'toloss':'loss'):
    known(prev)&&prev<0&&known(pat)&&pat>0?'profit':undefined;
 return {...base,tier:c.grade,fin:c.isBanking,pe:c.pe??undefined,turn,
   sg:c.revenueYoY??undefined,
   pg:known(prev)&&prev>0&&known(pat)&&pat>=0?c.patYoY??undefined:undefined,
   eg:known(prior?.eps)&&prior.eps>0&&known(now.eps)?c.epsYoY??undefined:undefined};
}
