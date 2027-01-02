import {matchReportedCash,type IndiaChartInputs} from './chart-india';

// Screener has used both absolute and site-relative canonical URLs. A
// consolidated URL can also resolve to the standalone page for this issuer.
export function sameCashPage(html:string,url:string) {
  const links=(html.match(/<link\b[^>]*>/gi)??[]).filter(s=>/\srel\s*=\s*["']canonical["']/i.test(s));
  if(links.length!==1)return false;
  const href=/\shref\s*=\s*["']([^"']+)["']/i.exec(links[0])?.[1].replace(/&amp;/gi,'&');
  return href===url||href===new URL(url).pathname;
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
