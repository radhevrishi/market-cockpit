'use client';
import {useEffect,useState} from 'react';
const keyFor=(market:string)=>'mc:research-pins:v1:'+market;
function read(key:string):string[]{
  const a=JSON.parse(localStorage.getItem(key)||'[]');
  return Array.isArray(a)?a.filter(t=>typeof t==='string'):[];
}
export function useReviewPins(market:string){
  const key=keyFor(market);
  const [values,set]=useState<Record<string,string[]>>({});
  const [error,warn]=useState(false);
  useEffect(()=>{
    function sync(){
      try{const a=read(key);set(v=>({...v,[key]:a}));warn(false)}catch{warn(true)}
    }
    sync();
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[key]);
  function pin(t:string){
    try{
      const a=read(key), next=a.includes(t)?a.filter(x=>x!==t):[t,...a];
      localStorage.setItem(key,JSON.stringify(next));set(v=>({...v,[key]:next}));warn(false);
    }catch{warn(true)}
  }
  return {pins:values[key]??[],pin,error};
}
