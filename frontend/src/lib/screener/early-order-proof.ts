import {coNorm} from '../filing-leak';
import {pdfTextKey} from '../pdf-text-key';
import type {EarlyCompany,EarlyEvent} from './early-change';

type Doc={url:string;text:string;source?:string};
export type DocumentReader=(keys:string[])=>Promise<(Doc|null)[]>;

// A generic order header can describe anything from a tax notice to a
// multi-year contract. Reuse an unambiguous original passage at the same
// URL. Never take the largest currency amount in a document.
function passage(c:EarlyCompany,doc:Doc|null,url:string) {
  if(!doc||doc.url!==url||doc.source==='FAILED'||typeof doc.text!=='string')return null;
  const s=doc.text.slice(0,80000).replace(/\s+/g,' ').trim();
  const issuer=coNorm(c.n);
  if(issuer.length<5||!coNorm(s.slice(0,3000)).includes(issuer))return null;
  if(/\b(?:cancel\w*|subsidiar\w*|joint[- ]venture|J\.?\s?V|jointly|consortium|tax demand|propos\w*|lowest bidder|withdraw\w*|amendment|LOI|intent|conditional|subject to|order book|backlog|penalty|tribunal|denied|not received|partial|corrigendum|USD)\b/i.test(s))return null;
  const amounts=s.match(/(?:₹|\bINR|\bRs\.?)\s*[\d,.]+\s*(?:crores?|crs?|lakhs?|lacs?|million|billion)\b/gi);
  if(amounts?.length!==1)return null;
  const match=s.match(/\b(?:we|the company|our company)\s+(?:(?:has|have) )?(?:received|secured|won|been awarded) (?:a |an |the )?(?:work |purchase |supply )?(?:order|contract) (?:worth|amounting to|valued at|of|for a value of|for) (?:₹|INR|Rs\.?)\s*[\d,.]+\s*(?:crores?|crs?|lakhs?|lacs?|million|billion)\b/i);
  if(!match||match.index==null)return null;
  // Include conditions that follow the value in the same sentence.
  const tail=s.slice(match.index+match[0].length).split(/\.(?:\s|$)/,1)[0];
  return tail.length<=300?match[0]+tail:null;
}

export async function recoverOrderProof(companies:EarlyCompany[],read:DocumentReader){
  const pool:{company:EarlyCompany;event:EarlyEvent;url:string}[]=[];
  for(const company of companies)for(const event of company.events){
    if(!event.primary||!event.url||!event.text||!/\bbagging\s*\/\s*receiving of orders?\s*\/\s*contracts?\s*\.?$/i.test(event.text))continue;
    pool.push({company,event,url:event.url});
  }
  const recent=pool.sort((a,b)=>b.event.date.localeCompare(a.event.date)||a.url.localeCompare(b.url)).slice(0,24);
  if(!recent.length)return 0;
  const docs=await read(recent.map(r=>pdfTextKey(r.url)));
  let count=0;
  for(const [i,{company,event,url}] of recent.entries()){
    const quote=passage(company,docs[i],url);
    if(quote){
      event.text=quote;
      event.source+=' · PDF excerpt';
      count++;
    }
  }
  return count;
}
