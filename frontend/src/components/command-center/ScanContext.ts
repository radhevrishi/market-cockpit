'use client';
import {createContext} from 'react';
import type {CcLayout, LiveQuote} from '@/lib/command-center/screens';
import type {ScreenRow} from '@/lib/screener/types';

// Inside Command Center reuse its already-loaded market and its exact visible
// screen, including transient filters. No scanner rows go into personal lists.
export interface ScanContextValue {
  layout:CcLayout;
  rows:readonly ScreenRow[]|null;
  builtAt:string|null;
  active?:{id:string;rows:readonly ScreenRow[];error?:string;pending?:boolean};
  waiting:boolean;
  above200:boolean;
  bothEMA:boolean;
  salesOnly:boolean;
  useLevels:boolean;
  live:Record<string,LiveQuote>;
  refresh:()=>void;
}
export const ScanContext=createContext<ScanContextValue|null>(null);
