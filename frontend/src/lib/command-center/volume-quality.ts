// V1: a transparent, uncalibrated volume evidence model. No investor identity inferred.
import {accumulationFigures,accumulationSeries} from '../accumulation';
import {addDays,isTradingDay,lastTradingDayIn,prevTradingDay,type Market} from '../exchange-calendar';
export const VOLUME_SCORE_VERSION=1;
export interface VolumeBar {date:string;open:number;high:number;low:number;close:number;volume:number}
export interface VolumeEvent {date:string;kind:string;sources?:readonly string[]}
export interface VolumePart {name:string;points:number|null;max:number;evidence:string}
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const clamp=(v:number,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v));
const avg=(v:readonly number[])=>v.reduce((a,b)=>a+b,0)/v.length;
const round=(v:number)=>Math.round(v*10)/10;
const pct=(v:number)=>(v>=0?'+':'')+round(v*100)+'%';
const dateOk=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(Date.parse(d)).toISOString().slice(0,10)===d;
export function completedVolumeBars(raw:any,cut:string):VolumeBar[]{
 const b=raw?.bars;if(!Array.isArray(b?.t)||!dateOk(cut))return [];
 const map=new Map<string,VolumeBar>();
 for(let i=0;i<b.t.length;i++){
  if(!finite(b.t[i])||(i===b.t.length-1&&raw.provenance?.lastBarFromQuote))continue;
  const dt=new Date(b.t[i]);if(!finite(dt.getTime()))continue;
  const date=dt.toISOString().slice(0,10),open=b.o?.[i],high=b.h?.[i],low=b.l?.[i],close=b.c?.[i],volume=b.v?.[i];
  if(date>cut||![open,high,low,close,volume].every(v=>finite(v)&&v>0)||low>Math.min(open,close)||high<Math.max(open,close)||high<low)continue;
  map.set(date,{date,open,high,low,close,volume});
 }
 return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export function archivedEarnings(events:readonly VolumeEvent[]):string[]{
 return [...new Set(events.filter(e=>dateOk(e.date)&&(e.kind==='EARNINGS'&&e.sources?.includes('graded earnings')||e.kind==='RESULTS'&&e.sources?.includes('transformation archive'))).map(e=>e.date))].sort();
}
function demandShare(b:readonly VolumeBar[],from:number,to:number){
 let up=0,down=0;
 for(let i=Math.max(1,from);i<=to;i++){const ch=b[i].close-b[i-1].close;if(ch>0)up+=b[i].volume;if(ch<0)down+=b[i].volume;}
 return up+down>0?up/(up+down):null;
}
function earningsPart(b:readonly VolumeBar[],dates:readonly string[],market:Market):VolumePart{
 const max=20,n=b.length;
 // Only one latest archived result. Date-only event times cannot determine pre/post-market release.
 const d=[...dates].filter(dateOk).sort().reverse().find(x=>x<=b[n-1].date);
 const i=d?b.findIndex(x=>x.date>=d):-1;
 const missing=(evidence:string):VolumePart=>({name:'Post-results demand',points:null,max,evidence});
 if(!d||i<20||i<n-65)return missing('No eligible archived result in the latest 65 completed sessions.');
 if(i+6>=n)return missing(d+' · reaction window not mature (needs 2 reaction and 5 following sessions).');
 if(b[i].date>addDays(d,4))return missing('Result date cannot be aligned to a nearby trading session.');
 const actual=new Set(b.slice(i-20,Math.min(n,i+22)).map(z=>z.date));
 const end=b[Math.min(n-1,i+21)].date;
 for(let day=b[i-20].date;day<=end;day=addDays(day,1))if(isTradingDay(market,day)&&!actual.has(day))return missing('Missing session in the archived-results reaction window.');
 const v=avg(b.slice(i-20,i).map(x=>x.volume)),base=b[i-1].close;
 const r=b[i+1].close/base-1,rv=avg(b.slice(i,i+2).map(x=>x.volume))/v;
 // Magnitude and volume must agree; high volume alone does not award demand.
 const shock=clamp(r/.08,-1,1)*clamp(rv/1.5,0,1.5);
 const u=demandShare(b,i+2,i+6),ret=b[i+6].close/base-1;
 const flow=u===null?0:clamp((u-.5)/.35,-1,1);
 const retain=clamp(ret/.10,-1,1);
 const has20=i+21<n,late=has20?demandShare(b,i+2,i+21):null;
 const follow=late===null?flow:(flow+clamp((late-.5)/.35,-1,1))/2;
 const points=round(20*clamp(.5+.22*shock+.16*follow+.12*retain));
 return {name:'Post-results demand',points,max,evidence:d+' · 2-session reaction '+pct(r)+' on '+round(rv)+'× prior 20-day volume; next 5 sessions up-volume share '+(u===null?'—':round(u*100)+'%')+'; retained return '+pct(ret)+(late===null?' · 20-session follow-through not yet available':' · 20-session up-volume '+round(late*100)+'%')+'. Archived result/filing date, not necessarily the actual announcement time; selective coverage.'};
}
export function volumeQuality(b:readonly VolumeBar[],market:Market,cut:string,earnings:readonly string[]=[]){
 const n=b.length,last=b[n-1]?.date??null;
 const missing=(reason:string)=>({version:VOLUME_SCORE_VERSION,score:null as number|null,technical:null as number|null,coverage:0,parts:[] as VolumePart[],asOf:last,verdict:'Unavailable',warnings:[reason],events:[] as string[]});
 if(!dateOk(cut)||b.some((z,i)=>!dateOk(z.date)||!isTradingDay(market,z.date)||z.date>cut||(i>0&&z.date<=b[i-1].date)||![z.open,z.high,z.low,z.close,z.volume].every(v=>finite(v)&&v>0)||z.low>Math.min(z.open,z.close)||z.high<Math.max(z.open,z.close)))return missing('Invalid or non-trading-session OHLCV history.');
 if(n<110||last!==cut)return missing(n<110?'Need at least 110 valid completed daily OHLCV bars.':'Latest completed session missing; no stale score presented.');
 let expected=0,observed=0;const actual=new Set(b.map(x=>x.date));
 for(let d=b[n-110].date;d<=cut;d=addDays(d,1)){if(isTradingDay(market,d)){expected++;if(actual.has(d))observed++;}if(expected>260)return missing('Recent daily history has excessive gaps.');}
 if(expected===0||observed/expected<.95)return missing('Less than 95% of expected recent trading sessions have valid volume.');
 const x={d:b.map(z=>z.date),o:b.map(z=>z.open),h:b.map(z=>z.high),l:b.map(z=>z.low),c:b.map(z=>z.close),v:b.map(z=>z.volume)};
 const f=accumulationFigures(x,{market,daily:true,weekDone:mon=>{const end=lastTradingDayIn(market,mon,addDays(mon,6));return end!==null&&end<=cut;}});
 const s=accumulationSeries(x),L=n-1,parts:VolumePart[]=[],warnings:string[]=[],signals:string[]=[];
 const add=(name:string,max:number,v:number|null,evidence:string)=>parts.push({name,max,points:v===null?null:round(max*clamp(v)),evidence});
 // Shared accumulation/distribution classification. More recent selling is weighted more heavily.
 const net=(from:number,to:number)=>s.kind.slice(from,to).reduce((a,k)=>a+(k==='acc'||k==='vbo'?1:k==='dist'||k==='churn'?-1:0),0);
 const net25=net(n-25,n),net10=net(n-10,n),dist10=s.kind.slice(n-10).filter(k=>k==='dist'||k==='churn').length;
 add('Accumulation vs distribution',25,clamp(.5+net25/12+net10/20),f.accD+' accumulation vs '+f.disD+' distribution / 25 sessions; recent 10 net '+net10+'; '+f.chD+' churn.');
 const flow=f.cmf65===null||f.cmf21===null||f.obvSlope===null?null:clamp(.5+.40*clamp(f.cmf65/.25,-1,1)+.15*clamp(f.cmf21/.25,-1,1)+.25*clamp(f.obvSlope/.5,-1,1)+(f.obvLead===1?.1:f.obvLead===-1?-.1:0));
 add('Money flow & OBV',20,flow,'CMF 21 '+(f.cmf21??'—')+' · CMF 65 '+(f.cmf65??'—')+' · OBV slope '+(f.obvSlope??'—')+' · OBV divergence '+(f.obvLead??'—'));
 const u=demandShare(b,n-50,L);
 add('Up vs down volume',15,u===null?null:clamp((u-.25)/.5),u===null?'No directional volume.':round(u*100)+'% of directional 50-session volume on up closes.');
 add('Weekly volume pressure',10,f.bigUpW===null||f.bigDnW===null?null:clamp(.5+(f.bigUpW-f.bigDnW)/8),f.bigUpW===null?'Insufficient completed weekly history.':f.bigUpW+' large-volume up vs '+f.bigDnW+' down weeks (10 completed weeks).');
 // Breakout and pocket-pivot evidence, not an automatic entry recommendation.
 let pocket=-1;for(let i=n-10;i<n;i++){const prior=b.slice(i-10,i),down=prior.filter((z,j)=>z.close<b[i-10+j-1].close);if(down.length&&b[i].close>b[i-1].close&&b[i].close>=avg(b.slice(i-10,i).map(z=>z.close))&&s.clv[i]>=0&&b[i].volume>Math.max(...down.map(z=>z.volume)))pocket=i;}
 const above50=b[L].close>avg(b.slice(n-50).map(z=>z.close));
 const recentBreak=f.vboD!==null&&f.vboD<=5;
 const quiet=f.vdu===1&&above50;
 const failed=f.vboD!==null&&b[L].close<b[L-f.vboD].low;
 let setup=.5+(quiet?.22:f.vdu===0?-.25:0)+(recentBreak&&!failed?.2:0)+(pocket>=n-5&&above50?.15:0)-(failed?.35:0);
 if(!above50)setup=Math.min(setup,.5);
 if(quiet)signals.push('Quiet pullback above 50DMA');if(recentBreak)signals.push('Recent volume breakout');if(pocket>=n-5)signals.push('Pocket-pivot volume signature');if(failed)warnings.push('Recent volume breakout lost its signal-bar low.');
 add('Constructive volume / breakout',10,setup,'Pullback '+(f.vdu===null?'not applicable':f.vdu===1?'quiet':'heavy')+' · breakout '+(f.vboD===null?'none':f.vboD+' sessions ago')+' · pocket-pivot volume '+(pocket<0?'none':L-pocket+' sessions ago')+' · '+(above50?'above':'below/on')+' 50DMA.');
 parts.push(earningsPart(b,earnings,market));
 const base=parts.slice(0,5),known=base.reduce((a,p)=>a+(p.points===null?0:p.max),0);
 if(known<70)return missing('Too little independent technical evidence to score.');
 const technicalRaw=base.reduce((a,p)=>a+(p.points??p.max/2),0);
 const ep=parts[5].points;
 let technical=Math.round(technicalRaw/80*100),score=ep===null?technical:Math.round(technicalRaw+ep);
 let cap=100;
 if(f.distWarn===1||dist10>=3){cap=Math.min(cap,55);warnings.push('Distribution cluster: score capped at 55.');}
 if(f.accG!=='A'&&f.accG!=='B'){cap=Math.min(cap,79);warnings.push('Existing accumulation confirmation gates not met; score capped at 79.');}
 if(failed){cap=Math.min(cap,60);}
 if(ep!==null&&ep<=5){score=Math.min(score,60);warnings.push('Weak post-results demand: composite capped at 60.');}
 technical=Math.min(technical,cap);score=Math.min(score,cap);
 const coverage=known+(ep===null?0:20);
 return {version:VOLUME_SCORE_VERSION,score,technical,coverage,parts,asOf:last,verdict:score>=85?'Strong confirmed demand':score>=70?'Constructive demand':score>=45?'Mixed / neutral':score>=30?'Distribution':'Heavy distribution',warnings,events:signals};
}

/** A delayed provider candle must not erase a valid recent historical score.
 * Keep the strict current-session engine intact; only show a dated fallback
 * within three exchange sessions, and never include synthetic or future bars. */
export function volumeQualityWithFreshness(b:readonly VolumeBar[],market:Market,cut:string,earnings:readonly string[]=[]){
 const current=volumeQuality(b,market,cut,earnings);
 if(current.score!==null)return {...current,staleSessions:0};
 const last=b[b.length-1]?.date;
 if(!last||last>=cut||!dateOk(cut))return {...current,staleSessions:0};
 let day=cut;
 for(let lag=1;lag<=3;lag++){
  day=prevTradingDay(market,day);
  if(day===last){
   const historical=volumeQuality(b,market,last,earnings.filter(d=>d<=last));
   if(historical.score!==null)return {...historical,staleSessions:lag,warnings:[`Latest completed session ${cut} unavailable; score based on verified bars through ${last} (${lag} session(s) behind).`,...historical.warnings]};
   break;
  }
 }
 return {...current,staleSessions:0};
}
