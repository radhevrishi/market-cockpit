export interface ChartEvent {id:string;date:string;kind:string;label:string;headline:string;url:string|null}
export interface EventCandle {timestamp:number;high:number;low:number}
export function eventMarkers(events:readonly ChartEvent[],bars:readonly EventCandle[]){
 const byDay=new Map<string,EventCandle>();
 for(const b of bars)if(Number.isFinite(b.timestamp)&&Number.isFinite(b.high)&&Number.isFinite(b.low)&&b.high>=b.low&&b.low>0){const d=new Date(b.timestamp);if(Number.isFinite(d.getTime()))byDay.set(d.toISOString().slice(0,10),b)}
 const grouped=new Map<string,ChartEvent[]>();
 for(const e of events){if(!byDay.has(e.date))continue;const a=grouped.get(e.date)??[];a.push(e);grouped.set(e.date,a)}
 return [...grouped].map(([date,es])=>{const b=byDay.get(date)!;return {timestamp:b.timestamp,value:b.low,label:[...new Set(es.map(e=>e.label))].join('/'),events:es};});
}
