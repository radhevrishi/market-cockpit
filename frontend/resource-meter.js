'use strict';
// Bounded process counters only. No raw path, identifier, query, payload or IP
// gets stored. Attach before compression so byte counts include its effect.
const paths = new Map([
  ['/api/market/quotes','Market quotes'],['/api/market/quote','Single quote'],
  ['/api/v1/us-movers','US movers'],['/api/portfolio','Portfolio'],
  ['/api/v1/guidance-board','Guidance Board'],['/api/v1/guidance-upgrades','Guidance Upgrades'],
  ['/api/v1/results-trend','Results trend'],['/api/v1/pine-screener','Pine screener'],
  ['/api/v1/tv-data','TradingView data'],['/api/v1/cron/build-screener','Screener build'],
  ['/api/v1/command-center/events','Company events'],['/api/v1/command-center/chart-fundamentals','Chart fundamentals']
]);
function family(req) {
  const url = req.url || '';
  if (!url.startsWith('/api/')) return null;
  const i = url.indexOf('?'), path = i < 0 ? url : url.slice(0,i);
  if (path === '/api/v1/user-state') {
    const p = new URLSearchParams(i < 0 ? '' : url.slice(i+1));
    return req.method !== 'GET' ? 'Sync writes' : p.has('export') ? 'Backup export' :
      p.has('list') ? 'Sync directory' : p.has('key') ? 'Sync values' : 'Other sync';
  }
  if (path === '/api/v1/stock-screener') {
    const p = new URLSearchParams(i < 0 ? '' : url.slice(i+1));
    return p.has('tickers') ? 'Screener selections' :
      ['pulse','stamp'].includes(p.get('view')) ? 'Screener checks' : 'Screener snapshots';
  }
  return paths.get(path) || (path.startsWith('/api/v1/cron/') ? 'Other scheduled routes' : 'Other APIs');
}
function createMeter() {
  const since = new Date().toISOString(), rows = new Map();
  function observe(req,res) {
    const name=family(req);
    if(!name)return;
    const start=Date.now(), write=res.write, end=res.end;
    let sent=0;
    const count=(b,encoding)=>{
      if(typeof b==='string')sent+=Buffer.byteLength(b, typeof encoding==='string'?encoding:'utf8');
      else if(b && typeof b.byteLength==='number')sent+=b.byteLength;
    };
    res.write=function(chunk,enc){count(chunk,enc);return write.apply(this,arguments)};
    res.end=function(chunk,enc){count(chunk,enc);return end.apply(this,arguments)};
    res.once('finish',()=>{
      const r=rows.get(name)||{name,requests:0,validated:0,bytes:0,ms:0,errors:0};
      r.requests++;
      if(res.statusCode===304)r.validated++;
      else if(req.method!=='HEAD' && res.statusCode!==204)r.bytes+=sent;
      if(res.statusCode>=500)r.errors++;
      r.ms+=Math.max(0,Date.now()-start);
      rows.set(name,r);
    });
  }
  return {observe, snapshot:()=>({since,rows:[...rows.values()].map(r=>({...r})).sort((a,b)=>b.bytes-a.bytes)})};
}
module.exports={createMeter};
