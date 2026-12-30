export type ReviewRow = {
  px?:number|null;chg?:number|null;ema50?:number|null;ema200?:number|null;month?:number|null;
  cash?:number|null;roce?:number|null;pe?:number|null;debt?:number|null;sales?:number|null;eps?:number|null;
  t: string; name: string; industry: string; rs: number | null; buy: number | null;
  business: number | null; volume: number | null; volumeDate: string; danger: boolean; forensic: number | null;
};
export function focusOf(x: ReviewRow) {
  if (x.danger) return 'Risk';
  if ((x.buy ?? -1) >= 75 && (x.business ?? -1) >= 80 && x.forensic != null) return 'Aligned';
  if ((x.rs ?? -1) >= 80 && (x.volume ?? -1) >= 70) return 'Demand';
  if ([x.buy,x.business,x.rs,x.volume,x.forensic].some(v=>v==null)) return 'Incomplete';
  return 'Other';
}
export const refreshMs = (ready: boolean) => ready ? 900_000 : 45_000;
export const nearPivot = (setup: string | undefined, distance?: number | null) =>
  setup === 'FORMING' && distance != null && Number.isFinite(distance) && Math.abs(distance) <= 10;
export function hurdle(pe: number | null, target: number, years: number, exit: number) {
  if (pe == null || ![pe,target,years,exit].every(x=>Number.isFinite(x) && x>0)) return null;
  const ratio=target*pe/exit, value=100*(Math.pow(ratio,1/years)-1);
  return ratio>0 && Number.isFinite(value) ? value : null;
}
