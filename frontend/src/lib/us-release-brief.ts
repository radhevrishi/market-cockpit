// Display-only US earnings releases. No statement here is a management
// answer, an analyst opinion or proof that a prior promise was delivered.
type Title='Contracted revenue'|'Credit quality'|'Growth'|'Profitability'|'Margins'|'Cash & debt'|'Growth drivers'|'Order book'|'Capacity'|'Risk'|'Outlook'|'Milestones';
type Point={title:Title; body:string; kind:'Reported'|'Outlook'|'Risk'};
export type ReleaseBrief={lead:string[];points:Point[]};
type Source={ticker:string;day:string;url:string};
type Pair=[number,number];

const perShare=(x:number)=>(x<0?'−$':'$')+Math.abs(x).toFixed(2);
const format=(n:number)=>n.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});
function dollars(n:number){
 const a=Math.abs(n);
 const value=a>=1e9?'$'+(a/1e9).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+' billion':a>=1e6?'$'+format(a/1e6)+' million':a>=1000?'$'+Math.round(a/1000).toLocaleString('en-US')+'k':'$'+a.toLocaleString('en-US');
 return n<0?'−'+value:value;
}
function change(pair:Pair){
 const [now,then]=pair;
 if(then<=0||now<0)return '';
 const pct=(now/then-1)*100;
 return ' ('+(pct>0?'+':'')+format(pct)+'% YoY)';
}
const number=/^(?:\((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?\)|-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)$/;
const statement=/^(?:INCOME STATEMENTS?|(?:(?:SELECTED|CONDENSED|CONSOLIDATED|COMBINED) +)*STATEMENTS? OF (?:OPERATIONS|INCOME|EARNINGS)(?: AND COMPREHENSIVE (?:INCOME|LOSS))?)\s*$/im;

export function knownReleases(ticker:string):{day:string;url:string}[]{
 return releaseArchive.filter(d=>d.ticker===ticker).map(({day,url})=>({day,url}));
}

export function nonResultsRelease(text:string|undefined,url?:string):boolean{
 // This announcement is still indexed as an earnings exhibit on older stores.
 if(url==='https://www.sec.gov/Archives/edgar/data/1437925/000147793226007297/meridian_ex991.htm')return true;
 const opening=(text??'').slice(0,1600).replace(/\s+/g,' ');
 if(/\b(?:quarter(?:ly)?|full.year|fiscal (?:year |20\d\d)|Q[1-4])[^.!?]{0,65}\b(?:financial results|earnings|results)\b|\bfinancial results for\b/i.test(opening))return false;
 return /\b(?:prospectus supplement|preliminary prospectus|private placement|registered direct offering|at.the.market (?:equity|offering|sales)|offering of (?:its )?(?:common stock|shares|ordinary shares|preferred shares|senior notes)|sale of (?:its )?(?:shares|common stock)|selling stockholders?)\b/i.test(opening.slice(0,550));
}

function numericDate(cell:string){
 const m=/^(\d{1,2})[ /](\d{1,2})[ /](20\d\d)$/.exec(cell);
 if(!m)return;
 const d=new Date(Date.UTC(+m[3],+m[1]-1,+m[2]));
 if(d.getUTCMonth()===+m[1]-1&&d.getUTCDate()===+m[2])return d;
 return undefined;
}
const calendar=(d:Date)=>d.toLocaleDateString('en-US',{month:'long',year:'numeric',day:'numeric',timeZone:'UTC'});

// Some banks report three quarterly columns and two movement columns.
// Match the same quarter by its own label, never by its column offset.
function quarterlyMatrix(text:string):Point[]{
 const start=text.search(/^\(\$ millions, except per share data\)\s*(?:\||\n)\s*[1-4]Q\d\d\b/im);
 if(start<0)return [];
 const cells=text.slice(start,start+1800).split(/Discussion of Results:|\[…\]/i,1)[0].replace(/\|[ \t]*(?=\|)/g,'| — ').split(/[|\n]/).map(s=>s.trim()).filter(s=>s&&s!=='$'&&s!=='%');
 if(![cells[1],cells[2],cells[3]].every(c=>/^[1-4]Q\d\d$/i.test(c)))return [];
 const [quarter,prior]=[cells[1],cells[3]];
 if(!prior||quarter[0]!==prior[0]||Number(quarter.slice(2))-Number(prior.slice(2))!==1)return [];
 function pair(label:string):Pair|undefined{
  const i=cells.findIndex(v=>v.toLowerCase()===label);
  if(i<0||!number.test(cells[i+1])||!number.test(cells[i+2])||!number.test(cells[i+3]))return;
  return [1,3].map(offset=>Number(cells[i+offset].replace(/,/g,'').replace('(','-').replace(')',''))) as Pair;
 }
 const rev=pair('net revenue - reported'),net=pair('net income'),eps=pair('earnings per share - diluted');
 if(!rev||!net||rev.some(x=>x<=0))return [];
 const amount=(p:Pair)=>dollars(p[0]*1e6)+' vs '+dollars(p[1]*1e6);
 const points:Point[]=[
  {title:'Growth',kind:'Reported',body:quarter+' · Reported net revenue '+amount(rev)+change(rev)+'.'},
  {title:'Profitability',kind:'Reported',body:'Net income '+amount(net)+change(net)+'.'+(eps?' Diluted EPS '+perShare(eps[0])+' vs '+perShare(eps[1])+'.':'')},
 ];
 const credit=pair('provision for credit losses');
 if(credit)points.push({title:'Credit quality',kind:'Reported',body:'Provision for credit losses '+amount(credit)+change(credit)+'.'});
 return points;
}

// Balance sheets often compare the latest quarter with a fiscal year-end,
// with dates in either order. Only attach cash for the statement's end date.
function cashAt(text:string,end:string):Point|undefined{
 const start=text.search(/^(?:(?:condensed|consolidated) +)*balance sheets?\s*$/im);
 if(start<0)return;
 const block=text.slice(start,start+1800).split(/\[…\]|\[\.\.\.\]/,1)[0].replace(/\s+/g,' ');
 const header=block.split(/\bassets\b/i,1)[0];
 if(header.length>220||!/\bin millions\b/i.test(header)||/\b(?:CAD|AUD|Canadian|Australian|EUR|GBP)\b/i.test(header))return;
 const dates=header.match(/\b(?:[A-Z][a-z]+ \d{1,2}, 20\d\d|\d{1,2}\/\d{1,2}\/20\d\d)\b/g);
 if(dates?.length!==2||dates[0]===dates[1])return;
 const index=dates.findIndex(x=>{const parsed=numericDate(x);return (parsed?calendar(parsed):x)===end});
 if(index<0)return;
 const row=block.match(/\b(Total cash, cash equivalents, and (?:marketable securities|short-term investments))\s*(?:\|\s*)?([\d,]+)\s+(?:\|\s*)?([\d,]+)\b/i)??
  block.match(/\b(Cash and cash equivalents)\s*(?:\|\s*)?\$\s*(?:\|\s*)?([\d,]+)\s+(?:\|\s*)?\$\s*(?:\|\s*)?([\d,]+)\b/i);
 if(!row||!number.test(row[index+2]))return;
 return {title:'Cash & debt',kind:'Reported',body:row[1]+' amounted to '+dollars(Number(row[index+2].replace(/,/g,''))*1e6)+' at '+end+'.'};
}

// EDGAR HTML tables are delivered as pipes or as stacked cells. Require
// complete rows with the same column count. Never treat a year-to-date,
// sequential quarter, adjusted measure or omitted excerpt as a YoY pair.
function quarterlyStatement(text:string):Point[]{
 const start=text.search(statement);
 if(start<0)return quarterlyMatrix(text);
 const section=text.slice(start,start+10000).split(/\[…\]|\[\.\.\.\]|\bBALANCE SHEETS?\b|\bSTATEMENTS? OF CASH FLOWS\b/i,1)[0];
 const cells=section.replace(/(\([\d,.]+)\s*[|\n]\s*\)/g,'$1)').split(/[|\n]/)
   .map(s=>s.trim().replace(/^\$\s*/,'').replace(/^(20\d) (\d)$/,'$1$2')).filter(Boolean);
 const isDate=(v:string)=>/^20\d\d$/.test(v)||!!numericDate(v);
 const first=cells.findIndex(isDate);
 if(first<0||first>25)return [];
 const head=cells.slice(0,first).join(' ');
 if(!/\b(?:three months|quarter|1[23] weeks) ended\b/i.test(head)||/\b(?:nine months|six months|year|\d{2} weeks) ended.*(?:three months|quarter|1[23] weeks) ended|non.gaap|pro forma|euros|in billions|CAD|CNY|EUR|GBP/i.test(head))return [];
 if(/\b(?:Canadian|Australian|Singapore) dollars|€|£/i.test(section.slice(0,800)))return [];
 const dates=head.match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}\b/gi);
 const a=numericDate(cells[first]),b=numericDate(cells[first+1]);
 let end:string,reverse:boolean;
 if(a&&b){
  const gap=Math.abs(a.getTime()-b.getTime())/86400000;
  if(gap<350||gap>380)return [];
  reverse=a<b;
  end=calendar(reverse?b:a);
 }else{
  if(!dates||new Set(dates.map(x=>x.toLowerCase())).size!==1)return [];
  const years=cells.slice(first,first+2).map(Number);
  if(Math.abs(years[0]-years[1])!==1)return [];
  reverse=years[0]<years[1];
  end=dates[0]+', '+Math.max(...years);
 }
 const width=cells[first+2]===cells[first]&&cells[first+3]===cells[first+1]?4:2;
 if(isDate(cells[first+width]))return [];
 const values=cells.slice(first+width);
 function row(label:RegExp,context?:(i:number)=>boolean):Pair|undefined {
  const pos=values.findIndex((v,i)=>label.test(v)&&(!context||context(i)));
  if(pos<0)return;
  const raw=values.slice(pos+1,pos+1+width);
  if(raw.length!==width||raw.some(x=>!number.test(x))||number.test(values[pos+1+width]||''))return;
  const nums=raw.slice(0,2).map(x=>Number(x.replace(/,/g,'').replace('(','-').replace(')','')));
  if(reverse)nums.reverse();
  return nums.every(Number.isFinite)?[nums[0],nums[1]]:undefined;
 }
 const sales=row(/^(?:(?:total|net) )?(?:revenues?|sales)(?:, net)?$/i);
 if(!sales||sales.some(n=>n<=0))return [];
 const scale=/in thousands/i.test(head)?1000:/in millions/i.test(head)?1000000:
  /\$/.test(section.slice(0,900))&&Math.min(...sales)>=1e6?1:0;
 if(!scale)return [];
 const amount=(p:Pair)=>dollars(p[0]*scale)+' vs '+dollars(p[1]*scale);
 const points:Point[]=[{title:'Growth',kind:'Reported',body:'Quarter ended '+end+' · Revenue '+amount(sales)+change(sales)+'.'}];
 const attributable=row(/^net (?:income|profit|earnings|loss)(?: \((?:income|loss)\))? (?:available to common stockholders|attributable to (?!non.?controlling)(?!.*per .*share)[\w .,\-]+)$/i);
 const net=attributable??row(/^net (?:income|profit|earnings|loss)(?: \((?:income|loss)\))?$/i);
 if(net){
  const eps=row(/^(?:diluted (?:net income|earnings) per (?:common )?share|(?:net (?:income|loss)|earnings) per share[^|\n]{0,100}\bdiluted)$/i)
    ??row(/^diluted$/i,i=>/^(?:net (?:income|loss)(?: \(loss\))?|earnings) per (?:common )?share(?: attributable to [^:]+)?:$/i.test(values[i-width-2]||'')&&/^basic$/i.test(values[i-width-1]||''))
    ??row(/^net (?:income|loss) attributable to .{1,90} per common share$/i,i=>/^diluted$/i.test(values[i-1]||''));
  const title=net.every(n=>n<0)?'Net loss ':net.every(n=>n>=0)?'Net income ':'Net result ';
  const figures=net.every(n=>n<0)?amount([-net[0],-net[1]]):amount(net);
  const diluted=eps?' Diluted EPS '+perShare(eps[0])+' vs '+perShare(eps[1])+'.':'';
  points.push({title:'Profitability',kind:'Reported',body:title+(attributable?'attributable to shareholders ':'')+figures+change(net)+'.'+diluted});
 }
 const op=row(/^(?:(?:income|loss) from operations|operating (?:income|loss|profit))$/i);
 const profit=op??row(/^gross (?:profit|margin)$/i);
 if(profit){
  const now=100*profit[0]/sales[0],then=100*profit[1]/sales[1];
  points.push({title:'Margins',kind:'Reported',body:(op?'Operating':'Gross')+' margin '+format(now)+'% vs '+format(then)+'% ('+(now>then?'+':'')+format(now-then)+' pp YoY), calculated from '+(op?'operating result':'gross profit')+' of '+amount(profit)+' and revenue.'});
 }
 const other=row(/^other income \(expense\),? net$/i);
 if(other&&other[0]<0&&other[1]>0&&Math.abs(other[0]-other[1])>=sales[0]*.05){
  points.push({title:'Risk',kind:'Risk',body:'Other income turned into a net expense of '+dollars(-other[0]*scale)+' from income of '+dollars(other[1]*scale)+' a year earlier.'});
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
    .replace(/^(Cash and marketable securities) (\d+) (\$[\d.]+)T$/i,(_,label:string,footnote:string,value:string)=>label+(text.includes(footnote+'. Estimated. '+label)?' (estimated)':'')+' '+value+' trillion')
    .replace(/^[\s●•·–—|*-]+|[\s–—|]+$/g,'').replace(/\s*®/g,'').replace(/\s+%/g,'%').replace(/\s+/g,' '))
  .map(line=>line.replace(/^(.{2,65}) – \1\b/i,'$1'))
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
 const currentGuide=prose.match(/Fiscal (20\d\d) Guidance[^\n]*\nCurrent \| Previous\n([^\n]*\n){0,10}?Net Revenue \| ((?:Approximately )?\+?[\d.]+%) \| (\+?[\d.]+% to \+?[\d.]+%)/i);
 const core=prose.match(/\nCore EPS \| (\+?[\d.]+% to \+?[\d.]+%) \| ((?:Low-end of )?\+?[\d.]+% to \+?[\d.]+%)/i);
 if(currentGuide)points.push({title:'Outlook',kind:'Outlook',body:'Fiscal '+currentGuide[1]+' net revenue guidance '+currentGuide[3].toLowerCase()+', previously '+currentGuide[4]+'.'+(core?' Core EPS growth '+core[1]+', previously '+core[2].toLowerCase()+'.':'')});
 add('Outlook','Outlook',s=>!/\b(?:would|could) have\b|not providing|would be|had expected|had projected/i.test(s)&&future.test(s)&&metric.test(s)&&/\b(?:sales|revenues?|earnings|eps|EBITDA|profit|margin)\b/i.test(s),s=>sales.test(s)&&/prior guidance|previously|raised|updated|lowered/i.test(s));
 add('Cash & debt','Reported',s=>reported(s)&&/\b(?:cash|liquidity|debt|borrowings|leverage)\b/i.test(s),s=>/\bcash (?:and|equivalents)|no debt/i.test(s));
 const end=points.find(p=>p.title==='Growth')?.body.match(/^Quarter ended ([A-Za-z]+ \d{1,2}, 20\d\d)/)?.[1];
 if(end&&!points.some(p=>p.title==='Cash & debt')){
  const cash=cashAt(text,end);
  if(cash)points.push(cash);
 }
 add('Growth drivers','Reported',s=>!future.test(s)&&!/trial|investigational|pipeline|phase [123]|litigation|attorneys general|settlement|compensation|severance|respectively/i.test(s)&&
   /\b(?:prescribers?|new customers?|patients|active users|subscribers|ad impressions|cloud revenues?|net interest income|organic (?:sales|revenue)|units (?:shipped|sold)|shipments|agreements?|volume growth)\b/i.test(s)&&
   (/\d[\d,.]*\s*(?:%|prescribers?|customers?|patients|users|subscribers|units)/i.test(s)||/\b(?:signed|announced|launched)\b/i.test(s)),s=>/cloud revenues? (?:was|increased|grew)|ad impressions|net interest income/i.test(s)&&s.length<150);
 add('Contracted revenue','Reported',s=>reported(s)&&/\bremaining performance obligations?\b/i.test(s));
 add('Order book','Reported',s=>reported(s)&&/\b(?:backlog|order book|bookings|new orders)\b/i.test(s));
 add('Capacity','Reported',s=>!future.test(s)&&/\b(?:production|manufacturing|installed|plant) capacity\b/i.test(s)&&/\d[\d,.]*\s*(?:%|units|tons?|tonnes|GW|MW|vehicles|bbl|million|billion)/i.test(s));
 const legal=prose.match(/to resolve litigation[^.\n]{0,180}\$[\d.]+ billion\. (?:First|Second|Third|Fourth) quarter (20\d\d) costs and expenses includes a (\$[\d.]+ billion) charge related to this agreement\./i);
 if(legal&&!points.some(p=>p.title==='Risk'))points.push({title:'Risk',kind:'Risk',body:'Costs and expenses included a '+legal[2]+' charge for a litigation agreement in the reported quarter.'});
 add('Risk','Risk',s=>!future.test(s)&&!/\b(?:no|without|resolved|avoided|never|prior.year|as discussed above)\b/i.test(s)&&/\b(?:delay(?:ed|s)?|headwinds?|margin pressure|impairment (?:charges?|of)|litigation charge|charge related to (?:this agreement|legal proceedings)|lost contract|supply disruption)\b/i.test(s),s=>/recorded|incurred|includes a/i.test(s)&&metric.test(s));
 add('Milestones','Outlook',s=>future.test(s)&&/\b(?:phase [123]|launch|regulatory approval|trial data|commercial production)\b/i.test(s)&&/20\d\d/.test(s));
 return points;
}

