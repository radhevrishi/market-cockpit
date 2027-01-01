import {isCallQuestion,type BriefSource} from './call-brief';

type Row={automatic?:boolean;label:string;title:string;body:string;page?:number;extraPages?:number[];speaker?:string};
type Entry=BriefSource['scan']['entries'][number];
const labels=['Growth','Margins','Growth drivers','Order book','Capacity'];
const exact=(s:string)=>labels.find(label=>label.toLowerCase()===s.trim().toLowerCase());
const order=(label:string)=>labels.includes(label)?labels.indexOf(label):labels.length;

// A profit figure alone says nothing about margins. Similarly, a tender or
// pipeline may never become an order, and capex may just replace equipment.
const margins=/\b(?:margins?|NIMs?)\b/i;
const orders=/\b(?:order[- ]?(?:book|backlog|inflows?|intake|wins?|visibility)|backlog|(?:open|new|pending|outstanding|unexecuted|confirmed|fresh|firm|export|repeat|purchase|signed|contract) orders?|orders? (?:received|secured|won|booked|worth|grew|rose|fell|reached)|(?:won|received|secured|booked) (?:a |an |the )?(?:new )?(?:orders?|contracts?))\b/i;
const capacity=/\b(?:capacit(?:y|ies)|(?:plant|factory|mill|refinery|pipeline|asset) utili[sz]ation|(?:new|expanded|additional) (?:plants?|factories|production lines?|facilit(?:y|ies)|beds)|(?:plant|facility|production line) (?:opened|started|commissioned|expansion)|commission(?:ed|ing) (?:a |the )?(?:new )?(?:plant|facility|production line))\b/i;
const operating=/\b(?:revenues?|sales|turnover|income|earnings|EBITDA|profits?|PAT|EPS|volumes?|exports?|shipments?|deliveries|advances|loans?|deposits?|AUM|premiums?|customers?|subscribers?|demand|top[- ]?line)\b/i;
const change=/\b(?:growth|grew|grow(?:s|ing|n)?|outgrew|outpaced|rose|rise[ns]?|climbed|doubled|tripled|increas\w*|improv\w*|declin\w*|fell|fall\w*|dropped|contracted|expanded|up|down|flat|record|y[- ]?o[- ]?y|q[- ]?o[- ]?q|year[- ](?:over|on)[- ]year|from(?= (?:Rs\.?|INR|USD|₹|\$)?\s*\d)|compared (?:to|with))\b/i;
const drivers=/\b(?:growth drivers?|driv(?:es|ing)|drove|driven by|led|fuel+ed|boost(?:s|ed)?|lift(?:s|ed)?|help(?:s|ed)?|support(?:s|ed)?|on the back of|due to|contributed to|thanks to|attribut\w* to|on account of)\b/i;

function classify(text:string){
 if(margins.test(text))return 'Margins';
 if(orders.test(text))return 'Order book';
 if(capacity.test(text)&&!/\b(?:borrowing|lending|debt|individual|personal) capacity\b/i.test(text))return 'Capacity';
 if(drivers.test(text)&&(/\bgrowth\b/i.test(text)||operating.test(text)&&!/\b(?:declin\w*|fell|dropped|down|lower|pressure)\b/i.test(text)))return 'Growth drivers';
 if(operating.test(text)&&change.test(text))return 'Growth';
 return undefined;
}

const quantity=/\d[\d,.]*\s*(?:%|bps\b|basis points?\b|percentage points?\b|crores?\b|cr\b|lakhs?\b|million\b|billion\b|mn\b|bn\b|tonnes?\b|units\b|[mg]w\b|m?tpa\b|beds\b|customers?\b)|(?:₹|\$|INR|Rs\.?|USD)\s*\d/i;
function usable({text,speaker,kind}:Entry){
 return kind!=='Excerpt'&&!!speaker?.trim()&&!/\b(?:analyst|operator|moderator|participant)\b/i.test(speaker)
  &&!isCallQuestion(text)&&/^[A-Z0-9₹$]/.test(text)&&text.length>=15&&text.length<=340&&/[.!%]$/.test(text)
  &&!/^(?:yes|no|it|that|this|so that|correct|okay|sure|you|they|which|o|coming to|as I told you)\b|\.\.\.|…|--|\b(?:page \d+ of \d+|competitors?|hypothetical|if I|my question|marketwide|industry[- ]wide|rumou?rs?|disclaimer|forward[- ]looking statements?)\b/i.test(text);
}

