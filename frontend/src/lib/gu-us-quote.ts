import { emptyFacts, freshQuoteSnapshot, type SkyFacts } from './gu-skygold-facts';

type MarketQuote={cap:number|null;price:number|null;sector:string|null;industry:string|null;at:string};
type Row={
  t?:string;px?:number|null;mc?:number|null;pxAt?:string|null;pxConflict?:unknown;sec?:string|null;ind?:string|null;
  q?:string|null;revQYoY?:number|null;revAYoY?:number|null;pe?:number|null;roceTTM?:number|null;de?:number|null;
  fsc?:number|null;twSt?:number|null;perf3M?:number|null;
};
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const positive=(x:unknown):x is number=>finite(x)&&x>0;
const val=(x:unknown)=>finite(x)?x:null;
const symbol=(t:string)=>t.toUpperCase().replace(/^([A-Z]+)[.\-/]([A-Z])$/,'$1.$2');

/** Only the conventional class-share punctuation is interchangeable. */
export function usSnapshotRow<T>(t:string,get:(ticker:string)=>T|null):T|null{
  const exact=get(t);
  if(exact||!/^([A-Z]+)[.-]([A-Z])$/.test(t))return exact;
  return get(t.includes('-')?t.replace('-','.'):t.replace('.','-'));
}

function current(t:string,r:Row|null|undefined,builtAt:string|null,now:number) {
  if(!t||!r?.t||symbol(r.t)!==symbol(t)||!builtAt||!freshQuoteSnapshot(builtAt,now)||r.pxConflict)return null;
  const built=new Date(builtAt).toISOString().slice(0,10),at=r.pxAt??built;
  if(!/^20\d\d-\d\d-\d\d$/.test(at)||at>built||!freshQuoteSnapshot(at,now)||new Date(at).toISOString().slice(0,10)!==at)return null;
  return {r,at};
}

export function completeUsQuote(t:string,r:Row|null|undefined,builtAt:string|null,now=Date.now()){
  const x=current(t,r,builtAt,now);
  return !!x&&positive(x.r.px)&&positive(x.r.mc);
}

/** Price and company statements arrive independently. Keep an actual
 * price or market value through a failed SEC read, with a retry marker.
 * Do not invert a rounded P/S, annualise a partial quarter or guess EPS. */
export function usQuoteFacts(t:string,f:SkyFacts|null|undefined,r:Row|null|undefined,builtAt:string|null,
  nasdaq?:MarketQuote|null,now=Date.now()):SkyFacts|null {
  const valid=f?.market==='US'&&f.ticker.toUpperCase()===t.toUpperCase()?f:null;
  if(!t)return valid;
  const snap=current(t,r,builtAt,now);
  const q=nasdaq&&freshQuoteSnapshot(nasdaq.at,now)&&(positive(nasdaq.price)||positive(nasdaq.cap))?nasdaq:null;
  const complete=positive(snap?.r.mc)&&positive(snap?.r.px);
  const price=complete?snap.r.px:positive(q?.price)?q.price:positive(snap?.r.px)?snap.r.px:null;
  const cap=complete?snap.r.mc:positive(q?.cap)?q.cap:positive(snap?.r.mc)?snap.r.mc:null;
  if(!positive(price)&&!positive(cap))return valid;
  const fromSnapshot=complete||(!positive(q?.price)&&positive(snap?.r.px));
  const tag=fromSnapshot||!q?'Screener snapshot':'Nasdaq';
  const o:SkyFacts=valid?{...valid}:{...emptyFacts('US',t,tag+' · SEC quarterly statements unavailable'),quoteOnly:true};
  if(positive(price)){
    o.price=price;
    o.priceDate=fromSnapshot?snap!.at:q!.at;
    if(fromSnapshot)o.priceSource='screener snapshot';
  }
  if(positive(cap))o.mcap=cap;
  o.sector??=snap?.r.sec??q?.sector??null;
  o.industry??=snap?.r.ind??q?.industry??null;
  if(!valid&&snap){
    const row=snap.r;
    o.stage=val(row.twSt);o.perf3m=val(row.perf3M);
    const quarter=/^Q([1-4]) (20\d\d)$/.exec(row.q??'');
    const end=quarter?Date.UTC(+quarter[2],+quarter[1]*3,0):NaN;
    if(end<=Date.parse(builtAt!)&&now-end<=145*86400000){
      o.period=row.q!;
      o.salesYoyQ=val(row.revQYoY);
      o.salesGrowthFy=val(row.revAYoY);
      o.roce=val(row.roceTTM);
      o.debtToEquity=finite(row.de)&&row.de>=0?row.de:null;
      o.pe=complete&&positive(row.pe)?row.pe:null;
      o.accounts=val(row.fsc);
      o.source=tag+' · '+row.q+' snapshot figures · SEC quarterly statements incomplete';
    }
  }
  return o;
}
