// The exchange publication day remains the public availability date, even
// when the issuer actually held its earnings call a few days earlier.
export type CallTiming={held:string;period:string};

function dayNumber(s:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;
 const ms=Date.parse(s);
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===s?ms/86400000:NaN;
}
function fiscalPeriod(s:string|null|undefined){
 if(typeof s!=='string')return;
 const q=s.trim().replace(/^FY\s*(\d{2,4})[ -]*Q([1-4])$/i,'Q$2 FY$1');
 const m=/^F?Q([1-4])\s*FY\s*(?:20)?(\d{2})$/i.exec(q);
 return m?'Q'+m[1]+' FY'+m[2]:undefined;
}
export function inCallWindow(day:string,fd:string,q:string|null|undefined,timing?:CallTiming){
 const filed=dayNumber(day),result=dayNumber(fd);
 if(!(filed>=result))return false;
 if(!timing)return filed-result<=30;
 // A late filing requires an unambiguous fiscal quarter and an on-time
 // event. Never use a later investor meeting, a prior call or the invitation.
 const held=dayNumber(timing.held),period=fiscalPeriod(timing.period);
 return !!period&&period===fiscalPeriod(q)&&held>=result&&held-result<=30&&filed>=held&&filed-held<=7;
}
