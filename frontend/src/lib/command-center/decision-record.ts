import {decisionLookup,normalizeDecisionSymbol,type Decision,type DecisionMarket,type DecisionStatus} from '../decisions';
import type {Review} from './review';
export function chartRecord(map:Record<string,Decision>,market:DecisionMarket,ticker:string,legacy?:Review){
 const d=decisionLookup(map,ticker,market);
 return {decision:d,status:d?.status??(legacy?.rejected?'REJECTED':null),note:d?.chartNote??legacy?.note??'',legacyNote:d?.chartNote!==undefined&&legacy?.note&&legacy.note!==d.chartNote?legacy.note:null,needsImport:d?.chartNote===undefined&&!!legacy?.note,legacyOnly:!d&&!!(legacy?.note||legacy?.rejected)};
}
export function chartDecisionInput(map:Record<string,Decision>,market:DecisionMarket,ticker:string,patch:{status?:DecisionStatus;note?:string},legacy?:Review,now=new Date().toISOString()):Omit<Decision,'date'>&{date?:string}{
 const r=chartRecord(map,market,ticker,legacy),d=r.decision;
 const status=patch.status??r.status??'NEUTRAL';
 return {...d,symbol:normalizeDecisionSymbol(ticker),market,status,reason:d?.reason??'',date:patch.status!==undefined&&patch.status!==d?.status?now:d?.date??now,
  ...(patch.status!==undefined&&patch.status!==d?.status?{priceAtDecision:undefined,scoreAtDecision:undefined,gradeAtDecision:undefined}:{}),
  ...(patch.note!==undefined?{chartNote:patch.note.slice(0,4000),chartNoteAt:now}:{}),
 };
}