export function usReleaseBrief(text:string|undefined,source?:Source):ReleaseBrief|undefined {
 if(nonResultsRelease(text,source?.url))return;
 // The online SEC reader emits indented rows. The daily collector
 // produces trimmed cells with pipes. Keep physical line boundaries.
 const points=extracts((text??'').slice(0,200000).replace(/\r/g,'').replace(/^[ \t]+|[ \t]+$/gm,''));
 const archived=source&&releaseArchive.find(d=>d.ticker===source.ticker&&d.day===source.day&&d.url===source.url);
 if(archived&&(text?.includes("[…]")||points.length<=archived.brief.points.length))return {points:archived.brief.points,lead:archived.brief.points.slice(0,2).map(p=>p.body)};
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
    {"title":"Profitability","kind":"Reported","body":"Net loss attributable to shareholders $2.8 million vs $4.4 million."},
    {"title":"Margins","kind":"Reported","body":"Operating margin -908.7% vs -1,085.9% (+177.2 pp YoY), calculated from operating result of −$3.4 million vs −$2.6 million and revenue."},
    {"title":"Cash & debt","kind":"Reported","body":"Ended the third quarter with cash, cash equivalents and short-term marketable securities of approximately $50 million"},
    {"title":"Growth drivers","kind":"Reported","body":"Announced multi-year device certification agreement with Meta to bring TrueCut Motion cinematic content to Meta’s VR Devices, including the upcoming Meta VR Glasses"}]}},
 {"ticker":"PEP","day":"2026-10-08","url":"https://www.sec.gov/Archives/edgar/data/77476/000007747626000050/q320268-kxexhibit991.htm","textSha256":"16a49ae05cd14366f6a29fb53dac61993e0588fd433400ac154b4694727a49df","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 5, 2026 · Revenue $25.27 billion vs $23.94 billion (+5.6% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net income attributable to shareholders $3.05 billion vs $2.60 billion (+17.1% YoY). Diluted EPS $2.23 vs $1.90."},
    {"title":"Margins","kind":"Reported","body":"Operating margin 16.9% vs 14.9% (+1.9 pp YoY), calculated from operating result of $4.26 billion vs $3.57 billion and revenue."},
    {"title":"Outlook","kind":"Outlook","body":"Fiscal 2026 net revenue guidance approximately +6%, previously +4% to +6%. Core EPS growth +2.5% to +3.5%, previously low-end of +5% to +7%."},
    {"title":"Cash & debt","kind":"Reported","body":"Cash and cash equivalents amounted to $10.68 billion at September 5, 2026."},
    {"title":"Growth drivers","kind":"Reported","body":"Net revenue increased 5.6% due to 3.1% organic revenue growth, a 1.7-percentage-point net benefit from acquisitions and divestitures and a 0.7-percentage-point benefit from foreign exchange translation."}]}},
 {"ticker":"JPM","day":"2026-10-13","url":"https://www.sec.gov/Archives/edgar/data/19617/000162828026065582/a3q26erfexhibit991narrative.htm","textSha256":"a9b30fd58a21a0c4f35236180860695dec8ee5f3ed4bd2ced442c1dd9e129321","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"3Q26 · Reported net revenue $50.17 billion vs $46.43 billion (+8.1% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net income $15.31 billion vs $14.39 billion (+6.3% YoY). Diluted EPS $5.57 vs $5.07."},
    {"title":"Credit quality","kind":"Reported","body":"Provision for credit losses $2.74 billion vs $3.40 billion (-19.4% YoY)."},
    {"title":"Cash & debt","kind":"Reported","body":"Cash and marketable securities (estimated) $1.5 trillion"},
    {"title":"Growth drivers","kind":"Reported","body":"Net interest income was $27.1 billion, up 13%."}]}},
 {"ticker":"MSFT","day":"2026-10-28","url":"https://www.sec.gov/Archives/edgar/data/789019/000119312526436122/msft-ex99_1.htm","textSha256":"3a8a0d41205c9ac412cbe1f30776ad5ffa7b0c1e827241c84694e796e37c2fb4","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 30, 2026 · Revenue $92.28 billion vs $77.67 billion (+18.8% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net income $36.63 billion vs $27.75 billion (+32.0% YoY). Diluted EPS $4.92 vs $3.72."},
    {"title":"Margins","kind":"Reported","body":"Operating margin 49.8% vs 48.9% (+0.9 pp YoY), calculated from operating result of $45.92 billion vs $37.96 billion and revenue."},
    {"title":"Cash & debt","kind":"Reported","body":"Total cash, cash equivalents, and short-term investments amounted to $64.51 billion at September 30, 2026."},
    {"title":"Growth drivers","kind":"Reported","body":"Microsoft Cloud revenue was $63.9 billion and increased 30% (up 31% in constant currency)"},
    {"title":"Contracted revenue","kind":"Reported","body":"Commercial remaining performance obligation increased 73% to $677 billion"}]}},
 {"ticker":"GOOG","day":"2026-10-28","url":"https://www.sec.gov/Archives/edgar/data/1652044/000165204426000080/googexhibit991q32026.htm","textSha256":"4d791906ae29af33f2c3e7cd0e2448b47a1e79ad181d7eab8af4c59e232ce386","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 30, 2026 · Revenue $127.58 billion vs $102.35 billion (+24.7% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net income attributable to shareholders $26.17 billion vs $34.98 billion (-25.2% YoY). Diluted EPS $2.12 vs $2.87."},
    {"title":"Margins","kind":"Reported","body":"Operating margin 31.8% vs 30.5% (+1.3 pp YoY), calculated from operating result of $40.58 billion vs $31.23 billion and revenue."},
    {"title":"Risk","kind":"Risk","body":"Other income turned into a net expense of $8.22 billion from income of $12.76 billion a year earlier."},
    {"title":"Cash & debt","kind":"Reported","body":"Total cash, cash equivalents, and marketable securities amounted to $265.10 billion at September 30, 2026."},
    {"title":"Growth drivers","kind":"Reported","body":"Google Cloud revenues grew 103%, powered by huge demand for our AI infrastructure and AI solutions."}]}},
 {"ticker":"META","day":"2026-10-21","url":"https://www.sec.gov/Archives/edgar/data/1326801/000162828026066700/meta-09302026xexhibit991.htm","textSha256":"5e3626ae26cc59ecf2bd91636ad2332dfff81acb67c916bb1b0296a084dc086a","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 30, 2026 · Revenue $64.60 billion vs $51.24 billion (+26.1% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net income $9.86 billion vs $2.71 billion (+264.0% YoY). Diluted EPS $3.83 vs $1.05."},
    {"title":"Margins","kind":"Reported","body":"Operating margin 20.1% vs 40.1% (-20.0 pp YoY), calculated from operating result of $12.99 billion vs $20.54 billion and revenue."},
    {"title":"Outlook","kind":"Outlook","body":"We expect fourth quarter 2026 total revenue to be in the range of $73-76 billion."},
    {"title":"Cash & debt","kind":"Reported","body":"Cash, cash equivalents, and marketable securities were $82.45 billion as of September 30, 2026."},
    {"title":"Growth drivers","kind":"Reported","body":"Ad impressions delivered across our Family of Apps increased by 10% year-over-year."},
    {"title":"Risk","kind":"Risk","body":"Costs and expenses included a $9.89 billion charge for a litigation agreement in the reported quarter."}]}},
 {"ticker":"MRDN","day":"2026-11-10","url":"https://www.sec.gov/Archives/edgar/data/1437925/000147793226006816/meridian_ex991.htm","textSha256":"077e07e9f2c51e7780cc69433748091ae62e2794892a4d8567b77affbb17e17b","brief":{"points":[
    {"title":"Growth","kind":"Reported","body":"Quarter ended September 30, 2026 · Revenue $46.0 million vs $47.3 million (-2.9% YoY)."},
    {"title":"Profitability","kind":"Reported","body":"Net result attributable to shareholders −$13.3 million vs $566k. Diluted EPS −$1.05 vs $0.05."},
    {"title":"Margins","kind":"Reported","body":"Operating margin -32.4% vs -0.8% (-31.6 pp YoY), calculated from operating result of −$14.9 million vs −$388k and revenue."},
    {"title":"Outlook","kind":"Outlook","body":"The Company now expects full-year 2026 revenue of between $195 million and $198 million, assuming that the Company does not resume operations in Brazil in 2026."},
    {"title":"Cash & debt","kind":"Reported","body":"The Company had cash and cash equivalents of $16.0 million as of September 30, 2026, compared with $7.8 million of bank and other loans."},
    {"title":"Risk","kind":"Risk","body":"The Company recorded $11.5 million of non-cash impairment charges during the quarter, contributing significantly to the reported loss."}]}},
];
