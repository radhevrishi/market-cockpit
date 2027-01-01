import {parseSection} from '../thesis/screener-financials';
import {pickScreenerByName} from '../screener-slug-pick';
import {INDIA_BSE_CODES} from '../../data/india-bse-codes';
import type {StoredSales} from '../results-book-history';

type Source = Omit<StoredSales,'ticker'> & {slug:string; name:string; bseTicker?:string; cadence:'quarterly'|'half-yearly'};

// Read only the already downloaded company page. Retain dates with their
// cells, never the HTML, and never an arbitrary source URL from the Worker.
export function readIndiaTable(html:string,url:string):Source|undefined{
  const path=/^https:\/\/www\.screener\.in\/company\/([^/]+)\/(consolidated\/)?$/.exec(url);
  if(!path)return;
  let slug:string;
  try{slug=decodeURIComponent(path[1]).toUpperCase()}catch{return}
  if(!/^[A-Z0-9&._-]{1,32}$/.test(slug))return;
  const name=/<h1[^>]*>([\s\S]{1,4096}?)<\/h1>/i.exec(html)?.[1]?.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
  const canonical=/<link\s+rel="canonical"\s+href="https:\/\/www\.screener\.in\/company\/([^/]+)\//i.exec(html)?.[1];
  if(canonical&&canonical.toUpperCase()!==path[1].toUpperCase())return;
  let bseTicker:string|undefined;
  if(!name)return;
  if(/^\d+$/.test(slug)){
    // Reject redirects and pages whose own exchange code differs.
    const bse=/href="https:\/\/www\.bseindia\.com\/stock-share-price\/[^/"]+\/([^/"]+)\/(\d{6})\//i.exec(html);
    if(!bse||bse[2]!==slug)return;
    bseTicker=bse[1].toUpperCase();
  }
  const i=html.indexOf('id="quarters"');
  if(i<0)return;
  const tableStart=html.indexOf('<table',i);
  if(tableStart<i||tableStart-i>12000)return;
  const title=html.slice(i,tableStart).replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ');
  const cadence=/\bHalf[- ]Yearly Results\b/i.test(title)?'half-yearly':/\bQuarterly Results\b/i.test(title)?'quarterly':null;
  if(!cadence)return;
  const q=parseSection(html,'quarters');
  if(!q||q.headers.length<2||q.headers.some(h=>h.length>30))return;
  const read=(re:RegExp)=>{
    const keys=Object.keys(q.rows).filter(k=>re.test(k));
    return keys.length===1?q.rows[keys[0]]:undefined;
  };
  const sales=read(/^(sales|revenue)$/i),pat=read(/^net profit$/i);
  if(sales?.length!==q.headers.length||pat?.length!==q.headers.length)return;
  const annual=parseSection(html,'profit-loss')?.headers.slice(-4);
  return {slug,name,bseTicker,cadence,basis:path[2]?'consolidated':'standalone',headers:q.headers.slice(-9),
    sales:sales.slice(-9),pat:pat.slice(-9),annualHeaders:annual?.every(h=>h.length<=30)?annual:undefined};
}

// The original calendar company, before the enrichment merge, is the check
// for BSE-only pages. Fuzzy symbol search alone is never confirmation.
export function forIndiaFiling(source:Source|undefined,ticker:string,name:string|undefined):StoredSales|undefined{
  if(!source||typeof source.slug!=='string'||typeof source.name!=='string')return;
  const symbol=String(ticker||'').trim().toUpperCase(),{slug}=source;
  if(!symbol||!/^[A-Z0-9&._-]{1,32}$/.test(slug))return;
  if(/^\d+$/.test(slug)){
    const known=INDIA_BSE_CODES.get(symbol);
    if(!/^\d{6}$/.test(slug)||(known&&known!==slug))return;
    if(symbol!==slug){
      if(source.bseTicker!==symbol||!name||String(name).toUpperCase()===symbol||
        !pickScreenerByName(name,[{name:source.name,url:'/company/'+slug+'/'}]))return;
    }
  }else if(slug!==symbol)return;
  if(!Array.isArray(source.headers)||source.headers.length>9||!Array.isArray(source.sales)||
    !Array.isArray(source.pat)||source.sales.length!==source.headers.length||source.pat.length!==source.headers.length)return;
  const {basis,headers,sales,pat,annualHeaders,cadence}=source;
  if(cadence!=='quarterly'&&cadence!=='half-yearly')return;
  return {ticker:symbol,slug,basis,headers,sales,pat,annualHeaders,cadence};
}
