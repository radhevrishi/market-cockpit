// zzz1429 — Guidance board: one record per guidance statement (raise / cut / mixed / repeated / first), for both markets. Types only.
import type { GuMetric } from '../guidance-upgrades-types';
import type { Interval, SignalStatus } from '../signal-stats';

export type GbMarket = 'IN' | 'US';
export type GbKind = 'CONTEXT' | 'RAISE' | 'CUT' | 'MIXED' | 'REAFFIRM' | 'INITIATE' | /** zzz1429b: figures differ, but the text does not say that this guide moved */ 'UNSURE';
export type GbFlag = 'currency' | 'deal' | 'one-off' | 'big' | 'prior-fixed' | 'no-old' | 'wording' | 'no-price' | 'other';
export interface UsPriorStatement {d:string;u:string;quote:string}
export interface UsPrior extends UsPriorStatement {action:'raise'|'repeat'|'cut';origin?:UsPriorStatement}
export interface GbChange {
  usPrior?:UsPrior;
  priorSource?: {u:string;d:string};
  basis?: string; scope?: 'consolidated'|'standalone'|'unspecified'|'segment'; absolute?: number|null; bps?: number|null;
  review?: string; streak?: number; reversal?: boolean; quote?: string; priorQuote?: string; yoy?:boolean;
  m: GuMetric; name: string; per: string;
  b: [number, number] | null; a: [number, number];
  /** currency sign and scale as the company wrote them ('$' + 'B'), or '%' for a rate */
  cur: string; u: string; pct: boolean;
  /** change of the middle: % for an amount, points for a rate */ d: number | null;
  /** the same change as an effect on the amount itself (sales or profit), %; null = cannot be worked out */ e: number | null;
  /** analysts' figure for the same measure and period, as stored when first seen */ est?: number | null;
}
export interface GbBeat { eps?: number | null; revPct?: number | null; revM?: number | null }
export interface GbPrice {
  announcement?:number|null; announcementDate?:string|null; indexSince?:number|null; returnSince?:number|null;
  benchmark?:string;
  sectorReturn?:{n:number;median:number;sector:string};
  /** close before the announcement: the level that would take the whole reaction back */ pre: number; last: number; lastD: string;
  beta: number; run: number | null;
  /** two sessions around the announcement: the share, and the part the index does not explain */ react: number | null; reactA: number | null;
  /** after the reaction, against the index: 1 / 5 / 20 / 60 sessions, and until now */ f: Array<number | null>; since: number | null; sinceA: number | null; n: number;
  /** closes from 20 sessions before, 100 = the close before the announcement */ sp?: number[]; spI?: number;
}
export interface GbEst { chg: number | null; up: number | null; down: number | null; from: number | null; to: number | null; /** end of the fiscal year the estimate is for */ end: string | null; at: string }
/** What is stored for good: facts known at the time, plus prices measured later. */
export interface GbRecord {
  /** Original feed key when multiple distinct disclosures shared an id. */
  upstreamId?:string;
  usEvidence?:import('./us-observed').UsObserved;
  audit?:{indexed:string;filed:string;original:string;category:string};
  review?:string[];
  initialPe?:{value:number;at:string};
  id: string; m: GbMarket; t: string; n: string; d: string; k: GbKind; ch: GbChange[]; also: string[];
  src: { n: string; u: string | null; ty: string; primary?: boolean }; why: string; fl: GbFlag[]; first: string; next?: string | null;
  beat?: GbBeat; px?: GbPrice | null; est?: GbEst | null; /** the company's words the new and the old figure were read from */ text?: string[]; was?: string;  /** version of the graded-result join */ jv?: number;
}
export type GbPartKey = 'size' | 'breadth' | 'beat' | 'street' | 'record' | 'revisions' | 'answer' | 'room';
export interface GbPart { k: GbPartKey; pts: number | null; max: number; why: string }
export type BeatCheck = 'MORE' | 'SAME' | 'LESS' | 'NO_BEAT';
export interface GbCred { p: number; lo: number; hi: number; raised: number; cut: number; repeated: number; label: 'Thin record' | 'Reliable' | 'Mixed' | 'Unreliable'; guidesLow: boolean }
export interface GbScore { s: number; /** the score today: pulled toward 40 (ordinary) with age */ now: number; lo: number; hi: number; known: number; parts: GbPart[]; /** event-time parts only, 0–100: what the test uses */ ev: number }
export interface GbRow extends GbRecord {
  reportedResult?:import('./india-results').IndiaResult;
  context?:import('./filing-context').FilingNote[];
  delivery?:import('./delivery').GbDelivery;
  research?:import('./research').GbResearch;
  sec: string | null; ind: string | null; mc: number | null; stage: number | null; rs: number | null; ext50: number | null; fsc: number | null;
  head: number; bc: { v: BeatCheck; ratio: number | null; on: 'EPS' | 'sales' } | null; gap: { pct: number; on: string } | null;
  cred: GbCred; sc: GbScore | null; exp: number | null; tide: 'sector' | 'own' | 'against' | null; newer: string | null; stop: string[];
}
export interface GbCell { n: number; med: number | null; hit: number | null; iv: Interval | null; st: SignalStatus; halves: 'both' | 'no' | null }
export interface GbStudyRow { id: string; name: string; help: string; react: GbCell; f: GbCell[] }
export interface GbPartTest { k: string; name: string; n: number; ic: number | null; lo: number | null; hi: number | null; st: SignalStatus }
export interface GbTide { sec: string; up: number; down: number; share: number }
export interface GbReject { t: string; d: string; text: string }
export interface GbPayload {
  v: number; market: GbMarket; builtAt: string; sourceAt: string; from: string; bench: string;
  rows: GbRow[]; study: GbStudyRow[]; parts: GbPartTest[]; tide: GbTide[]; all: GbTide;
  checks: { recheck?:{eligible:number;pending:number;partial:number;missing:number;matched:number;retained:number}; rejected: GbReject[]; repeats: number; fixed: number; noPrice: number; estRead: number; estAsked: number };
  fx: { eurUsd: number | null; usdInr: number | null }; notes: string[];
}