// Keep one whole passage per topic. Prefer measurements with a stated
// comparison, but do not turn guidance or a negative result into a fact.
function candidates(source:BriefSource){
 return source.scan.entries.filter(usable).map(e=>{
  const label=classify(e.text);
  const score=(quantity.test(e.text)?8:0)+(e.kind==='Outlook'?0:4)
   +(/\b(?:yoy|qoq|year[- ](?:on|over)[- ]year|last year|last quarter)\b/i.test(e.text)?2:0)
   +(e.text.length<=175?1:0)
   +(/^(?:and|but|so|now|as I|as we|like|again)\b/i.test(e.text)?0:1);
  return {...e,label,score};
 }).sort((a,b)=>b.score-a.score);
}

export function readerTopics(source:BriefSource):Row[]{
 const rows:Row[]=[];
 if(source.notes){
  for(const point of source.notes.points){
   const {title,body}=point;
   const label=exact(title)??classify(title)??classify(body)??title;
   rows.push({...point,label});
  }
 }
 // A reviewed figure or outlook wins over machine-selected passages.
 // Fill missing topics from the identical transcript, never another quarter.
 for(const p of source.automated?.points??[]){
  if(rows.some(r=>r.label===p.title||key(r.body)===key(p.body)))continue;
  if(source.notes&&!labels.includes(p.title))continue;
  rows.push({...p,label:p.title,title:p.kind,automatic:true});
 }
 if(!source.notes&&!source.automated?.points.length){
  for(const {label,text,kind,speaker} of candidates(source)){
   if(!label||rows.some(row=>row.label===label||row.body===text))continue;
   rows.push({label,title:kind,body:text,speaker});
  }
 }
 return rows.sort((a,b)=>order(a.label)-order(b.label));
}

const key=(s:string)=>s.trim().replace(/[.!]+$/,'').toLowerCase();
const sentences=(s:string)=>s.trim().split(/(?<!\b(?:Rs|Mr|Ms|Dr|vs|p)\.)(?<=[.!?])\s+(?=[A-Z₹$0-9])/);
export function readerLead(source:BriefSource):string[]{
 const rows=readerTopics(source);
 const used=new Set(rows.map(row=>key(row.body)));
 const lines:string[]=[];
 function add(raw:string,speaker?:string){
  const line=raw.trim();
  if(lines.length===2||!line||line.length>190||isCallQuestion(line)||used.has(key(line)))return;
  used.add(key(line));
  const sentence=/[.!]$/.test(line)?line:line+'.';
  lines.push(speaker&&speaker!=='Company filing'?speaker+' said, “'+sentence+'”':sentence);
 }
 if(source.notes){
  for(const line of source.notes.lead??[])sentences(line).forEach(s=>add(s));
  // The display already contains the full reviewed bodies. Prefer the
  // editor's headline from each of two distinct topics for the introduction.
  const headlines=rows.filter(row=>!row.automatic&&!exact(row.title)&&row.title.split(/\s+/).length>=3);
  const seen=new Set<string>();
  for(const row of headlines){
   if(!seen.has(row.label))add(row.title);
   seen.add(row.label);
  }
  for(const row of headlines)add(row.title);
  for(const row of rows)if(!row.automatic)for(const sentence of sentences(row.body))add(sentence);
 }else{
  for(const line of source.automated?.lead??[])add(line);
  for(const e of candidates(source)){
   if(e.kind==='Reported'&&quantity.test(e.text)&&sentences(e.text).length===1&&(e.label||operating.test(e.text))){
    add(e.text,e.speaker);
   }
  }
 }
 return lines;
}
