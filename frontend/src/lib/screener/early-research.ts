import {annualColumns} from '../company-lab/cash-three';
import type {ScreenRow} from './types';
import type {EarlyCompany,EarlyEvent,EarlyRow} from './early-change';
import projectReviews from '../../data/early-history/project-reviews.json';
import reviews from './early-reviewed.json';

type Table=Parameters<typeof annualColumns>[0];
export type EarlyFund={t:string; basis:string; annual:Table; cash:Table; observed:string};
export type Accounts={sales:number; year:string; basis:string; cfo?:number};
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const within=(day:string,asOf:string,days:number)=>{
  const age=Date.parse(asOf)-Date.parse(day);
  return age>=0&&age<days*86400000;
};

// A document annotation can qualify only that exchange attachment. The
// underlying disclosure remains intact. No annotation travels back in time.
const reviewed=new Map([...reviews,...projectReviews].map(r=>[r.t+'|'+r.date+'|'+r.doc,r]));
export function attachReview(t:string,e:EarlyEvent,asOf:string){
  if(!e.primary||!e.url)return;
  const u=new URL(e.url);
  if(!/^(?:nsearchives\.nseindia\.(?:com|in)|www\.bseindia\.com)$/i.test(u.hostname))return;
  const r=reviewed.get(t+'|'+e.date+'|'+u.pathname.split('/').pop());
  if(!r||r.available>asOf)return;
  const {t:_ticker,doc:_doc,date:_date,...review}=r;
  e.review=review;
}

function latest(table:Table,metric:string,scope:string,asOf:string){
  const series=annualColumns(table,metric,scope);
  if(!series)return;
  const x=series.at(-1),prev=series.at(-2);
  if(!x||!prev||!finite(x.value)||!within(x.end,asOf,457)||x.basis!==scope||prev.basis!==scope||
    x.end.slice(5,7)!==prev.end.slice(5,7)||+x.end.slice(0,4)!==+prev.end.slice(0,4)+1||
    series.filter(c=>c?.end===x.end||c?.end===prev.end).length!==2)return;
  return {...x,value:x.value};
}
export function annualContext(f:EarlyFund,asOf:string):Accounts|undefined{
  if(!['standalone','consolidated'].includes(f.basis)||!within(f.observed,asOf,457))return;
  const keys=Object.keys(f.annual?.rows??{}).map(k=>k.toLowerCase().trim()).filter(k=>k==='sales'||k==='revenue');
  if(keys.length!==1)return;
  const sales=latest(f.annual,keys[0],f.basis,asOf);
  if(!sales||sales.value<=0||sales.end>f.observed)return;
  const cash=latest(f.cash,'cash from operating activity',f.basis,asOf);
  return {year:sales.label,basis:f.basis,sales:sales.value,...(cash?.end===sales.end?{cfo:cash.value}:{})};
}

