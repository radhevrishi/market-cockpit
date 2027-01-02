import {useState} from 'react';
import type {Snapshot} from '@/lib/owner-health';
import css from './health.module.css';

type Resources=NonNullable<Snapshot['resources']>;
const bytes=(n:number)=>n===0?'0 B':n<1000?n+' B':n<1e6?(n/1000).toFixed(1)+' kB':(n/1e6).toFixed(2)+' MB';
export default function ResourceUsage({data}:{data:Resources}){
  const [sort,setSort]=useState<'bytes'|'requests'|'ms'>('bytes');
  const rows=data.rows.slice().sort((a,b)=>b[sort]-a[sort]);
  const sum=rows.reduce((total,row)=>total+row.bytes,0);
  const c=data.cache;
  return <section className={css.box} data-resource-usage="">
    <h3>Resource cost analytics</h3>
    <p>API responses · <b>{bytes(sum)}</b> since {new Date(data.since).toLocaleString('en-GB',{timeZone:'UTC'})} UTC.
      {' '}This web process only. Counters reset on restart.</p>
    {rows.length>0?<><label>Rank by{' '}<select value={sort} onChange={e=>setSort(e.target.value as typeof sort)}>
      <option value="bytes">Data sent</option><option value="requests">Requests</option><option value="ms">Total time</option>
    </select></label>
    <div className={css.meter} tabIndex={0} role="region" aria-label="API usage by feature">
      <table><thead><tr><th>Feature</th><th>Sent</th><th>Share</th><th>Requests</th><th title="304 responses with no body">Unchanged</th><th>Total time</th><th>5xx</th></tr></thead>
      <tbody>{rows.map(r=><tr key={r.name}><th scope="row">{r.name}</th><td>{bytes(r.bytes)}</td><td>{sum?(r.bytes/sum*100).toFixed(1)+'%':'—'}</td>
        <td>{r.requests}</td><td>{r.validated}</td><td>{(r.ms/1000).toFixed(1)} s</td><td>{r.errors}</td></tr>)}</tbody></table>
    </div></>:<p>Waiting for the first completed API request.</p>}
    {c&&<p>Key-value read cache · {c.mb} MB · {c.hits} hits · {c.storeReads} loads · {c.evictions} evictions</p>}
    <small>Response bodies after compression where used, including tests and internal requests. Times include waiting and can overlap. Railway bills memory, CPU and network separately.</small>
  </section>;
}
