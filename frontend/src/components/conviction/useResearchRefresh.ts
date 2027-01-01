'use client';
import {useEffect, useRef} from 'react';

// Read only while visible. On returning from another tab, do the missed
// refresh immediately. A source outage uses a shorter retry schedule.
export function useResearchRefresh(reload:()=>void, periodMs:number){
  const read=useRef(reload);
  useEffect(()=>{read.current=reload},[reload]);
  useEffect(()=>{
    let due=Date.now()+periodMs;
    const run=()=>{
      if(document.hidden||Date.now()<due)return;
      due=Date.now()+periodMs;
      read.current();
    };
    const timer=setInterval(run,Math.min(periodMs,30000));
    document.addEventListener('visibilitychange',run);
    window.addEventListener('online',run);
    return ()=>{
      clearInterval(timer);
      document.removeEventListener('visibilitychange',run);
      window.removeEventListener('online',run);
    };
  },[periodMs]);
}
