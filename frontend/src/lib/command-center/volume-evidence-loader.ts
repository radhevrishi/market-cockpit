import {archiveTicker,archiveDate} from '../research-archive';
import {archivedEarnings} from './volume-quality';
export type VolumeSymbol={t:string;m:'IN'|'US';x?:'NSE'|'BSE'};
export type VolumeEvidence={raw:any;cut:string;dates:string[];archiveStatus:string};
export async function readVolumeEvidence(symbol:VolumeSymbol,cut:string,get:(url:string)=>Promise<any>,publish:(e:VolumeEvidence)=>void,active:()=>boolean=()=>true){
 const key=archiveTicker(symbol.t);
 if(!key)throw Error('Invalid stock symbol.');
 const t=encodeURIComponent(symbol.t),exchange=symbol.m==='IN'?symbol.x:undefined;
 const chart='/api/v1/chart/'+t+'?market='+symbol.m+'&interval=1d&range=2y&basis=price'+(exchange?'&exchange='+exchange:'');
 const archive='/api/v1/command-center/events?market='+symbol.m+'&ticker='+t;
 const archiveRead=Promise.resolve().then(()=>get(archive)).catch(()=>null);
 const price=await get(chart);
 if(!active())return;
 if(!price?.ok||price.market!==symbol.m||archiveTicker(price.ticker)!==key||price.interval!=='1d'||price.basis!=='price'||(price.requestedExchange??null)!==(exchange??null))throw Error('Daily history unavailable or listing mismatch.');
 const base={raw:price,cut,dates:[] as string[],archiveStatus:'Reading results archive…'};
 publish(base);
 const e=await archiveRead;
 if(!active())return;
 const valid=e?.ok&&e.market===symbol.m&&Array.isArray(e.tickers)&&e.tickers.includes(key);
 const dates:string[]=valid?(Array.isArray(e.earningsDates)?e.earningsDates.filter((z:any)=>z.ticker===key&&typeof z.date==='string'&&archiveDate(z.date)===z.date&&z.date<=cut).map((z:any)=>z.date):archivedEarnings(Array.isArray(e.events)?e.events.filter((z:any)=>archiveTicker(z.ticker)===key):[]).filter(d=>d<=cut)):[];
 publish({...base,dates:[...new Set(dates)].sort(),archiveStatus:!valid?'Results archive unavailable':e.unavailable?.length?'Selective results archive · partial sources':'Selective archived filing / results dates'});
}
