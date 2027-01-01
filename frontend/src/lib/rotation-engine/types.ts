// zzz1424 — what the engine hands to the page. Plain data, short keys on stock rows (the USA list has ~2,900 of them).
import type { BenchRet, ScoreRead } from './score';
import type { Mkt, PartKey } from './config';

export type Quad = 'Leading' | 'Improving' | 'Weakening' | 'Lagging';
export interface StockRow {
  t: string; n: string; priceDate?: string; ex: string | null;
  /** curated theme id, and industry group id ("ind:<industry>") */
  th: string | null; ind: string | null; sec?: string | null; sectorEstimated?: boolean;
  /** further themes this company is a main name of (Cybersecurity inside Software); only for themes the classifier leaves empty */
  also?: string[];
  mc: number; adv: number; px: number; chg: number | null;
  s: number | null; cov: number; p: Record<PartKey, [number, number]>; cap: string | null;
  /** RS rank inside the liquid market now, 5 and 20 sessions ago (1–99) */
  rs: number | null; rs1: number | null; rs4: number | null;
  /** return minus the index's return over 1 / 3 / 6 / 12 months, points */
  x1: number | null; x3: number | null; x6: number | null; x12: number | null;
  st: number | null; h: number | null; wk: number | null;
  acc: string | null; udv: number | null; vr: number | null; vb: number | null; vq: number | null; dl: number | null; dc: number | null;
  dd: number | null; ct: number | null; ctl: number | null; ctp: number | null; bo: number | null;
  rev: number | null; revT: number | null; eps: number | null; epsT: number | null;
  v50: number | null; v200: number | null;
  /** 'circuit' closed locked at a price limit · 'danger' forensic score ≤ 40 */
  fl: string[];
}
export interface GroupRow {
  id: string; name: string; emoji: string; kind: 'theme' | 'industry' | 'sector'; group: string;
  n: number;
  /** true = the theme lists its main names only, not every company in it */
  main?: boolean;
  /** rotation from the theme board (price series against the index); null for industry groups */
  board: { x: number; y: number; quad: Quad; trail: Array<{ x: number; y: number }>; vel: number | null; from: Quad | null } | null;
  /** rotation read from all liquid members in our own data: 3-month lead over the index, and whether the last month ran faster */
  est: { x: number; y: number; quad: Quad } | null;
  rs: number | null; rs1: number | null; rs4: number | null;
  x1: number | null; x3: number | null; x6?: number | null; x12?: number | null;
  coverage?: Record<'x1' | 'x3' | 'x6' | 'x12' | 'st2' | 'a50', number>;
  st2: number | null; a50: number | null; a50p: number | null; nh: number;
  /** simple average and cap-weighted average return, 1 and 3 months */
  e1: number | null; c1: number | null; e3: number | null; c3: number | null;
  /** 10-day ÷ 60-day average volume (middle member); delivery change in points (middle member, India) */
  vol: number | null; dlv: number | null;
  /** companies with a score of 65+ */
  lead: number; med: number | null;
}
export interface Signal {
  kind: 'ROTATION_UP' | 'ROTATION_DOWN' | 'NEW_RS' | 'TIGHT_BREAKOUT' | 'LEAD_BREADTH' | 'LEADER_BREAK';
  tone: 'good' | 'bad';
  /** ticker or group id */
  ref: string; name: string; mc: number | null; text: string;
}
export interface SmartList { id: string; name: string; rule: string; t: string[] }
export type MarketState = 'RISK_ON' | 'SELECTIVE' | 'CHOPPY' | 'RISK_OFF' | 'UNKNOWN';
export interface Vote { label: string; value: string; v: -1 | 0 | 1 | null }
export interface MarketBar {
  state: MarketState; label: string; why: string; votes: Vote[];
  benches: Array<{ name: string; vs20: number | null; vs50: number | null; vs200: number | null; d1: number | null; m1: number | null; m3: number | null; dd: number; last: string }>;
  breadth: { n: number; a20: number | null; a50: number | null; a200: number | null; a50p: number | null; adv: number; dec: number; nh: number; nl: number | null; st2: number | null } | null;
  flows: { d: string; fii: number | null; dii: number | null; fii5: number | null; dii5: number | null } | null;
}
export interface TrackBand { band: string; n: number; excess: number | null; beat: number | null }
export interface Track { days: number; from: string | null; to: string | null; bands: TrackBand[] }
export interface FeedDay { d: string; sig: Signal[]; more: Partial<Record<Signal['kind'], number>> }
export interface RotationPayload {
  v: number; market: Mkt; session: string; builtAt: string; snapshotAt: string; boardAt: string | null; boardBenchmark?: string; benchName: string; indexClose?: string; bench: BenchRet;
  bar: MarketBar; stocks: StockRow[]; groups: GroupRow[]; feed: FeedDay[]; lists: SmartList[]; track: Track;
  left: { illiquid: number; stale: number; conflict: number; noScore: number; circuit: number };
  notes: string[];
}
export type { ScoreRead };
