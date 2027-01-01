import {marginDelta} from './transformation-rank';
import type {ListItem} from './results-book';
export function conflicts(r:ListItem){
 const change=marginDelta(r);
 return [r.gd==='lowered'?'Guidance cut':'',r.ok==='fail'?'Criteria missed':'',
  !r.fin&&r.cash!=null&&r.cash<.5?'CFO/PAT '+r.cash+'× below 0.5×':'',
  r.ph==='FADE'?'Price fading':'',r.turn==='toloss'||r.turn==='loss'?'Loss':'',
  change!=null&&change<0?'Margin down '+Math.abs(change).toFixed(1)+' pp':''
 ].filter(Boolean);
}
export function readyToReview(r:ListItem){
 return r.ph==='READY'&&r.ok==='pass'&&!!(r.sx!=null&&r.sx>0)&&!!(r.fin||(r.cash!=null&&r.cash>=.8))&&!conflicts(r).length;
}
export function reviewLine(r:ListItem){
 return [r.sg==null?'':'Sales '+r.sg+'% YoY',r.turn?'':r.pg==null?'':'Profit '+r.pg+'% YoY',
 r.fin?'Lender':r.cash==null?'Cash unknown':'CFO/PAT '+r.cash+'×',r.sx==null?'Relative move unknown':(r.sx>0?'+':'')+r.sx+' pp vs index since reaction',
 r.gd==='raised'?'Guidance raised':'',...conflicts(r)].filter(Boolean).join(' · ');
}
