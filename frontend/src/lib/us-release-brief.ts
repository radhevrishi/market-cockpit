// Display-only US earnings releases. No statement here is a management
// answer, an analyst opinion or proof that a prior promise was delivered.
type Title='Growth'|'Profitability'|'Margins'|'Cash & debt'|'Growth drivers'|'Order book'|'Capacity'|'Risk'|'Outlook'|'Milestones';
type Point={title:Title; body:string; kind:'Reported'|'Outlook'|'Risk'};
export type ReleaseBrief={lead:string[];points:Point[]};
type Source={ticker:string;day:string;url:string};
type Pair=[number,number];

const format=(n:number)=>n.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
function dollars(n:number){
 const a=Math.abs(n);
 const value=a>=1e6?'$'+format(a/1e6)+' million':a>=1000?'$'+Math.round(a/1000).toLocaleString('en-US')+'k':'$'+a.toLocaleString('en-US');
 return n<0?'−'+value:value;
}
function change(pair:Pair){
 const [now,then]=pair;
 if(then<=0||now<0)return '';
 const pct=(now/then-1)*100;
 return ' ('+(pct>0?'+':'')+format(pct)+'% YoY)';
}
const number=/^(?:\((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?\)|-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)$/;
const statement=/^(?:(?:SELECTED|CONDENSED|CONSOLIDATED|COMBINED) +)*STATEMENTS? OF (?:OPERATIONS|INCOME|EARNINGS)(?: AND COMPREHENSIVE (?:INCOME|LOSS))?\s*$/im;

// EDGAR HTML tables are delivered as pipes or as stacked cells. Require
// complete rows with the same column count. Never treat a year-to-date,
// sequential quarter, adjusted measure or omitted excerpt as a YoY pair.
function quarterlyStatement(text:string):Point[]{
 const start=text.search(statement);
 if(start<0)return [];
 const section=text.slice(start,start+10000).split(/\[…\]|\[\.\.\.\]|\bBALANCE SHEETS?\b|\bSTATEMENTS? OF CASH FLOWS\b/i,1)[0];
 const cells=section.replace(/(\([\d,.]+)\s*\|\s*\)/g,'$1)').split(/[|\n]/).map(s=>s.trim()).filter(c=>c&&c!=='$');
 const first=cells.findIndex(c=>/^20\d\d$/.test(c));
 if(first<0||first>25)return [];
 const head=cells.slice(0,first).join(' ');
 if(!/\b(?:three months|quarter) ended\b/i.test(head)||/\b(?:nine months|six months|year) ended.*(?:three months|quarter) ended|non.gaap|pro forma|euros|in billions|CAD|CNY|EUR|GBP/i.test(head))return [];
 if(/\b(?:Canadian|Australian|Singapore) dollars|€|£/i.test(section.slice(0,800)))return [];
 const dates=head.match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}\b/gi);
 if(!dates||new Set(dates.map(x=>x.toLowerCase())).size!==1)return [];
 const year=Number(cells[first]);
 if(year!==Number(cells[first+1])+1)return [];
 const width=cells[first+2]===cells[first]&&cells[first+3]===cells[first+1]?4:2;
 if(/^20\d\d$/.test(cells[first+width]))return [];
 const values=cells.slice(first+width);
 function row(label:RegExp):Pair|undefined {
  const pos=values.findIndex(v=>label.test(v));
  if(pos<0)return;
  const raw=values.slice(pos+1,pos+1+width);
  if(raw.length!==width||raw.some(x=>!number.test(x))||number.test(values[pos+1+width]||''))return;
  const nums=raw.slice(0,2).map(x=>Number(x.replace(/,/g,'').replace('(','-').replace(')','')));
  return nums.every(Number.isFinite)?[nums[0],nums[1]]:undefined;
 }
 const sales=row(/^(?:(?:total|net) )?(?:revenues?|sales)(?:, net)?$/i);
 if(!sales||sales.some(n=>n<=0))return [];
 const scale=/in thousands/i.test(head)?1000:/in millions/i.test(head)?1000000:
  /\$/.test(section.slice(0,900))&&Math.min(...sales)>=1e6?1:0;
 if(!scale)return [];
 const amount=(p:Pair)=>dollars(p[0]*scale)+' vs '+dollars(p[1]*scale);
 const points:Point[]=[{title:'Growth',kind:'Reported',body:'Quarter ended '+dates[0]+', '+year+' · Revenue '+amount(sales)+change(sales)+'.'}];
 const net=row(/^net (?:income|profit|earnings|loss)(?: \((?:income|loss)\))?$/i);
 if(net){
  const eps=row(/^(?:net (?:income|loss)|earnings) per share[^|\n]{0,100}\bdiluted$/i);
  const title=net.every(n=>n<0)?'Net loss ':net.every(n=>n>=0)?'Net income ':'Net result ';
  const figures=net.every(n=>n<0)?amount([-net[0],-net[1]]):amount(net);
  const diluted=eps?' Diluted EPS '+dollars(eps[0])+' vs '+dollars(eps[1])+'.':'';
  points.push({title:'Profitability',kind:'Reported',body:title+figures+change(net)+'.'+diluted});
 }
 const op=row(/^(?:(?:income|loss) from operations|operating (?:income|loss|profit))$/i);
 const profit=op??row(/^gross (?:profit|margin)$/i);
 if(profit){
  const now=100*profit[0]/sales[0],then=100*profit[1]/sales[1];
  points.push({title:'Margins',kind:'Reported',body:(op?'Operating':'Gross')+' margin '+format(now)+'% vs '+format(then)+'% ('+(now>then?'+':'')+format(now-then)+' pp YoY), calculated from '+(op?'operating result':'gross profit')+' of '+amount(profit)+' and revenue.'});
 }
 return points;
}

