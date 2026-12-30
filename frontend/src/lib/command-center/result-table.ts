export const views=['Overview','Momentum','Quality','All'] as const;
export type View=typeof views[number];
export const validView=(v:unknown)=>views.some(x=>x===v);
const quotes={
 IN:new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),
 US:new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export function tablePrice(v:unknown,m:'IN'|'US'){
 if(!finite(v)||v<=0)return '—';
 return (m==='IN'?'₹':'$')+(v<0.01?'<0.01':quotes[m].format(v));
}
export function change(v:unknown){
 if(!finite(v))return '—';
 if(v===0)return '0.0%';
 const mag=Math.abs(v);
 return (v>0?'+':'−')+(mag<0.01?mag.toPrecision(1):mag.toFixed(mag<0.1?2:1))+'%';
}
export function compareValues(a:unknown,b:unknown,direction:number){
 const valid=(x:unknown)=>finite(x)||(typeof x==='string'&&!!x.trim());
 if(!valid(a))return valid(b)?1:0;
 if(!valid(b))return -1;
 return direction*(finite(a)&&finite(b)?a-b:String(a).localeCompare(String(b)));
}
export function volumeDate(date:string){
 const d=new Date(date+'T00:00:00Z');
 return Number.isFinite(d.getTime())?d.getUTCDate()+' '+months[d.getUTCMonth()]:'Earlier';
}
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export function pattern(score:number,count:number|null,age:number|null){
 const base=score<50?'No VCP':finite(count)&&count>=2?count+' pulls':'Developing';
 const breakout=finite(age)&&age>=0?(age===0?'Latest breakout':'Breakout '+age+(age===1?' session ago':' sessions ago')):'';
 return {base,breakout};
}
export function quoteState(applied:boolean,fresh:boolean,open:boolean){
 return !applied?'Snapshot':!open?'Closed':fresh?'Recent':'Delayed';
}
export function hiddenSort(view:View,key:string){
 if(view==='All')return false;
 if(['volumeQuality','ctrS'].includes(key))return view==='Quality';
 if(['business','fsc'].includes(key))return view==='Momentum';
 if(['cpY','cp3'].includes(key))return view!=='Quality';
 if(['perf1W','perf1M','perf3M','group'].includes(key))return view!=='Momentum';
 return ['adv$','mc'].includes(key)&&view==='Overview';
}
