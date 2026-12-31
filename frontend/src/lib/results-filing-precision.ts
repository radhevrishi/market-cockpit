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

export function withFilingPrecision<T extends BookRow>(row:T,market:BookMarket):T{
 if(row.precisionExcluded||market!==quarter.market||row.t!==quarter.ticker||row.fd!==quarter.filed||
    !/^Q2\s+FY(?:20)?27$/i.test(row.q?.trim()??'')||row.filingPrecision)return row;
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
  if(row.sg!==55.6||row.pg!==114.3)return row;
  const corrected=withFilingPrecision(row,book.market);
  if(corrected!==row)changed=true;
  return corrected;
 });
 return changed?{...book,rows,v:book.v+'|quarter-precision=1'}:book;
}
