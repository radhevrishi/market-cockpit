import {journey,type Item} from './transformation-view';
import {finite} from './transformation-rank';
import {patterns, stages} from './patterns';
import type {Change,ListItem} from './results-book';

export const lanes=['Research first','Early evidence','Verify execution','Await results','Find the cause','Recheck risk'] as const;

// Reuse the published decision criteria. No extra points for headlines or missing evidence.
export function decision(a:Item) {
  const j=journey(a);
  const recent=j.events[0];
  const lead=recent?.kind==='Notice'||recent?.kind==='Project'||recent?.kind==='Call plan'||recent?.kind==='Call text lead';
  const theme=recent?.kind==='Call risk'?'Risk raised on the call':recent?.id!=null?patterns[recent.id]:
    j.latestKind==='Milestone'&&j.facts[0]?.stage?stages[j.facts[0].stage-1]:
    j.strength?'Accelerating sales and margin gains':j.title;
  const source=recent?.kind.startsWith('Call ')?recent.kind:recent?.kind==='Notice'?'Unconfirmed notice':recent?.kind==='Project'?'Project update':
    recent?.kind==='Disclosure'?'Disclosure match':recent?.kind==='Milestone'?'Milestone':
    j.strength?'Financial signal':'No dated match';
  const risk=a.risks.find(s=>['Project delay','Guidance cut','Loss','Pledge ≥10%','Forensic score below 50','Avoid grade'].includes(s));
  const economics=j.economics.gaps.find(s=>!s.includes('unavailable'))||j.economics.gaps[0];
  const caution=risk||j.call.find(c=>c.state==='risk')?.text||economics||a.risks[0]||
    (j.after?'Latest evidence came after results':lead?'Lead only · confirm execution':
    !a.filed?'No independent driver by filing':!a.top?'Outside top grades':j.priority?'All research thresholds met':'Fewer than three drivers by filing');
  const flag=!!risk||!!a.risks.length||!!economics;
  const state=j.blocked?'risk':j.priority?'ready':j.early?'early':'review';
  const pace=finite(a.x.accel)?a.x.accel:null;
  return {theme,source,caution,flag,state,pace,lead};
}

export function researchOrder(a:Item,b:Item) {
  const x=journey(a),y=journey(b);
  return Number(x.blocked)-Number(y.blocked)
    ||Number(y.priority)-Number(x.priority)
    ||Number(y.early)-Number(x.early)
    ||Number(y.economics.pass&&b.filed>0)-Number(x.economics.pass&&a.filed>0)
    ||b.filed-a.filed||b.count-a.count
    ||Number(!!y.event)-Number(!!x.event)||Number(y.quality)-Number(x.quality)
    ||b.score-a.score||y.event.localeCompare(x.event)||a.r.t.localeCompare(b.r.t);
}

// A company leaving and rejoining contributes its last event to the summary.
// The full history below it stays intact.
export function latestChanges(events:Change[]){
  const by=new Map<string,Change>();
  for (const e of events) {
    const old=by.get(e.t);
    if (!old||Date.parse(e.at)>Date.parse(old.at)) by.set(e.t,e);
  }
  return [...by.values()].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}

export function resultSample(rows:readonly ListItem[]){
  const measured=rows.filter(r=>finite(r.sx));
  const ahead=measured.filter(r=>r.sx!>0).length;
  const gaps=measured.map(r=>r.sx!).sort((a,b)=>a-b);
  const mid=Math.floor(gaps.length/2);
  return {ahead,n:measured.length,unknown:rows.length-measured.length,
    median:gaps.length?(gaps.length%2?gaps[mid]:(gaps[mid-1]+gaps[mid])/2):null};
}
