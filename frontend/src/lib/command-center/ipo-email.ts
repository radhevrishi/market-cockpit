import { ipoCrossScan } from '../screener/ipo-cross';
import { ipoWinnerHref } from '../screener/ipo-winner-route';
import type { ScreenSnapshot } from '../screener/types';
import type { NotifyMessage } from '../owner-notify';

/** The fresh section of IPO VWAP Winners uses the exchange session, including
 * after midnight UTC. Never rank by daily price change or apply DMA filters. */
export function ipoDigest(snapshot:Pick<ScreenSnapshot,'market'|'rows'>,now:Date) {
  const {market,rows}=snapshot;
  const scan=ipoCrossScan(rows,market,now);
  const reclaims=scan.matched.filter(x=>x.day===scan.session)
    .map(x=>({ticker:x.t,pct:x.pct,close:x.lastClose,vwap:x.lastVwap}));
  return {market,session:scan.session,reclaims,unique:reclaims.length,checked:scan.checked,
    fresh:scan.total-scan.stale-scan.pending,total:scan.total};
}
export type IpoDigest=ReturnType<typeof ipoDigest>;
const site='https://market-cockpit-production.up.railway.app';
const esc=(x:string)=>x.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

export function ipoEmail(d:IpoDigest):Pick<NotifyMessage,'subject'|'text'|'html'> {
  const market=d.market==='IN'?'India':'US';
  const subject=market+' IPO VWAP · '+d.unique+' new reclaim'+(d.unique===1?'':'s')+' · '+d.session;
  const note='Close above IPO VWAP after a previous close at or below it. Percentages show distance above IPO VWAP.';
  const coverage=d.checked+' of '+d.total+' listing histories verified. No EMA filter.';
  const link=site+ipoWinnerHref(d.market);
  const prefs=site+'/alerts-center?view=auto';
  const lines=d.reclaims.map(x=>x.ticker+' +'+x.pct.toFixed(2)+'%');
  const text=[subject,'',...lines,'',note,coverage,'Full 30-day screen '+link,'Email settings '+prefs].join('\n');
  const compact='<pre style="white-space:pre-wrap">'+lines.map(esc).join('\n')+'</pre>';
  const list=d.reclaims.map((x,i)=>'<div style="padding:6px 10px;background:'+(i%2?'#f2f6f7':'#ffffff')+'">'+
    '<a style="color:#124f80;text-decoration:none" href="'+esc(site+ipoWinnerHref(d.market,x.ticker))+'">'+esc(x.ticker)+'</a> '+
    '<b style="color:#076550">+'+x.pct.toFixed(2)+'%</b></div>').join('');
  const html='<div style="max-width:520px;margin:auto;font:16px/1.5 Arial,sans-serif;color:#142d40">'+
    '<b style="font-size:13px;color:#126252">COMMAND CENTER · '+d.session+'</b>'+
    '<h2 style="margin:5px 0">'+market+' · IPO VWAP reclaims</h2>'+
    '<p>'+d.unique+' new · % above IPO VWAP at the close</p>'+
    (Buffer.byteLength(list)>89000?compact:list)+
    '<p><a href="'+esc(link)+'">All 30-day winners ↗</a></p><p style="font-size:13px">'+note+' '+coverage+
    ' <a href="'+prefs+'">Email settings</a></p></div>';
  return {subject,text,html};
}
