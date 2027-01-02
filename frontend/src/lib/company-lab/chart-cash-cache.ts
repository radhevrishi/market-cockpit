import {matchReportedCash,type IndiaChartInputs} from './chart-india';

// Screener has used both absolute and site-relative canonical URLs. A
// consolidated URL can also resolve to the standalone page for this issuer.
export function sameCashPage(html:string,url:string) {
  const links=(html.match(/<link\b[^>]*>/gi)??[]).filter(s=>/\srel\s*=\s*["']canonical["']/i.test(s));
  if(links.length!==1)return false;
  const href=/\shref\s*=\s*["']([^"']+)["']/i.exec(links[0])?.[1].replace(/&amp;/gi,'&');
  const path=new URL(url).pathname;
  if(href===url||href===path)return true;
  // Some company pages have a single canonical company URL for BOTH
  // statements. Require the exact issuer, an explicit consolidated flag and
  // agreement from all three statement headers and their standalone links.
  if(!path.endsWith('/consolidated/'))return false;
  const issuer=path.slice(0,-'consolidated/'.length);
  if(href!==issuer&&href!=='https://www.screener.in'+issuer)return false;
  const infos=(html.match(/<div\b[^>]*>/gi)??[]).filter(s=>/\sid=["']company-info["']/i.test(s));
  if(infos.length!==1||!/\sdata-consolidated=["']true["']/i.test(infos[0]))return false;
  return ['quarters','profit-loss','cash-flow'].every(id=>{
    const sections=html.split('id="'+id+'"');
    if(sections.length!==2)return false;
    const head=sections[1].slice(0,1200).split(/<table\b|<\/section>/i)[0].replace(/&amp;/gi,'&');
    return /\bConsolidated\s+Figures\b/i.test(head)&&head.includes('href="'+issuer+'#'+id+'"')&&
      />\s*View Standalone\s*<\/a>/i.test(head)&&!/>\s*View Consolidated/i.test(head);
  });
}

type Read=(ticker:string,basis:string)=>Promise<IndiaChartInputs|null>;
type Entry={until:number;read:Promise<void>;confirmed?:IndiaChartInputs};
function key(t:string,base:IndiaChartInputs) {
  const {basis,checkCash:year,growth:q}=base;
  if(!year||!q||!['standalone','consolidated'].includes(basis)||!/^[A-Z0-9][A-Z0-9&.-]*$/.test(t))return null;
  return [t,basis,year.end,year.sales,q.end,q.value,q.sales,q.priorSales].join(':');
}

// Ordinary chart and Lab reads only reuse settled, matched inputs. They
// never trigger or wait for a remote fetch. Only a selected cash check can.
export function createCashChecks(load:Read,ttl:number,now=Date.now) {
  const entries=new Map<string,Entry>();
  function peek(t:string,base:IndiaChartInputs) {
    const id=key(t,base);
    const hit=id?entries.get(id):undefined;
    return hit?.confirmed&&hit.until>now()?matchReportedCash(base,hit.confirmed):base;
  }
  async function check(t:string,base:IndiaChartInputs) {
    const id=key(t,base);
    if(!id)return base;
    let hit=entries.get(id);
    if(!hit||hit.until<=now()){
      if(entries.size>=100)entries.delete(entries.keys().next().value!);
      const entry:Entry={until:now()+ttl,read:Promise.resolve().then(()=>load(t,base.basis)).catch(()=>null).then(result=>{
        if(result&&matchReportedCash(base,result).fcf)entry.confirmed=result;
        else entry.until=now()+Math.min(ttl,60_000);
      })};
      entries.set(id,entry);
      hit=entry;
    }
    await hit.read;
    return hit.confirmed?matchReportedCash(base,hit.confirmed):base;
  }
  return {peek,check};
}