const future=/\b(?:expects?|expected|guidance|forecasts?|outlook|anticipates?|plans?|projects?|targets?|will|would|could|intends?|proposed|potential)\b/i;
const sales=/\b(?:revenues?|sales)\b/i;
const metric=/\$\s*\d|\d\s*%|\d\s*(?:bps|basis points|million|billion)\b/i;
function extracts(text:string){
 const prose=text.split(/^\s*(?:safe harbor|forward[- ]looking statements|conference call (?:details|information)|about the company|\[financial tables follow\])\b/im,1)[0];
 const heading=prose.split(statement,1)[0].replace(/^\s*((?:FY ?|Fiscal )?(?:20\d\d )?(?:Financial |Business )?(?:Outlook|Guidance))\s*:?\s*\n(?=\s*[●•·–—|*-]*\s*(?:total |net )?(?:revenue|sales|EPS|earnings)\b)/gim,'$1 · ');
 const entries=heading.split(/\n+|(?<=[.!?])\s+(?=[A-Z“])/).map(line=>line
    .replace(/^[\s●•·–—|*-]+|[\s–—|]+$/g,'').replace(/\s*®/g,'').replace(/\s+%/g,'%').replace(/\s+/g,' '))
  .filter(line=>line.length>=25&&line.length<=300&&!line.includes('|')&&!/\[…\]|\.{3}|\?|\b(?:non.gaap reconciliation|forward.looking|webcast|dial.in|call registration|conference call|safe harbor|risk factors|actual results may|securities and exchange commission|disclaimer)\b/i.test(line));
 const points=quarterlyStatement(text);
 function add(title:Title,kind:Point['kind'],match:(x:string)=>boolean,preferred?:(x:string)=>boolean){
  if(points.some(p=>p.title===title))return;
  const candidates=entries.filter(x=>match(x)&&!points.some(p=>p.body===x));
  const body=(preferred&&candidates.find(preferred))||candidates[0];
  if(body)points.push({title,kind,body});
 }
 const reported=(s:string)=>metric.test(s)&&!future.test(s)&&!/(?:\bmay (?!\d)|\bcould\b|\bif\b|\bassum(?:e|es|ing)\b)/i.test(s);
 add('Growth','Reported',s=>reported(s)&&sales.test(s)&&!/revenue retention|revenue per|cost of revenue|expenses|segment/i.test(s),s=>/\b(?:net|total) (?:sales|revenue)\b/i.test(s)&&/compared|year.over.year/i.test(s));
 add('Profitability','Reported',s=>reported(s)&&/\b(?:net (?:profit|loss|income)|earnings per share|diluted EPS|operating (?:income|loss)|EBITDA)\b/i.test(s),s=>/net (?:profit|loss|income)/i.test(s)&&!/non.gaap|adjusted/i.test(s));
 add('Margins','Reported',s=>reported(s)&&/\b(?:gross|operating|profit|ebitda) (?:profit )?margin\b/i.test(s)&&/%/.test(s));
 // A numerical EPS table may sit immediately below an otherwise
 // non-numerical annual guidance statement.
 const epsGuide=prose.match(/(?:^|\n)(Fiscal (?:20\d\d) Guidance):\s*\n([^\n]{1,250}?reaffirming[^.\n]{1,250}\.)[^\n]*\nEarnings Per Share\n(GAAP earnings per diluted [^\n|]{0,80})\s*\|\s*(\$[\d.]+ to \$[\d.]+ per share)\nAdjusted earnings per share\s*\|\s*(\$[\d.]+ to \$[\d.]+)/i);
 if(epsGuide)points.push({title:'Outlook',kind:'Outlook',body:epsGuide[1]+' reaffirmed. '+epsGuide[3].trim()+' '+epsGuide[4]+'. Adjusted EPS '+epsGuide[5]+'.'});
 add('Outlook','Outlook',s=>future.test(s)&&metric.test(s)&&/\b(?:sales|revenues?|earnings|eps|EBITDA|profit|margin)\b/i.test(s),s=>sales.test(s)&&/prior guidance|previously|raised|updated|lowered/i.test(s));
 add('Cash & debt','Reported',s=>reported(s)&&/\b(?:cash|liquidity|debt|borrowings|leverage)\b/i.test(s),s=>/\bcash (?:and|equivalents)|no debt/i.test(s));
 add('Growth drivers','Reported',s=>!future.test(s)&&!/trial|investigational|pipeline|phase [123]/i.test(s)&&
   /\b(?:prescribers?|new customers?|patients|active users|subscribers|organic (?:sales|revenue)|units (?:shipped|sold)|shipments|agreements?|volume growth)\b/i.test(s)&&
   (/\d[\d,.]*\s*(?:%|prescribers?|customers?|patients|users|subscribers|units)/i.test(s)||/\b(?:signed|announced|launched)\b/i.test(s)));
 add('Order book','Reported',s=>reported(s)&&/\b(?:backlog|order book|bookings|new orders)\b/i.test(s));
 add('Capacity','Reported',s=>!future.test(s)&&/\b(?:production|manufacturing|installed|plant) capacity\b/i.test(s)&&/\d[\d,.]*\s*(?:%|units|tons?|tonnes|GW|MW|vehicles|bbl|million|billion)/i.test(s));
 add('Risk','Risk',s=>!future.test(s)&&!/\b(?:no|without|resolved|avoided|never)\b/i.test(s)&&/\b(?:delay(?:ed|s)?|headwinds?|margin pressure|impairment (?:charge|of)|lost contract|supply disruption)\b/i.test(s));
 add('Milestones','Outlook',s=>future.test(s)&&/\b(?:phase [123]|launch|regulatory approval|trial data|commercial production)\b/i.test(s)&&/20\d\d/.test(s));
 return points;
}

