import type {GbChange,GbRow} from './types';

type Range=[number,number];
type Growth={range:Range; approximate:boolean; method:'annual'|'stated'|'calculated'; constant:boolean};
const good=(v:Range)=>v.every(n=>Number.isFinite(n))&&v[1]>=v[0];
const digits=String.raw`(-?\d+(?:\.\d+)?)\s*%?\s*(?:to|[-–—])\s*(-?\d+(?:\.\d+)?)\s*%`;
const from=(m:RegExpMatchArray|undefined|null):Range|null=>{
  if(!m)return null;
  const r:Range=[Number(m[1]),Number(m[2])];
  return good(r)?r:null;
};

// A YoY rate may be given alongside an absolute target. Only accept the
// revised number when the sentence or a labelled table identifies it.
export function statedSalesRange(c:GbChange):Range|null {
  if(c.review||c.m!=='REVENUE'||c.pct||!c.b||!c.quote||!/^FY\d{2}$/.test(c.per))return null;
  const s=c.quote.replace(/(\d),(?=\d{3}\b)/g,'$1').replace(/\s+/g,' ');
  if(/\b(?:CAGR|acqui\w*|merger|if|at least|approximately|around|could|segment)\b|\?/i.test(s))return null;
  const table=s.match(new RegExp(String.raw`\bRevenue\s*\([^)]{1,40}YoY growth\)\s*\(${digits}\s+YoY growth\)`,'i'));
  if(table&&s.includes(c.per+' revised guidance')&&s.includes(c.a.join('-')+' Revenue'))return from(table);
  // A "growth of" after an old/new pair qualifies only with explicit
  // annual wording and both reported ranges in this revenue clause.
  const text=s.split(/(?<=[.!?])\s+/).filter(x=>/\b(?:revenue|sales)\b/i.test(x)
    && !/\b(?:PAT|EBITDA?|profit|volume|margin|exports?|EPS|domestic|orders?)\b/i.test(x));
  if(text.length!==1)return null;
  const parts=text[0].split(/\b(?:which is |representing |implying |implies )(?:a )?growth of\s+/i);
  if(parts.length!==2||!/(?:raising|raised|revised|increasing|increased)\b/i.test(parts[0]))return null;
  const figures=(parts[0].match(/\b\d+(?:\.\d+)?\b/g)??[]).map(Number);
  if(figures.join(',')!==[...c.a,...c.b].join(',')&&figures.join(',')!==[...c.b,...c.a].join(','))return null;
  return from(parts[1].match(new RegExp('^'+digits+String.raw`\s+(?:over the year|year[- ]on[- ]year|YoY)\b`,'i')));
}

export function growthEvidence(r:GbRow):Growth|null {
  const c=r.ch[r.head],n=r.research?.growth;
  if(!c||c.review||!good(c.a)||r.k==='UNSURE')return null;
  const constant=c.basis==='CONSTANT_CURRENCY';
  if(c.pct){
    const annual=['REVENUE_GROWTH','ORGANIC_GROWTH'].includes(c.m)&&/^FY\d{2}$/.test(c.per)&&
      /\bgrowth\b/i.test(c.quote||'')&&!/\b(?:QoQ|quarter[- ]on[- ]quarter|CAGR|exit rate|multi[- ]year|annualised|annualized|if|at least|up to)\b|\?/i.test(c.quote||'');
    if((annual||c.yoy)&&c.m!=='OP_MARGIN'&&c.m!=='CAPACITY_UTIL'){
      const approximate=!!c.quote&&new RegExp(String.raw`(?:\b(?:around|about|approximately|roughly)\s+|[~≈]\s*)`+String(c.a[0]).replace('.','\\.')+String.raw`(?:\.0+)?\s*%`,'i').test(c.quote);
      return {range:c.a,approximate,method:c.yoy?'stated':'annual',constant};
    }
  }else{
    const disclosed=statedSalesRange(c);
    if(disclosed)return {range:disclosed,approximate:false,method:'stated',constant};
  }
  return typeof n==='number'&&Number.isFinite(n)?{range:[n,n],approximate:false,method:c.pct?'stated':'calculated',constant}:null;
}
export function guidedRate(r:GbRow):number|null{
  const a=growthEvidence(r)?.range;
  return a?(a[0]+a[1])/2:null;
}
export function displayGrowth(r:GbRow):string{
  const g=growthEvidence(r);
  if(!g)return '—';
  const [a,b]=g.range,fmt=(n:number)=>String(Number(n.toFixed(2)));
  return (g.approximate?'≈':'')+fmt(a)+(a===b?'':'–'+fmt(b))+'%'+(g.constant?' CC':'');
}
