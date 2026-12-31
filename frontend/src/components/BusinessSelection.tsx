'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { readChartList, type ChartList } from '@/lib/command-center/chart-list';

const Selection = createContext<(ChartList & {days:number;id:string})|null>(null);
export const useBusinessSelection = () => useContext(Selection);

export function BusinessSelection({children}:{children:ReactNode}) {
  const params = useSearchParams();
  const id = params?.get('chartList') ?? null;
  const [record,setRecord] = useState<{id:string;data:ChartList|null} | null>(null);
  useEffect(() => {
    if (id === null) return;
    let active = true;
    readChartList(id).then(data => { if (active) setRecord({id,data}); });
    return () => {active = false;};
  }, [id]);
  if (id === null) return <>{children}</>;
  if (record?.id !== id) return <p role="status">Opening the selected companies…</p>;
  const scope = record.data;
  const q = new URLSearchParams(params?.toString());
  const requested = Number(q.get('eventDays'));
  const days = [60,30,14,7].includes(requested) ? requested : 60;
  q.delete('eventDays');
  q.delete('chartList');
  return <>
    <div style={{padding:'9px 16px',fontSize:13,background:'var(--mc-bg-1)',color:'var(--mc-text-2)',overflowWrap:'anywhere'}}>
      {scope ? <>
        <strong>{scope.label}</strong> · {scope.market} · {scope.symbols.length} selected · {days}d events · latest available Proof · {new Date(scope.at).toLocaleString()}
        {' · '}<a href={scope.from}>Return to source</a>
      </> : <span role="alert">This selection expired or is unavailable. Go back to its source and select the companies again.</span>}
      {' · '}<a href={'/business-change?'+q.toString()}>Whole market</a>
    </div>
    {scope && <Selection.Provider key={id} value={{...scope,days,id}}>{children}</Selection.Provider>}
  </>;
}

export function Coverage({available,visible,missing,hidden}:{available:string[];visible:string[];missing:string;hidden:string}) {
  const scope = useBusinessSelection();
  if (!scope) return null;
  const seen = new Set(available.map(t=>t.toUpperCase()));
  const shown = new Set(visible.map(t=>t.toUpperCase()));
  const absent = scope.symbols.filter(t=>!seen.has(t));
  const filtered = scope.symbols.filter(t=>seen.has(t) && !shown.has(t));
  return <details style={{fontSize:13,margin:'10px 0',overflowWrap:'anywhere'}}>
    <summary style={{cursor:'pointer'}}>{scope.symbols.length-absent.length-filtered.length}/{scope.symbols.length} visible · {absent.length} {missing} · {filtered.length} {hidden}</summary>
    {absent.length>0 && <div>{missing} — {absent.join(', ')}</div>}
    {filtered.length>0 && <div>{hidden} — {filtered.join(', ')}</div>}
    <div>Original order — {scope.symbols.join(' → ')}</div>
  </details>;
}
