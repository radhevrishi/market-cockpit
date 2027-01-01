export type HiddenKey='crash'|'rising'|'guidance'|'multiple'|'earnings'|'failed';
export interface HiddenSignal {
  day:string; evidence:string[]; level?:number; impact?:string; url?:string; contrary?:string; next?:string;
}
export interface HiddenRow {
  t:string; n:string; px:number; chg:number|null;
  signals:Partial<Record<HiddenKey,HiddenSignal>>;
}
export interface HiddenPayload {
  ok:true; asOf:string;builtAt:string;universe:number;priced:number;notes:string[];rows:HiddenRow[];
  sessions?:number; snapshotAt?:string;guidanceAt?:string;earningsAt?:string;
}
