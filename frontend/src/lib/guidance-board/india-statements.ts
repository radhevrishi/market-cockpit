// Alternate issuer statements. A group table and a parent table in the
// same document are distinct statements. Never fill gaps across tables.
import { quoteSupport, RP_MIN_RECORD_CK, RESULTS_PDF_VERSION, type RpRecord } from '../india-results-pdf';
import type { IndiaResult } from './india-results';

type Basis = Exclude<IndiaResult['basis'],'unverified'>;
type Pair = readonly [current:number,yearAgo:number];
interface ReviewedStatement {
  ticker:string; basis:Basis; period:string; end:string; filed:string;
  source:string; salesLakh:Pair; patLakh:Pair; basicEps:Pair;
  previous?:{source:string; salesLakh:Pair};
  operating?:{source:string; ebitdaCr:number; growth:number; margin:number; deltaBps:number};
}

const archive='https://nsearchives.nseindia.in/corporate/';
const reviewed:readonly ReviewedStatement[]=[
  {
    ticker:'POLYMED',basis:'standalone',period:'Q2 FY27',end:'2026-09-30',filed:'2026-11-05',
    // Poly Medicure, PDF p.2, standalone quarter columns 1 and 3. Exclude
    // other income and the adjacent half-year and consolidated columns.
    source:archive+'POLYMED_05112026140848_FINAL_OUTCOME_SIGNED.pdf#page=2',
    salesLakh:[48827.62,41654.17],patLakh:[9202.50,8905.05],basicEps:[9.08,8.79],
    previous:{
      source:archive+'POLYMED_07082026145559_OUTCOME.pdf#page=3',
      salesLakh:[43109.95,38404.67],
    },
    // PDF p.26 (slide 25). Use the stated movement, not the difference
    // between rounded margins. Published on the same day as the statement.
    operating:{
      source:archive+'POLYMED_05112026145136_INVESTOR_PRESENTATION_SIGNED.pdf#page=26',
      ebitdaCr:133.9,growth:20.3,margin:27.4,deltaBps:69,
    },
  },
];

const num=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
function growth([current,prior]:readonly [number|null,number|null]){
  if(!num(current)||!num(prior)||prior<=0)return null;
  const yoy=Math.round((current/prior-1)*1000)/10;
  return num(yoy)?yoy:null;
}
const crore=(lakh:number)=>Math.round(lakh*100)/10000;

export function reviewedStatement(ticker:string,basis:Basis,filed:string,period:string,end:string):IndiaResult|undefined {
  const x=reviewed.find(r=>r.ticker===ticker&&r.basis===basis&&r.filed===filed&&r.period===period&&r.end===end);
  if(!x)return;
  const op=x.operating;
  return {
    period,end,filed,basis,source:x.source,sourceKind:'Filing',financial:false,
    salesCr:crore(x.salesLakh[0]),patCr:crore(x.patLakh[0]),priorPatCr:crore(x.patLakh[1]),
    sales:growth(x.salesLakh),pat:growth(x.patLakh),eps:growth(x.basicEps),epsRs:x.basicEps[0],
    previousSalesYoy:x.previous?growth(x.previous.salesLakh):null,previousSource:x.previous?.source,
    margin:op?.margin??null,marginPp:op?op.deltaBps/100:null,marginSource:op?.source,
    note:(op?'Operating EBITDA ₹'+op.ebitdaCr+' Cr ('+op.growth+'% YoY), margin change '+(op.deltaBps>0?'+':'')+op.deltaBps+' bps. ':'')+
      'Basic EPS ₹'+x.basicEps[0]+' vs ₹'+x.basicEps[1]+' a year earlier.',
  };
}

const scales:Record<string,number>={crore:1,lakh:0.01,million:0.1,thousand:1e-4,rupees:1e-7};

// The PDF checker stores amounts rounded to 2 decimals of a crore. Verify
// the conversion and the printed rows before using the unrounded numbers.
export function cachedStatement(ticker:string,basis:Basis,base:IndiaResult,pdf:RpRecord):IndiaResult|undefined {
  const {period,end,filed,financial}=base;
  if(base.sourceKind!=='Filing'||!period.startsWith('Q')||base.basis===basis||
    !pdf||pdf.v!==RESULTS_PDF_VERSION||!Number.isInteger(pdf.ck)||(pdf.ck??0)<RP_MIN_RECORD_CK||
    pdf.ticker!==ticker||pdf.basis!==basis||pdf.filed!==filed||pdf.latest_quarter_end_iso!==end||
    typeof pdf.source_url!=='string'||pdf.source_url.split('#')[0]!==base.source.split('#')[0])return;
  const source=base.source.split('#')[0]; // never point to a different table's page
  const path=source.match(/\/corporate\/([^/]+?)_(\d{2})(\d{2})(\d{4})\d{6}_/i);
  if(path&&(path[1].toUpperCase()!==ticker||[path[4],path[3],path[2]].join('-')!==filed))return;
  const k=scales[pdf.unit],p=pdf.quotes?.printed;
  if(!num(k)||!p||!num(p.revenue_current)||p.revenue_current<=0||!num(p.revenue_year_ago))return;
  const supported=quoteSupport(pdf);
  const agrees=(v:number|null,amount:number|null)=>num(v)&&num(amount)&&Math.round(v*k*100)/100===amount;
  if(!supported.revenue||!agrees(p.revenue_current,pdf.sales_curr_cr)||!agrees(p.revenue_year_ago,pdf.sales_prev_cr))return;
  const pat=supported.pat&&agrees(p.net_profit_current,pdf.pat_curr_cr)&&agrees(p.net_profit_year_ago,pdf.pat_prev_cr);
  const eps=supported.eps&&num(p.eps_current)&&num(p.eps_year_ago)&&p.eps_current===pdf.eps_curr&&p.eps_year_ago===pdf.eps_prev;
  return {
    period,end,filed,financial,basis,source,sourceKind:'Filing',
    salesCr:pdf.sales_curr_cr,sales:growth([p.revenue_current,p.revenue_year_ago]),
    patCr:pat?pdf.pat_curr_cr:null,priorPatCr:pat?pdf.pat_prev_cr:null,pat:pat?growth([p.net_profit_current,p.net_profit_year_ago]):null,
    epsRs:eps?pdf.eps_curr:null,eps:eps?growth([p.eps_current,p.eps_year_ago]):null,
    margin:null,marginPp:null,previousSalesYoy:null,
    note:'Figures extracted from the '+basis+' table in the results filing. Verify the source before comparing.',
  };
}
