// Shared calculation adapters, not another scanner. Preserve the RS Scanner's preset
// semantics and the Entry Desk's support calculation. A support setup is not a buy signal.
import {buildRsScan,matchesPreset,PRESETS,rsWhy,type RsScan,type RsRow,type RsPreset} from '../rs-scanner/core';
import {cheatSetup,type CheatSetup} from '../cheat-entry-setup';
import type {ScreenRow} from '../screener/types';
import {baseOk,type CcCtx} from './screens';
export const SUPPORT_LENSES=[{id:'support:50',label:'50DMA support'},{id:'support:200',label:'200DMA support'}] as const;
export const RS_LENSES=PRESETS.map(p=>({id:'rs:'+p.id,label:p.label,hint:p.hint}));
export function isResearchLens(id:string){return RS_LENSES.some(p=>p.id===id)||SUPPORT_LENSES.some(p=>p.id===id)}
export const tickerKey=(t:string)=>t.trim().toUpperCase();
export function researchSnapshot(rows:readonly ScreenRow[],m:CcCtx['market'],builtAt:string|null,history?:RsScan|null){
 const scan=history?.market===m&&history.builtAt===builtAt&&!!builtAt?history:buildRsScan(m,rows,builtAt);
 return {scan,byTicker:new Map(scan.rows.map(r=>[tickerKey(r.t),r]))};
}
export function currentSupportClose(r: ScreenRow, session: string) {
  return r.scanAt === session && (!r.pxAt || r.pxAt === session)
    && !r.cc && !r.pxLive && !r.scanLive && !r.pxConflict
    && r.scan?.session !== 'provisional' && (!r.scan?.asOf || r.scan.asOf === session)
    && r.px != null && Number.isFinite(r.px) && r.px > 0;
}

export function supportEvidence(r:ScreenRow,id='support:50'):CheatSetup|null{
 return cheatSetup(r.px,r.sma50,r.sma200,id==='support:200'?'200DMA':undefined);
}
export function lensMatches(r:ScreenRow,id:string,ctx:CcCtx,rs?:RsRow):boolean{
 if(!baseOk(r,ctx))return false;
 if(id.startsWith('rs:')){
  const preset=PRESETS.find(p=>'rs:'+p.id===id);
  return !!preset&&!!rs&&matchesPreset(rs,preset.id);
 }
 const s=supportEvidence(r,id);
 // Support research can include a test just below a moving average, unlike Prime.
 // Reject broken weekly trends, negative distribution and conflicting prices.
 if(!s||r.twSt===4||r.twSt===3||r.stage===4||r.stage===3||r.pxConflict===1||r.distWarn===1)return false;
 return id==='support:50'?s.setup==='AT_50':id==='support:200'?s.setup==='AT_200':false;
}
export function runResearchLens(rows:readonly ScreenRow[],id:string,ctx:CcCtx,index:ReturnType<typeof researchSnapshot>){
 const candidates=rows.filter(r=>lensMatches(r,id,ctx,index.byTicker.get(tickerKey(r.t))));
 return candidates.sort((a,b)=>id.startsWith('rs:')?(index.byTicker.get(tickerKey(b.t))?.rs??-1)-(index.byTicker.get(tickerKey(a.t))?.rs??-1):(supportEvidence(b,id)?.setupScore??-1)-(supportEvidence(a,id)?.setupScore??-1));
}
export {rsWhy};
