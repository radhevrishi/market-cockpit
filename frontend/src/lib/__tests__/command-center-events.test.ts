import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eventMarkers,type ChartEvent} from '../command-center/chart-events';
test('exact candle mapping groups same-date events and never shifts nontrading dates',()=>{
 const e=(id:string,date:string,label:string):ChartEvent=>({id,date,label,kind:'test',headline:id,url:null});
 const bars=[{timestamp:Date.parse('2026-11-27T00:00:00Z'),high:110,low:100},{timestamp:Date.parse('2026-11-30T00:00:00Z'),high:120,low:110}];
 const marks=eventMarkers([e('a','2026-11-27','BB'),e('b','2026-11-27','O'),e('c','2026-11-28','F'),e('d','2026-12-01','G')],bars);
 assert.equal(marks.length,1);assert.equal(marks[0].label,'BB/O');assert.equal(marks[0].value,100);assert.equal(marks[0].events.length,2);
});
