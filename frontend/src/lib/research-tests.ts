import type {ListItem} from './results-book';
import type {Bet} from './bets';
const known=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);

// Set prior sales to 100. Attribute the sales/margin interaction to margin.
// Changes are percentage points of prior operating profit, not margin points.
export function operatingBridge(r:ListItem,shock=1){
 const {sg,om,omp,opmChange}=r;
 if(r.fin||!known(sg)||sg<=-100||!known(om)||!known(omp)||omp<=0||!known(shock)||shock<0)return null;
 // Two rounded levels can differ slightly from a separately reported change.
 if(known(opmChange)&&Math.abs(om-omp-opmChange)>0.151)return null;
 const volume=1+sg/100, mix=100*volume*(om-omp)/omp;
 const growth=sg+mix, limit=omp/volume, cushion=om-limit;
 const stressed=100*(volume*(om-shock)/omp-1);
 if(![mix,growth,limit,cushion,stressed].every(Number.isFinite))return null;
 return {growth,mix,limit,cushion,stressed,
   fragile:growth>1e-8&&stressed<=1e-8,
   divergence:!r.turn&&known(r.pg)&&r.pg>0&&growth<=1e-8};
}

// Consecutive positive YoY net profit comparisons in the supplied series.
// Exclude turnarounds, gaps and half-year labels. Never infer consensus beats.
export function profitRun(r:ListItem){
 const p=r.pq;
 if(!p||!/^Q[1-4]\b/i.test(r.q??''))return null;
 let n=0;
 for(let i=p.length-1;i>=4;i--){
  const curr=p[i],prev=p[i-4];
  if(!known(curr)||!known(prev)||prev<=0)break;
  if(i===p.length-1&&(r.turn||!known(r.pg)||Math.sign(curr-prev)!==Math.sign(r.pg)))break;
  if(curr<=prev)return n;
  n++;
 }
 return n||null;
}

export type Model={years:number; ceiling:number; dilution:number; delay:number; target:number};
export const initialModel:Model={years:5,ceiling:25,dilution:0,delay:0,target:5};
export function reverseCase(b:Bet,{years,ceiling,dilution,delay,target}:Model){
 const {pe,g5}=b.fig;
 if(!known(pe)||pe<=0||![years,ceiling,dilution,delay,target].every(known)||years<=delay||
   !Number.isInteger(years)||!Number.isInteger(delay)||delay<0||target<=1||ceiling<=0||dilution<0)return null;
 const exit=Math.min(pe,ceiling), shares=(1+dilution/100)**years;
 const required=100*((target*pe/exit*shares)**(1/(years-delay))-1);
 // The board's rate is an EPS assumption. New shares here are extra issuance
 // beyond that assumption, with no incremental earnings for the proceeds.
 const scenario=known(g5)&&g5>-100?(1+g5/100)**(years-delay)*exit/pe/shares:null;
 // Hold this exit multiple fixed when solving for an alternative entry.
 const maxEntryPE=scenario==null?null:scenario*pe/target;
 const floor=exit/pe/shares;
 const roe=b.quality?.roe;
 const retention=known(roe)&&roe>0&&!b.quality?.invalidDebt?100*required/roe:null;
 if(![required,floor,...(scenario==null?[]:[scenario,maxEntryPE]),...(retention==null?[]:[retention])].every(known))return null;
 return {exit,required,retention,scenario,maxEntryPE,floor,
   gap:scenario!=null&&known(g5)?g5-required:null,meets:scenario==null?null:scenario>=target};
}

const validDay=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function eventTiming(market:string,event:string|null,r?:ListItem){
 if(!r||!event||!validDay(event)||!validDay(r.fd))return 'Check dates';
 if(r.fd<event)return 'Before event';
 if(market!=='IN')return 'Check fiscal year';
 const m=/^Q([1-4])\s*FY\s*(?:20)?(\d{2})$/i.exec(r.q??'');
 if(!m)return 'Check period';
 const month=Number(m[1])*3,year=1999+Number(m[2]);
 const start=new Date(Date.UTC(year,month,1)).toISOString().slice(0,10);
 const end=new Date(Date.UTC(year,month+3,0)).toISOString().slice(0,10);
 if(end>r.fd||Date.parse(r.fd)-Date.parse(end)>180*86400000)return 'Check period';
 if(event>end)return 'Before event';
 return event<start?'Full quarter after':'Same quarter';
}
