import type {ScreenRow} from '../screener/types';
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
export interface BusinessScore {score:number|null;known:number;total:number;checks:{name:string;value:number|null;pass:boolean|null}[]}
// Explicit snapshot-based screen, not an independently verified company quality rating.
// Do not reward missing evidence or negative equity.
export function businessScore(row:ScreenRow):BusinessScore {
 const a=row as unknown as Record<string,unknown>;
 const check=(name:string,value:unknown,pass:(n:number)=>boolean)=>({name,value:finite(value)?value:null,pass:finite(value)?pass(value):null});
 const checks=[
 check('Revenue growth Q YoY',a.revQYoY,n=>n>=20),
 check('EPS growth Q YoY',a.epsQYoY,n=>n>=25),
 check('Operating margin',a.opmTTM??a.opmFY,n=>n>=15),
 check('ROCE',a.roceTTM??a.roceFY,n=>n>=18),
 check('Debt/equity',a.de,n=>n>=0&&n<=0.75),
 ];
 const known=checks.filter(c=>c.pass!==null).length;
 return {score:known===checks.length?20*checks.filter(c=>c.pass===true).length:null,known,total:checks.length,checks};
}
