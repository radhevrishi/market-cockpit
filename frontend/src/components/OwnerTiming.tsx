'use client';
import { useEffect, useState } from 'react';
import { optIn, setTiming, timingCsv } from '@/lib/owner-access';

export function OwnerTiming() {
  const [csv, setCsv] = useState('');
  const [problem, setProblem] = useState(false);
  function update(enable?: boolean) {
    try {
      if (enable != null) setTiming(localStorage, enable);
      setCsv(localStorage.getItem(optIn) === '1' ? timingCsv(localStorage) : '');
      setProblem(false);
    } catch { setProblem(true); }
  }
  useEffect(() => { update(); }, []);
  return <div style={{ fontSize: 13, marginBottom: 16 }}>
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
      <input type="checkbox" checked={!!csv} onChange={e => update(e.target.checked)} />
      Measure owner sign-in speed on this device
    </label>
    <p>Counts form loads and successful sign-ins by time to an interactive form. Only totals are stored in this browser. Turning this off clears them.</p>
    {problem && <p role="status">Browser storage unavailable. Check this browser’s storage settings.</p>}
    {!!csv && <>
      <table style={{ width: '100%', margin: '10px 0', textAlign: 'left' }}>
        <thead><tr><th>Load time</th><th>Starts</th><th>Signed in</th><th>Rate</th></tr></thead>
        <tbody>{csv.trim().split('\n').slice(1).map((row, i) => {
          const [band, n, d] = row.split(',');
          return <tr key={band}><td>{['Under 1 s','1 to <3 s','3 to <5 s','5 s or more'][i]}</td>
            <td>{n}</td><td>{d}</td><td>{+n ? Math.round(+d / +n * 100) + '%' : '—'}</td></tr>;
        })}</tbody>
      </table>
      <a style={{ textDecoration: 'underline' }} download="owner-signin.csv"
        href={'data:text/csv;charset=utf-8,' + encodeURIComponent(csv)}>Download sign-in counts</a>
    </>}
  </div>;
}