// This is a research queue, not a return estimate. Keep very early clues
// visible before the annual accounts reflect them. Financial context is
// from the current snapshot, never proof of a later announcement.
export function research(row:EarlyRow,c:EarlyCompany,s:Partial<ScreenRow>|undefined,accounts:Accounts|undefined,asOf:string){
  const first=row.evidence[0];
  const proof=row.evidence.filter(e=>e.confirmed&&!e.review?.watch&&within(e.date,asOf,90));
  const order=proof.find(e=>e.kind==='order');
  const meaningfulOrder=!!accounts&&!!order&&(order.amountFloor?.cr??order.amountCr??0)>=accounts.sales*.1;
  const capital=proof.some(e=>e.kind==='capital'&&(e.amountCr??0)>=.05*row.mc);
  const control=proof.some(e=>e.kind==='control');
  const capacity=proof.some(e=>e.kind==='capacity'&&!/lab opened|scope to verify|production resumed/i.test(e.label)&&!e.review?.subsidiary&&!/subsidiar|\bWOS\b/i.test(e.text));
  const deliveries=proof.some(e=>e.kind==='product');
  const demand=deliveries||meaningfulOrder;
  const small=row.mc<=1000;
  const fresh=within(row.date,asOf,90);
  const incomplete=first.kind==='capacity'&&!first.review&&/scope to verify/i.test(first.label);
  if(incomplete||first.review?.watch)row.status='watch';
  if(first.review?.watch)row.risks=row.risks.filter(x=>x!=='Verify execution in the primary filing');
  const low=first.kind==='order'&&first.confirmed&&(first.amountFloor?.cr??first.amountCr??0)<(accounts?.sales??row.mc)*.1;
  if(low&&first.amountCr!=null)row.risks.push('Award below 10% of '+(accounts?'annual sales':'market cap'));
  if(first.kind==='order'&&!accounts&&first.confirmed)row.risks.push('Annual sales unavailable. Market cap is a size reference only.');
  if(first.review?.subsidiary)row.risks.push('Subsidiary project · verify the share attributable to the parent');
  if(first.review?.recap)row.risks.unshift('Repeat disclosure · exclude from fresh changes');
  const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const [m,y,...rest]=(s?.q??'').split(' ');
  const validQuarter=months.includes(m)&&/^\d{4}$/.test(y)&&!rest.length&&
    within(new Date(Date.UTC(+y,months.indexOf(m)+1,0)).toISOString().slice(0,10),asOf,183);
  const revenue=validQuarter&&finite(s?.revQYoY)?s.revQYoY:undefined;
  const eps=validQuarter&&finite(s?.epsQYoY)?s.epsQYoY:undefined;
  const move=finite(s?.perf3M)?s.perf3M:undefined;
  const liquid=finite(c.advCr)&&c.advCr>=.25;
  const cash=accounts?.cfo;
  const operating=finite(revenue)&&revenue>=20&&finite(eps)&&eps>=20;
  const paired=(capital||control)&&(capacity||demand)||capacity&&demand;
  const blocked:string[]=[];
  if(!small)blocked.push('Above ₹1,000 Cr');
  if(!fresh)blocked.push('Lead older than 90 days');
  if(!paired)blocked.push(proof.length<2?'Fewer than two confirmed changes':'Changes do not form a qualifying pair');
  if(row.status!=='signal')blocked.push('Watch only');
  if(!liquid)blocked.push('Trading below ₹25 lakh a day or unknown');
  if(!finite(cash)||cash<=0)blocked.push(finite(cash)?'Operating cash not positive':'Operating cash unknown');
  if(!finite(c.de))blocked.push('Debt/equity unknown');
  if(!finite(c.plg))blocked.push('Promoter pledge unverified');
  if(!finite(c.fsc))blocked.push('Forensic score unavailable');
  if(row.risks.some(x=>!/Check dilution/.test(x)))blocked.push('Open risk checks');
  const priority=blocked.length===0;
  const restart=!!order&&proof.some(e=>e.label==='Production resumed'&&!/maintenance|routine|scheduled shutdown/i.test(e.text));
  const lead=row.evidence.some(e=>within(e.date,asOf,90)&&!e.review?.watch&&
    ['control','leadership','capital','credit','product','acquisition','turnaround'].includes(e.kind));
  const uncertainOrder=capacity&&!!order&&!meaningfulOrder;
  const clue=small&&fresh&&!first.review?.recap&&!priority&&(lead||paired||uncertainOrder||restart||
    row.status==='signal'&&(capacity||meaningfulOrder||!!first.review?.subsidiary)&&operating);
  const headline=priority?'Small company · linked changes':paired?'Multiple reported changes':
    restart?'Restart and orders · verify scale':uncertainOrder?'Plant and orders · verify scale':lead&&small&&row.status==='watch'?'Early lead · verify execution':first.review?.recap?'Repeated disclosure':
    row.status==='watch'?'Evidence to check':operating?'Event + sales and EPS growth':'Single business event';
  const caution=first.review?.watch?first.review.note.split('. ')[0]:
    row.risks[0]??(finite(cash)&&cash<=0?'Operating cash '+(cash===0?'was zero':'was negative')+' in '+accounts!.year:
      finite(move)&&move>=50?'Already up '+move.toFixed(1)+'% in three months':
      uncertainOrder?'Check new award size separately from total backlog':!liquid?'Liquidity needs verification':!paired?'No second qualifying business change':
      !small?'Above ₹1,000 Cr':!finite(cash)?'Operating cash unavailable':priority?'Check execution and dilution':'Risk data incomplete');
  row.research={priority,clue,paired,blocked,confirmed:proof.length,headline,caution,...accounts,quarter:validQuarter?s!.q!:undefined,revenue,eps,move};
  return row;
}
