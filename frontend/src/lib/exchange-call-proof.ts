import type {CallTiming} from './call-window';

function cover(text:string){
 return text.slice(0,6500).replace(/\s+/g,' ');
}
// An exchange announcement can forward a different issuer's call. A match
// on the submitting company's ticker alone does not establish ownership.
export function forwardedTranscript(text:string){
 const header=cover(text);
 return /\b(?:information|intimation|communication|disclosure) received from [\w .&'-]{2,90}(?:ltd\.?|limited)\b/i.test(header)&&
   /\btranscript of (?:the )?[\w .&/-]{2,90}(?:ltd\.?|limited)\b/i.test(header);
}
const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function asDay(month:string,day:string,year:string){
 const n=months.indexOf(month.slice(0,3).toLowerCase())+1;
 const iso=year+'-'+String(n).padStart(2,'0')+'-'+day.padStart(2,'0');
 return n&&Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().slice(0,10)===iso?iso:undefined;
}

// Extract only from a named earnings call in a verifiable exchange PDF.
// Check the symbol on the cover as well as the NSE filename & filing date.
// Do not use ingestion time, dates inside Q&A, period hints or schedules.
export function exchangeCallTiming(ticker:string,day:string,url:string,text:string):CallTiming|undefined{
 const path=/^https:\/\/(?:nsearchives|archives)\.nseindia\.(?:in|com)\/corporate\/(.+?)_(\d{2})(\d{2})(20\d\d)\d{6}_.*\.pdf$/i.exec(url);
 if(!path||path[1].toUpperCase()!==ticker||day!==path[4]+'-'+path[3]+'-'+path[2])return;
 const header=cover(text);
 const symbol=/\b(?:NSE\s+)?(?:symbol|scrip code)\s*[:\-]\s*([A-Z][A-Z0-9&._-]*)/i.exec(header)?.[1];
 if(symbol?.toUpperCase()!==ticker||!(/\btranscript\b/i.test(header))||forwardedTranscript(header)||
    /\b(?:cancelled|postponed|will be held|scheduled to be held|annual general meeting)\b/i.test(header))return;
 const heldDays=new Set<string>();
 for(const hit of header.matchAll(/\bearnings? (?:conference )?call (?:was )?(?:held|conducted) on (?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,? )?(?:([a-z]+) (\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)),? (20\d\d)\b/gi)){
  const held=asDay(hit[1]||hit[4],hit[2]||hit[3],hit[5]);
  if(!held)return;
  heldDays.add(held);
 }
 if(heldDays.size!==1)return;
 const periods=new Set<string>();
 for(const hit of header.matchAll(/\bQ([1-4])\s*(?:(?:and|&|\/)\s*H[12]\s*)?FY\s*['’]?(?:20)?(\d\d)\b/gi)){
  periods.add('Q'+hit[1]+' FY'+hit[2]);
 }
 if(periods.size!==1)return;
 const held=[...heldDays][0],period=[...periods][0];
 const lag=(Date.parse(day)-Date.parse(held))/86400000;
 if(!(lag>=0&&lag<=7))return;
 return {held,period};
}

// The public manifest predates ingest-time extraction. Keep the two cover
// observations bound to their immutable source, never to the ticker alone.
const lateCover={
 pdfSha256:'7adfc8910f096c0be1832e2d8936427960d2b3ebe268aa91ad509305e765b8c8',
 url:'https://nsearchives.nseindia.in/corporate/INDOBORAX_08122026165707_BSE_Transcipt_Intimation_HOna.pdf',
 text:'Symbol: INDOBORAX Transcript of the Investor/Analyst Earnings Call held on Wednesday, December 02, 2026. Q2 and H1 FY27 Earnings Conference Call',
};
export function manifestTiming(row:{url:string;day:string;ticker:string;pdfSha256?:string}){
 if(row.pdfSha256===lateCover.pdfSha256&&row.url===lateCover.url)
  return exchangeCallTiming(row.ticker,row.day,row.url,lateCover.text);
 return undefined;
}
export const forwardedUrls=new Set([
 // Cover page explicitly forwards Tieramet Limited's call under another issuer.
 'https://nsearchives.nseindia.in/corporate/BHAGYANGR_25112026131852_BIL_SE_Tieramet_Transcript_Investors_Meeting_Q2FY27.pdf',
]);
