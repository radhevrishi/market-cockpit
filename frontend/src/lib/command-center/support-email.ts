import type { SupportDigest, SupportMatch } from './support-digest';
import { filterText, supportRows } from './support-summary';
import type { NotifyMessage } from '../owner-notify';

const SITE = 'https://market-cockpit-production.up.railway.app';
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const gap = (n: number) => (n > 0 ? '+' : '') + n.toFixed(2) + '%';
const money = (n: number) => n.toFixed(n < 1 ? 4 : 2);

export function supportEmail(d: SupportDigest): Pick<NotifyMessage,'subject'|'text'|'html'> {
  const market = d.market === 'IN' ? 'India' : 'US';
  const unit = d.market === 'IN' ? '₹' : '$';
  const rows = supportRows(d);
  const title = market+' support · '+d.session+' · '+d.unique+(d.unique===1?' stock':' stocks');
  const counts = d.fifty.length+' at 50DMA · '+d.twoHundred.length+' at 200DMA · '+(d.fifty.length+d.twoHundred.length-d.unique)+' at both';
  const subject = (d.correction?'Correction · ':'')+title+' · '+counts;
  const note = d.correction ? 'This replaces the earlier unfiltered report. Use this list for the saved Command Center screens.' : '';
  const prefs = SITE+'/alerts-center?view=auto';
  const base = SITE+'/command-center?market='+d.market;
  const url = (n:number) => base+'&screen=support%3A'+n;
  const filters = filterText(d.scope);
  const evidence = (x?:SupportMatch) => x ? unit+money(x.average)+' ('+gap(x.gapPct)+')' : '—';
  const body = rows.map(({stock:x,fifty,twoHundred})=>
    [x.ticker,unit+money(x.price),fifty && '50DMA '+evidence(fifty),twoHundred && '200DMA '+evidence(twoHundred)].filter(Boolean).join('   '));
  const help = 'Gaps compare the close with each simple moving average. Negative gaps closed below the line. Support alone does not confirm a reclaim.';
  const footer = d.fresh+' of '+d.total+' stocks had current closes. Temporary searches and table filters are excluded.';
  const text = [subject,note,filters,help,...body,footer,'50DMA '+url(50),'200DMA '+url(200),'Manage emails '+prefs].filter(Boolean).join('\n');
  const head = '<div style="font:15px/1.55 Arial,sans-serif;color:#142d40;max-width:660px;margin:auto">'+
    '<div style="color:#126252;font-weight:bold">MARKET COCKPIT &nbsp; / &nbsp; COMMAND CENTER</div>'+
    '<h2 style="margin:5px 0">'+title+'</h2>'+(note?'<p><b>'+note+'</b></p>':'')+
    '<b>'+counts+'</b><p>'+esc(filters)+'</p><p style="font-size:13px">'+help+'</p>';
  const tail = '<p><a href="'+esc(url(50))+'">Open 50DMA support</a> &nbsp; · &nbsp; <a href="'+esc(url(200))+'">Open 200DMA support</a></p>'+
    '<p style="font-size:13px">'+footer+' <a href="'+prefs+'">Manage emails</a></p></div>';
  const cell = (x?:SupportMatch) => !x ? '<td>—</td>' :
    '<td>'+unit+money(x.average)+'<br><span style="color:'+(x.gapPct<0?'#ab452a':'#126252')+'">'+gap(x.gapPct)+'</span></td>';
  let content = '<table style="width:100%;text-align:right;font-size:13px;border-collapse:collapse;overflow-wrap:anywhere" cellpadding="5">'+
    '<thead style="background:#edf4f6"><tr><th align="left">Stock</th><th>Close</th><th>50DMA</th><th>200DMA</th></tr></thead><tbody>'+
    rows.map(({stock:x,fifty,twoHundred},i)=>'<tr style="background:'+(i%2?'#f5f8fa':'#fff')+'"><td align="left"><a href="'+
      esc(base+'&symbol='+encodeURIComponent(x.ticker))+'">'+esc(x.ticker)+'</a></td><td>'+unit+money(x.price)+'</td>'+cell(fifty)+cell(twoHundred)+'</tr>').join('')+'</tbody></table>';
  // Keep the text alternative complete even on a day with thousands of matches.
  if (Buffer.byteLength(content)>89000) content='<pre style="font-size:13px;white-space:pre-wrap">'+esc(body.join('\n'))+'</pre>';
  if (Buffer.byteLength(content)>89000) content='<p>'+rows.map(r=>esc(r.stock.ticker)).join(' · ')+'</p>';
  return {subject,text,html:head+content+tail};
}
