import type { SupportDigest, SupportMatch } from './support-digest';
import type { NotifyMessage } from '../owner-notify';

const SITE = 'https://market-cockpit-production.up.railway.app';
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const gap = (n: number) => (n > 0 ? '+' : '') + n.toFixed(2) + '%';
const money = (n: number) => n.toFixed(n < 1 ? 4 : 2);
const groups = (d: SupportDigest) => [['50DMA',d.fifty],['200DMA',d.twoHundred]] as const;

/** The text part always has every close and average. Keep HTML below common
 * inbox clipping thresholds even when hundreds of names test support at once. */
export function supportEmail(d: SupportDigest): Pick<NotifyMessage,'subject'|'text'|'html'> {
  const market = d.market === 'IN' ? 'India' : 'US';
  const unit = d.market === 'IN' ? '₹' : '$';
  const subject = market+' support · '+d.session+' · '+d.fifty.length+' at 50DMA · '+d.twoHundred.length+' at 200DMA';
  const note = d.fresh+' of '+d.total+' stocks had current closes. Full Command Center universe before personal filters. Each stock appears at its selected simple moving average. Negative gaps closed below support.';
  const prefs = SITE+'/alerts-center?view=auto';
  const url = (label: string) => SITE+'/command-center?market='+d.market+'&screen=support%3A'+(label==='50DMA'?'50':'200');
  const row = (x: SupportMatch) => x.ticker+'   '+unit+money(x.price)+'   '+unit+money(x.average)+'   '+gap(x.gapPct);
  const text = [subject,note,...groups(d).map(([label,list]) =>
    [label+' support ('+list.length+')', 'Ticker   Close   Average   Gap', ...list.map(row), url(label)].join('\n')),
    'Research only. Manage support emails at '+prefs].join('\n\n');
  const render = (compact: number) => '<div style="font:15px/1.55 Arial,sans-serif;color:#142d40;max-width:640px;margin:auto">'+
    '<div style="color:#126252;font-weight:bold">MARKET COCKPIT &nbsp; / &nbsp; '+d.session+'</div>'+
    '<h2 style="margin:5px 0">'+market+' · Support at the close</h2><p>'+note+'</p>'+
    groups(d).map(([label,list]) => {
      const header = '<h3><a style="color:#07599a" href="'+esc(url(label))+'">'+label+' support ↗</a> &nbsp; '+list.length+'</h3>';
      if (!list.length) return header+'<p>No matches</p>';
      if (compact===2) return header+'<p>'+list.map(x=>esc(x.ticker)).join(' · ')+'</p>';
      if (compact===1) return header+'<pre style="font-size:13px;white-space:pre-wrap">Ticker   Close   Average   Gap\n'+list.map(x=>esc(row(x))).join('\n')+'</pre>';
      return header+'<table style="width:100%;text-align:right;font-size:14px;line-height:1.9;border-collapse:collapse"><thead style="background:#edf4f6"><tr><th align="left">Stock</th><th>Close '+unit+'</th><th>'+label+'</th><th>Gap</th></tr></thead><tbody>'+
        list.map(x=>'<tr><td align="left"><a href="'+esc(SITE+'/command-center?market='+d.market+'&symbol='+encodeURIComponent(x.ticker))+'">'+esc(x.ticker)+'</a></td><td>'+money(x.price)+'</td><td>'+money(x.average)+'</td><td>'+gap(x.gapPct)+'</td></tr>').join('')+'</tbody></table>';
    }).join('')+'<p>Research only. Your live screens may have different filters or prices. <a href="'+prefs+'">Manage support emails</a></p></div>';
  let html = render(0);
  for (const mode of [1,2]) if (Buffer.byteLength(html)>92000) html=render(mode);
  return {subject,text,html};
}
