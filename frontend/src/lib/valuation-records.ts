import {type SavedValuation,type CalculatorResult,calculatePS,calculatePE,calculateEvEbitda} from './valuation-calculators';
import {normalizeDecisionSymbol,type DecisionMarket} from './decisions';
export type EnrichedSaved={v:SavedValuation;fairValue?:number;priceAtSave?:number;savedUpside?:number;currency:'₹'|'$';isUS:boolean};
export const valuationMarketKey=(m:DecisionMarket,t:string)=>m+':'+normalizeDecisionSymbol(t);
export function enrichSaved(v:SavedValuation):EnrichedSaved{
 let result:CalculatorResult|null=null;
 try{if(v.calcKind==='PS')result=calculatePS(v.inputs);else if(v.calcKind==='PE')result=calculatePE(v.inputs);else if(v.calcKind==='EV_EBITDA')result=calculateEvEbitda(v.inputs)}catch{}
 const base=result?.cases.find(c=>c.label==='BASE');
 const currency:'₹'|'$'=v.inputs?.currency==='$'?'$':'₹';
 return {v,fairValue:base?.targetPrice,priceAtSave:typeof v.inputs?.currentPrice==='number'?v.inputs.currentPrice:undefined,savedUpside:base?.upsidePct,currency,isUS:currency==='$'};
}
export function valuationsFor(rows:readonly SavedValuation[],market:DecisionMarket,ticker:string){
 const key=valuationMarketKey(market,ticker);
 return rows.filter(v=>!!v?.ticker&&valuationMarketKey(v.inputs?.currency==='$'?'US':'IN',v.ticker)===key).map(enrichSaved);
}
export function valuationUpside(target:unknown,price:unknown):number|null{
 return typeof target==='number'&&Number.isFinite(target)&&target>0&&typeof price==='number'&&Number.isFinite(price)&&price>0?(target/price-1)*100:null;
}