export function usReleaseBrief(text:string|undefined,source?:Source):ReleaseBrief|undefined {
 const points=extracts((text??'').slice(0,200000).replace(/\r/g,''));
 const archived=source&&releaseArchive.find(d=>d.ticker===source.ticker&&d.day===source.day&&d.url===source.url);
 if(archived&&points.length<archived.brief.points.length)return {points:archived.brief.points,lead:archived.brief.points.slice(0,2).map(p=>p.body)};
 if(!points.length)return;
 return {lead:points.slice(0,2).map(p=>p.body),points};
}
// Compact snapshots for older exhibits whose original text may have
// expired. Same parser and exact filing identities as new documents.
const releaseArchive:(Source&{textSha256:string;brief:Pick<ReleaseBrief,'points'>})[]=[
 {"ticker":"KNSA","day":"2026-10-27","url":"https://www.sec.gov/Archives/edgar/data/1730430/000173043026000037/knsa-ex99d1.htm","textSha256":"f5bdc746139828a1408b7eee4e24807094618008d8da99d4051060a8e4c0c230","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 30, 2026 · Revenue $286.0 million vs $180.9 million (+58.1% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net income $47.3 million vs $18.4 million (+156.8% YoY). Diluted EPS $0.56 vs $0.23."},
    {"title":"Margins","kind":"Reported","body":"Operating margin 19.0% vs 13.3% (+5.7 pp YoY), calculated from operating result of $54.2 million vs $24.0 million and revenue."},
    {"title":"Outlook","kind":"Outlook","body":"Kiniksa expects 2026 ARCALYST net product revenue of between $1.045 billion and $1.050 billion, compared to prior guidance of between $980 million and $995 million."},
    {"title":"Cash & debt","kind":"Reported","body":"As of September 30, 2026, Kiniksa had $568.8 million of cash, cash equivalents, and short-term investments and no debt."},
    {"title":"Growth drivers","kind":"Reported","body":"As of the end of the third quarter of 2026, approximately 23% of the 14,000 annual multiple-recurrence patients were actively on ARCALYST treatment."},
    {"title":"Milestones","kind":"Outlook","body":"KPL-387 pivotal Phase 3 data expected in 2H 2027"}]}},
 {"ticker":"BRC","day":"2026-12-08","url":"https://www.sec.gov/Archives/edgar/data/746598/000074659826000060/exhibit991pressrelease1031.htm","textSha256":"5be0cfc936b1f0ed48c7d6c3683350891f79af2f37132f589768791825cc189f","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended October 31, 2026 · Revenue $726.4 million vs $405.3 million (+79.2% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net income $59.0 million vs $53.9 million (+9.3% YoY)."},
    {"title":"Margins","kind":"Reported","body":"Operating margin 7.7% vs 16.8% (-9.0 pp YoY), calculated from operating result of $56.1 million vs $68.0 million and revenue."},
    {"title":"Outlook","kind":"Outlook","body":"Fiscal 2027 Guidance reaffirmed. GAAP earnings per diluted Class A Nonvoting Common Share $3.56 to $4.01 per share. Adjusted EPS $6.25 to $6.75."},
    {"title":"Cash & debt","kind":"Reported","body":"Our net debt was $1.1 billion at October 31, 2026."},
    {"title":"Growth drivers","kind":"Reported","body":"Revenue increased 79% to $726.4 million, driven by the IPS acquisition and 9% organic sales growth"}]}},
 {"ticker":"INUV","day":"2026-11-13","url":"https://www.sec.gov/Archives/edgar/data/829323/000165495426009773/inuvo_ex991.htm","textSha256":"a6ac3b684b716e6d8eb20d6bc81f9c1d12028632c3b7ca5c20400157969447d6","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 30, 2026 · Revenue $6.8 million vs $22.6 million (-69.9% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net loss $5.0 million vs $1.7 million."},
    {"title":"Margins","kind":"Reported","body":"Operating margin -70.6% vs -7.4% (-63.2 pp YoY), calculated from operating result of −$4.8 million vs −$1.7 million and revenue."},
    {"title":"Cash & debt","kind":"Reported","body":"As of September 30, 2026, the Company had $1.0 million in cash and cash equivalents and $6.2 million in restricted cash."},
    {"title":"Risk","kind":"Risk","body":"Third quarter 2026 operating expenses were $7.8 million and included a $2.4 million non-cash charge related to the impairment of certain intangible and long-lived assets related to Legacy Search."}]}},
 {"ticker":"OPRX","day":"2026-11-13","url":"https://www.sec.gov/Archives/edgar/data/1448431/000144843126000022/oprxq32026earningsrelease.htm","textSha256":"01c89fe64320be49eb1a27deb23055bbae58a711e35dde07bd19a98ba8d39cab","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 30, 2026 · Revenue $21.6 million vs $26.1 million (-17.1% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net income $1.2 million vs $779k (+53.4% YoY)."},
    {"title":"Margins","kind":"Reported","body":"Operating margin 12.4% vs 7.9% (+4.4 pp YoY), calculated from operating result of $2.7 million vs $2.1 million and revenue."},
    {"title":"Outlook","kind":"Outlook","body":"2026 revenue guidance updated to $87-$93 million; adjusted EBITDA guidance unchanged at $21-$25 million"},
    {"title":"Cash & debt","kind":"Reported","body":"Operating cash flow was $12.9 million for the nine months ended September 30, 2026 and the Company had cash and cash equivalents of $22.3 million as of September 30, 2026 compared to $23.4 million as of December 31, 2025."}]}},
 {"ticker":"PXLW","day":"2026-11-12","url":"https://www.sec.gov/Archives/edgar/data/1040161/000104016126000046/pxlw_q3x26xearningsrelease.htm","textSha256":"b20f409aaaa8495fa0d1c213448e9471f5143a85df2c22a584a855d54d4049c8","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 30, 2026 · Revenue $378k vs $241k (+56.8% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net loss $2.8 million vs $4.6 million."},
    {"title":"Margins","kind":"Reported","body":"Operating margin -908.7% vs -1,085.9% (+177.2 pp YoY), calculated from operating result of −$3.4 million vs −$2.6 million and revenue."},
    {"title":"Cash & debt","kind":"Reported","body":"Ended the third quarter with cash, cash equivalents and short-term marketable securities of approximately $50 million"},
    {"title":"Growth drivers","kind":"Reported","body":"Announced multi-year device certification agreement with Meta to bring TrueCut Motion cinematic content to Meta’s VR Devices, including the upcoming Meta VR Glasses"}]}},
];
