import type { BookMarket, ListItem } from './results-book';

const zone = (market:BookMarket) => market==='IN'?'Asia/Kolkata':'America/New_York';
const suffix = (market:BookMarket) => market==='IN'?'IST':'ET';
const validDay=(day:string)=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
const dateFormat = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const shortFormat = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
export function resultDayText(day:string,full=false) {
  return validDay(day)?(full?dateFormat:shortFormat).format(new Date(day)):'Date unavailable';
}

function localClock(value:string,market:BookMarket) {
  if(!validDay(value.slice(0,10))||!/^\d{4}-\d{2}-\d{2}[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$/i.test(value))return;
  // A date on its own is never midnight. Unzoned exchange times are local to
  // the market. A supplied UTC offset takes precedence over the browser zone.
  if(!/(?:Z|[+-]\d\d:?\d\d)$/i.test(value)) return {day:value.slice(0,10),time:value.slice(11,16)};
  const dt=new Date(value);
  if(!Number.isFinite(dt.getTime()))return;
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone(market),year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(dt);
  const fields=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return {day:[fields.year,fields.month,fields.day].join('-'),time:fields.hour+':'+fields.minute};
}

export function resultTime(value:string|null|undefined,market:BookMarket) {
  if(!value)return 'unavailable';
  if(validDay(value))return resultDayText(value,true);
  const local=localClock(value,market);
  return local?resultDayText(local.day,true)+' · '+local.time+' '+suffix(market):'unavailable';
}

export function filingClock(r:Pick<ListItem,'fd'> & {tm?:string|null},market:BookMarket) {
  if(!r.tm)return '';
  const tick=localClock(r.tm,market);
  if(!tick)return '';
  if(tick.day!==r.fd)return 'Check filing date';
  return tick.time+' '+suffix(market);
}

export function resultLinks(value?:string|null){
  if(!value||!/^https:\/\//i.test(value))return;
  try {
    const url=new URL(value);
    return url.username||url.password?undefined:url.href;
  }catch{return;}
}
export function rowCaption(t:string,cap:string,day:string,q?:string,sector?:string){
  return [t,q,resultDayText(day),cap,sector].map(x=>x?.trim()).filter(Boolean).join(' · ');
}

export function signedResult(value:number){
  return (value>0?'+':value<0?'−':'')+Math.abs(value).toLocaleString('en-US',{maximumFractionDigits:2});
}

export function earningsGaps(r:Pick<ListItem,'sg'|'pg'|'turn'>) {
  const sales=r.sg==null, profit=r.pg==null&&!r.turn;
  return sales&&profit?'Sales and profit':sales?'Sales':profit?'Profit':'';
}

export function displayCoverage(rows:ListItem[]) {
  return {
    complete:rows.filter(r=>!earningsGaps(r)).length,
    profitSeries:rows.filter(r=>r.pq?.some(x=>x!=null&&Number.isFinite(x))).length,
    reaction: rows.filter(r=>r.x!=null).length,
    since: rows.filter(r=>r.sn!=null).length,
  };
}

export function isResultsSearch(value?:string|null){
  return !!value&&/^https:\/\/(?:www\.)?nseindia\.com\/companies-listing\/corporate-filings-financial-results(?:[/?#]|$)/i.test(value);
}
