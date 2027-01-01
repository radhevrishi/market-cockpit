// Shared period handling for quoted text, dated records and saved labels.
// The fiscal end year is explicit in the issuer's wording. Do not infer it
// from today's date, or collapse an actual multi-year plan into one year.
import { indianFiscalYear, istDateIso, parseIsoDay } from './calendar-dates';

export function indianGuidanceYear(date:Date):number {
  const local=istDateIso(date);
  return indianFiscalYear(Number(local.slice(0,4)),Number(local.slice(5,7)));
}

/** FY 2046-47, FY46/47 and fiscal year 2046–2047 name FY47. Keep the
 * indices used to associate figures with periods in the original quote. */
export function compactFiscalYears(text:string):string {
  return text.replace(/(?:\b|(?<=[QH][1-4]))(?:FY|fiscal year|financial year)\s*['’]?((?:20)?\d{2})\s*[-–—/]\s*((?:20)?\d{2})\b(?!\s*(?:%|percent|bps|crores?|cr\b|million|billion|[.,]\d|[-–—/]\s*\d))/gi,
    (raw:string,a:string,b:string)=>Number(a.slice(-2))+1===Number(b.slice(-2))?('FY'+b.slice(-2)).padEnd(raw.length):raw);
}

/** Relative targets need an actual issue date. Calendar anniversaries
 * preserve the month through leap years and clamp 29 February to the 28th. */
export function rollingEnd(issued:string|Date,years:number):Date|null {
  if(typeof issued==='string'&&!parseIsoDay(issued.slice(0,10)))return null;
  const start=new Date(issued);
  if(!Number.isFinite(start.getTime())||!Number.isInteger(years)||years<1||years>100)return null;
  const month=start.getUTCMonth();
  start.setUTCFullYear(start.getUTCFullYear()+years);
  if(start.getUTCMonth()!==month)start.setUTCDate(0);
  return start;
}
