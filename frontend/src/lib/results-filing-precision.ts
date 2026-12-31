import {reviewedGuidance} from './reviewed-guidance';
import type {BookAnswer,BookMarket,BookRow} from './results-book';

export function quarterGrowth(current:number,prior:number){
 if(!Number.isFinite(current)||!Number.isFinite(prior)||prior<=0)return null;
 const yoy=Math.round((current/prior-1)*1000)/10;
 return Number.isFinite(yoy)?{current,prior,yoy}:null;
}

// Manual source record. Page 7, consolidated unaudited statement, three
// months ended September 30, columns 1 and 3. Amounts in INR lakh.
// Do not use the six-month columns or infer adjusted EBITDA from this table.
export const previousQuarter={
 source:'https://nsearchives.nseindia.in/corporate/MENONBE_16072026124946_Filing_Outcome.pdf#page=5',
 sales:quarterGrowth(9178.88,6721.11)!,
};
export const presentation='https://nsearchives.nseindia.in/corporate/MENONBE_30102026103318_FILINGINVESTORPRESENTATION_SIGNED.pdf';
const quarter={
 market:'IN',ticker:'MENONBE',filed:'2026-10-29',page:7,
 source:'https://nsearchives.nseindia.in/corporate/MENONBE_29102026124653_Filing_outcome_signed.pdf',
 periodEnd:'2026-09-30',priorEnd:'2025-09-30',
 sales:quarterGrowth(9833.06,6251.36)!,
 totalIncome:quarterGrowth(10202.87,6489.58)!,
 pbt:quarterGrowth(1925.27,864.43)!,
 pat:quarterGrowth(1474.12,678.94)!,
} as const;

export type FilingPrecision=typeof quarter&{graded:Pick<BookRow,'sg'|'pg'>};

// MACPOWER, NSE statements, all amounts in ₹ lakh. Revenue from operations
// excludes other income. Cash is H1 against H1 PAT, never an annual input.
// The PDF page numbers include the cover letters.
const macpower = {
 source:'https://nsearchives.nseindia.in/corporate/MACPOWER_26102026134717_Outcome_of_BM_26102026_Results_Q2FY27.pdf',
 page:2,
 sales:quarterGrowth(12032.58,8571.37)!,
 pat:quarterGrowth(1347.40,937.61)!,
 previous:{
  source:'https://nsearchives.nseindia.in/corporate/MACPOWER_29072026131321_Outcome.pdf',
  page:3,
  sales:quarterGrowth(9523.71,6102.65)!,
 },
 cash:{page:5,ocf:2997.19,pat:2305.61},
 annual:{
  source:'https://archives.nseindia.com/annual_reports/AR_30460_MACPOWER_2025_2026_A_24085207_20082026174346.pdf',
  page:132,patPage:130,ocf:1402.90,pat:3387.08,
 },
 margin:{
  source:'https://nsearchives.nseindia.in/corporate/MACPOWER_27102026111147_Investor_Presentation_Q2FY27.pdf',
  page:8,change:0.05,
 },
 guidance:{
  source:'https://nsearchives.nseindia.in/corporate/MACPOWER_30102026150000_Q2H1FY27_Conference_Call_dated_27102026_Transcript.pdf',
  day:'2026-10-30',page:5,secondPage:6,deckPage:10,
  text:'Guidance conflicting · The presentation targets 35% FY27 revenue growth. Management also said nearly 35% in prepared remarks but nearly 30% in Q&A. Confirm the full-year target.',
 },
} as const;
export type SalesEvidence=typeof macpower&{graded:Pick<BookRow,'sg'|'pg'>};

export function withFilingPrecision<T extends BookRow>(row:T,market:BookMarket):T{
 if(row.precisionExcluded||market!=='IN'||!/^Q2\s+FY(?:20)?27$/i.test(row.q?.trim()??''))return row;
 // The NSE result is explicitly for six months. The original feed
 // labeled it Q2 and calculated PAT growth from whole crores.
 if(row.t==='BAHETI'&&row.fd==='2026-11-02'&&row.salesBasis!=='consolidated'&&
    (row.sg===67.6&&row.pg===111.1||row.sg===67.7&&row.pg===105.8)){
  return {...row,q:'H1 FY27',sg:67.7,pg:105.8,gd:'raised',
   gl:'Guidance raised — FY28 revenue above ₹1,300 crore. The result covers H1 FY27.',
   guidanceSource:'https://nsearchives.nseindia.in/corporate/BAHETI_07112026171854_Intimation_of_Transcript_07-11-2026__1_.pdf#page=3',
   url:'https://nsearchives.nseindia.in/corporate/BAHETI_02112026123905_Outcome_of_BM_02-11-2026.pdf'};
 }
 if(row.t==='MACPOWER'&&row.fd==='2026-10-26'&&!row.salesEvidence&&row.salesBasis!=='consolidated'&&
    (row.reportedSales==null||Math.abs(row.reportedSales-120.3258)<.5)&&
    (row.sg===39.5&&row.pg===44.4||row.sg===macpower.sales.yoy&&row.pg===macpower.pat.yoy)){
  // Keep the historical grade and follow-through inputs (including the
  // grade's rounded net margin) fixed for cached and freshly composed books.
  return {...row,sg:macpower.sales.yoy,pg:macpower.pat.yoy,
   prevSalesYoy:macpower.previous.sales.yoy,prevSalesSource:macpower.previous.source+'#page=3',
   salesEvidence:{...macpower,graded:{sg:row.sg,pg:row.pg}},
   gd:null,gl:macpower.guidance.text,guidanceSource:macpower.guidance.source+'#page=5'};
 }
 const review=reviewedGuidance({t:row.t,date:row.fd,market});
 // A conflicting cut or withdrawal needs manual reconciliation before
 // replacing it with positive guidance from a different metric.
 if(review&&row.gd!=='lowered'&&!/^Guidance (lowered|mixed|withdrawn)/i.test(row.gl??'')){
  const gd=review.direction==='raised'?'raised':null;
  if(row.gl!==review.line||row.gd!==gd||row.guidanceSource!==review.source)
   row={...row,gd,gl:review.line,guidanceSource:review.source};
 }
 if(row.t!==quarter.ticker||row.fd!==quarter.filed||row.filingPrecision)return row;
 return {...row,sg:quarter.sales.yoy,pg:quarter.pat.yoy,
  filingPrecision:{...quarter,graded:{sg:row.sg,pg:row.pg}}};
}

// Hydrate pre-correction cached answers on read. Give every consumer the
// same version, including calls and transformation analytics. No KV rewrite.
export function withBookPrecision(book:BookAnswer):BookAnswer{
 if(book.market!==quarter.market)return book;
 let changed=false;
 const rows=book.rows.map(row=>{
  // Old records lack the basis field. Only migrate the known rounded grade.
  if(row.t===quarter.ticker&&(row.sg!==55.6||row.pg!==114.3))return row;
  const corrected=withFilingPrecision(row,book.market);
  if(corrected!==row)changed=true;
  return corrected;
 });
 return changed?{...book,rows,v:book.v+'|quarter-precision=2'}:book;
}
