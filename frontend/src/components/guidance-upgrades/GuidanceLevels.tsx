'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LevelControl, usePriceLevels } from '@/components/SnapshotTrendFilter';

import { StageTwoControl, setStageTwo, useStageTwo } from '@/components/StageTwoFilter';
import { guidanceTrends } from '@/lib/guidance-stage';

const key='mc:guidance:levels:v1';
type State=ReturnType<typeof usePriceLevels> & ReturnType<typeof guidanceTrends> & {setEnabled:(active:boolean)=>void; setStage:(active:boolean)=>void; clearTrend:()=>void};
const Context=createContext<State|null>(null);
export function useGuidanceLevels(){
  const state=useContext(Context);
  if(!state)throw Error('Missing GuidanceLevels provider');
  return state;
}

// One lookup per market for all lists, including tabs kept mounted in Workspace.
// An explicit shared link takes precedence over this device's preference.
export function GuidanceLevels({children}:{children:ReactNode}){
  const [active,setActive]=useState(true);
  useEffect(()=>{
    function read(){
      const params=new URLSearchParams(location.search);
      const weekly=params.get('stage2');
      if(weekly==='true'||weekly==='false')setStageTwo('guidance',weekly==='true');
      const explicit=params.get('levels');
      if(explicit==='true'||explicit==='false'){setActive(explicit==='true');return;}
      try{setActive(localStorage.getItem(key)!=='false');}catch{/* default on */}
    }
    read();
    window.addEventListener('popstate',read);
    return ()=>window.removeEventListener('popstate',read);
  },[]);
  const setEnabled=useCallback((value:boolean)=>{
    setActive(value);
    try{localStorage.setItem(key,String(value));}catch{/* Session only. */}
    try{
      const url=new URL(location.href);
      url.searchParams.set('levels',String(value));
      window.history.replaceState(window.history.state,'',url);
    }catch{/* Still usable with restricted storage. */}
  },[]);
  const levels=usePriceLevels(active,'ALL');
  const stage=useStageTwo('ALL','guidance');
  const setStage=useCallback((value:boolean)=>{
    setStageTwo('guidance',value);
    try{
      const url=new URL(location.href);
      url.searchParams.set('stage2',String(value));
      window.history.replaceState(window.history.state,'',url);
    }catch{/* Still usable with restricted storage. */}
  },[]);
  const shared=useMemo(()=>({...levels,...guidanceTrends(levels,stage),setEnabled,setStage,
    clearTrend:()=>{setEnabled(false);setStage(false);}
  }),[levels,stage,setEnabled,setStage]);
  return <Context.Provider value={shared}>
    <div className="gu-noprint" style={{padding:'6px 16px',background:'var(--mc-bg-1)',borderBottom:'1px solid var(--mc-border-1)'}}>
      <LevelControl levels={levels} toggle={()=>setEnabled(!active)}/>
      <StageTwoControl gate={{...stage,toggle:()=>setStage(!stage.enabled)}}/>
      <small style={{color:'var(--mc-text-3)'}}>All Guidance company lists must match each selected filter. Clear both to include listings without data. Source documents and pasted text stay intact.</small>
    </div>
    {children}
  </Context.Provider>;
}
