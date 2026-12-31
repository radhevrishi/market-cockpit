'use client';
import { useState } from 'react';
import { businessSupport } from '@/lib/transformational/investigation';
import type { TgBoard, TgMarket } from '@/lib/transformational/core';
import { Chip } from './bits';

export function BusinessSupport({market,symbols,days}:{market:TgMarket;symbols:string[];days:number}) {
  const [board,set]=useState<TgBoard|'loading'|'error'|null>(null);
  const check=async()=>{
    set('loading');
    try {
      const response=await fetch('/api/v1/transformational?market='+market+'&days='+days,{cache:'no-store',signal:AbortSignal.timeout(20000)});
      const data=await response.json();
      if (!response.ok || !data.ok || !Array.isArray(data.items)) throw Error();
      set(data);
    } catch {set('error');}
  };
  if(board==='loading') return <div role="status">Checking retained reports…</div>;
  if(!board || board==='error') return <div>
    {board==='error' && 'Report coverage unavailable. '}
    <Chip onClick={check}>Check verified events · {days}d</Chip>
  </div>;
  const {seen,checked,flagged}=businessSupport(board.items,market,symbols);
  return <div aria-live="polite">
    {seen}/{symbols.length} with a Gainers report · {checked.length} with a filing verification
    {checked.length>0 && ' ('+checked.slice(0,8).join(', ')+(checked.length>8?'…':'')+')'}
    {flagged.length>0 && <strong> · Check possible reversals for {flagged.slice(0,8).join(', ')}{flagged.length>8?'…':''}</strong>}
    <div>{board.from} to {board.to} · Only previously checked filings count as verified. This feed covers gainers and cannot establish demand across the theme.</div>
  </div>;
}
