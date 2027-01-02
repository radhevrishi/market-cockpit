import type {GbRecord,GbChange} from './types';
import checks from './filing-checks.json';

const td=checks.find(x=>x.t==='TDPOWERSYS');
const tdFiling=/^https:\/\/(?:www\.bseindia\.com\/xml-data\/corpfiling\/Attach(?:Live|His)\/dab07915-b382-4b02-bbe8-f8b5724cb3c4|nsearchives\.nseindia\.(?:in|com)\/corporate\/TDPOWERSYS_19112026173453_CL_-_Transcript_-_sg)\.pdf(?:#page=\d+)?$/i;
const tdReason='Management raised FY27 sales guidance. Neither call confirms whether the target is standalone or consolidated. The ₹2,800 Cr order inflow discussion is a separate measure.';

// A PBT target is neither PAT growth nor a reported PAT margin. Do not
// guess whether management intended a level or growth from "4% PBT".
function checkProfit(c:GbChange):GbChange{
  if(c.m!=='NET_PROFIT'||!c.pct||!c.quote||!/(?:\bPBT\b|\bprofit before tax\b)/i.test(c.quote)||
    /\b(?:PAT|net profit|net income|profit after tax)\b/i.test(c.quote))return c;
  const name=/\b(?:PBT|profit before tax) margins?\b/i.test(c.quote)?'PBT margin':'Profit before tax';
  return {...c,m:'OTHER',name,yoy:false,e:null,d:null,bps:null,absolute:null,streak:undefined,
    review:'The statement concerns pre-tax profit. Confirm the basis before comparing targets.'};
}
export function indiaScope(r:GbRecord):GbRecord{
  if(r.m!=='IN'||r.k==='CONTEXT')return r;
  const changes=r.ch.map(checkProfit);
  const repaired=changes.filter((c,i)=>c!==r.ch[i]);
  if(repaired.length)return {...r,ch:changes,...(repaired.some(c=>c.b)?{k:'UNSURE' as const,review:[...r.review??[],repaired[0].review!]}:{})};
  // This is a reviewable prior, never input to a score, study or screen.
  if(r.k!=='INITIATE'||!td?.priorUrl||!td.priorQuote||r.t!==td.t||r.d!==td.filed||!tdFiling.test(r.src.u??''))return r;
  const target=r.ch.find(c=>c.m==='REVENUE'&&c.per==='FY27'&&!c.b&&c.cur==='₹'&&c.u==='Cr'&&
    c.a[0]===2900&&c.a[1]===3000&&c.quote?.includes('revised our final guidance for FY27'));
  if(!target)return r;
  return {...r,k:'UNSURE',review:[tdReason],src:{...r.src,u:td.url},why:tdReason,
    ch:r.ch.map(c=>c===target?{...c,b:[2600,2600],priorSource:{d:'2026-08-12',u:td.priorUrl!},
      priorQuote:td.priorQuote,review:tdReason,d:null,e:null,bps:null,absolute:null}:c)};
}
