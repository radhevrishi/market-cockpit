import { orderEligible, orderValue, type TgItem } from './core';
import type { TgVerify } from './verify';
import { eventHistory } from '../change-investigation';

type Report = TgItem & {verify?: TgVerify|null};
export const verifiedReport = (x:Report) => x.verify?.verdict === 'ACCEPTED' && !!x.verify.quote?.trim() &&
  !!x.sourceUrl && /^https?:\/\//i.test(x.sourceUrl);
export function businessSupport(items:readonly Report[], market:string, symbols:readonly string[]) {
  const members = new Set(symbols);
  const seen = new Set<string>(), checked = new Set<string>(), flags = new Set<string>();
  for (const x of items) {
    if (x.market !== market || !members.has(x.ticker)) continue;
    seen.add(x.ticker);
    if (verifiedReport(x)) checked.add(x.ticker);
    if (challenge(x)) flags.add(x.ticker);
  }
  return {seen:seen.size, checked:symbols.filter(t=>checked.has(t)), flagged:symbols.filter(t=>flags.has(t))};
}

/** These are review prompts. A headline cannot establish a cancelled amount or a revised completion date. */
export function challengeText(text:string) {
  const s=text.replace(/\b(?:no|without|not|never) (?:(?:any|been|material|further|significant) )*(?:delay\w*|cancel\w*|terminat\w*|defer\w*|withdraw\w*)\b/gi,'');
  if (/\b(?:cancel\w*|withdrawn|terminated|revoked|rescinded)\b/i.test(s))
    return /\b(?:partly|partial\w*|in part|portion)\b/i.test(s) ? 'Partial cancellation' : 'Cancellation or withdrawal';
  if (/\b(?:delay\w*|defer\w*|postpon\w*|on hold|suspended|rescheduled)\b/i.test(s)) return 'Delay';
  if (/\b(?:amended|revised|reduced|renegotiated)\b/i.test(s)) return 'Revision';
  return null;
}
const challenge = (x:Report) => challengeText([x.quote,x.headline,x.whatChanged].join(' '));

// Only explicit, unambiguous numbered references in the issuer's quoted words can connect two filings.
function reference(x:TgItem) {
  if (x.evidence!=='official' || !x.quote || !x.eventDate || !/^https?:\/\//i.test(x.sourceUrl ?? '')) return null;
  const ids = [...x.quote.matchAll(/\b(order|contract|project|purchase order|work order|po|loa)\s*(?:no\.?|number|id|#|ref\.?)\s*[:#-]?\s*([a-z0-9][a-z0-9/-]{2,})\b/gi)];
  if (ids.length!==1 || !/\d/.test(ids[0][2])) return null;
  return [x.market,x.ticker,x.kind,ids[0][1].toUpperCase(),ids[0][2].toUpperCase()].join(':');
}

export function developments(rows:readonly TgItem[]) {
  const groups=eventHistory(rows);
  const prior=new Map<string,number>();
  const entries=groups.map(({items,key})=>{
    const report=items.find(verifiedReport) ?? items.find(r=>r.evidence==='official') ?? items[0];
    const issue=challenge(report);
    return {report,items,key,issue,previous:null as string|null,review:null as string|null};
  });
  entries.forEach((entry,i)=>{
    const x=entry.report, id=reference(x);
    if (!id) return;
    const last=prior.get(id);
    if (last!==undefined) {
      const earlier=entries[last];
      if (earlier.report.eventDate! < x.eventDate!) {
        entry.previous=earlier.report.eventDate;
        if (entry.issue && challengeText(x.quote!)) {
          earlier.review=entry.issue+' mentioned '+x.eventDate+' · verify the remaining scope before using this figure';
        }
      }
    }
    prior.set(id,i);
  });
  return entries;
}

export function orderRead(x:TgItem) {
  const text=x.quote ?? '';
  const value=orderValue(text,x.market);
  const count=(text.match(/(?:₹|\brs\.?|\binr|\$|\busd)\s*\d/gi) || []).length;
  const units=x.market==='IN' ? /(?:₹|\brs\.?|\binr)\s*[\d,.]+\s*(?:crores?|cr|lakhs?|lacs?|million|mn|billion|bn)\b/i :
    /\$\s*[\d,.]+\s*(?:million|mn|m|billion|bn)\b/i;
  const usable=value!=null && units.test(text) && count===1 && orderEligible(text) &&
    !challenge(x) && !/\b(?:order book|backlog|up to|aggregate|approximately|proposed|pilot|bid|tender)\b/i.test(text);
  const duration=text.match(/\b(?:within|over|in|for) (?:the next )?(?:\d+(?:\.\d+)?|one|two|three|four|five)[ -](?:months?|years?|days?)\b/i)?.[0];
  return {amount:usable ? (x.market==='IN'?'₹'+value+' Cr':'$'+value+'M') : null,
    ratio:usable && Number.isFinite(x.orderToRevenuePct) && x.orderToRevenuePct!>0 ? x.orderToRevenuePct : null,
    duration:duration ?? (x.durationYears ? 'multi-year indication, timetable unknown':'not stated in excerpt')};
}

export function facilityRead(text:string) {
  const lines=text.split(/[;\n]|\.\s+/).map(s=>s.trim());
  const plan=/\b(?:proposal|propose\w*|plan(?:s|ned|ning)?|expect\w*|being commissioned|to commission|under commissioning|commissioning in progress|will|intend\w*|target\w*|by FY\d+|to be|would|aim\w*|scheduled)\b/i;
  const numeric=/\d[\d,.]*\s*(?:MW|GW|KW|TPA|MTPA|tonnes|tons|units|litres|kilolitres|KLPD|GWh|MWh)\b/i;
  const observed=lines.filter(s=>!plan.test(s) && !challengeText(s) && !/\b(?:no|not|yet|if|may|pilot|prototype)\b/i.test(s));
  return {
    proposed:lines.find(s=>plan.test(s) && numeric.test(s)),
    commissioned:observed.find(s=>/\bcommissioned\b/i.test(s) && numeric.test(s)),
    utilisation:observed.find(s=>/\butili[sz]ation\b/i.test(s) && /\d\s*%/.test(s)),
  };
}
