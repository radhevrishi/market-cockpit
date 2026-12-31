import type {BriefSource} from './call-brief';
import {patterns} from './patterns';

// Supplemental call-reader evidence only. Keep the driver score independent.
// Use an explicit action or two comparable measurements, never a topic alone.
const actions: [number,RegExp][]=[
 [0,/\b(?:margin[s]? (?:expansion|improvement|increase) (?:of |by )?|margins? (?:were |are |was )?(?:higher|up|better) (?:by )?|(?:expanded|improved) (?:our |the )?(?:ebitda |operating |gross )?margins? by )\d[\d.]*\s*(?:bps|basis points|percentage points|pp\b)/i],
 [1,/\b(?:cdmo|crams|custom synthesis) (?:sales|revenue|business) (?:has |have )?(?:grown|doubled|rose|increased|jumped)\b/i],
 [2,/\b(?:paid (?:down|off)|prepaid) (?:our |the )?(?:outstanding |term |long.term )?(?:debt|borrowings|loans?)\b/i],
 [3,/\b(?:implemented|rolled out|installed|built|deployed) (?:\w+ ){0,4}(?:robotic cells|automation systems?|ai (?:platform|agents?|tools?))\b/i],
 [4,/\b(?:(?:plant|factory|production line|facility|mill|unit) (?:has |is |was |now |been ){0,3}(?:gone live|started commercial production|begun production|came on stream|operational)|(?:commenced|started|begin|start) commercial production at (?:\w+ ){0,4}(?:plant|unit|facility)|commission (?:\w+ ){0,4}(?:plant|facility|production line))\b/i],
 [5,/\b(?:signed up|added|on.?boarded|won) (?:\d+|several|a) (?:new )?(?:clients|customers|oems)\b/i],
 [6,/\b(?:new parent|new promoter) (?:took|assumed) control\b/i],
 [7,/\b(?:closed|completed) (?:the |our )?(?:purchase|buyout) of (?:a )?(?:[\d.]+%|controlling|majority) stake\b/i],
 [8,/\b(?:share of (?:premium|value.added|specialty) (?:sales|products)|premium (?:mix|share)) (?:has )?(?:grown|risen|increased|expanded|rose)\b/i],
 [9,/\b(?:opened|entered|launched in) (?:our )?(?:first|\d+ new) (?:overseas )?(?:markets?|countries|geographies)\b/i],
 [10,/\b(?:exports?|export (?:sales|revenue|volumes?)) (?:were |are |was |has |have )?(?:up|higher|grown|surged|jumped|doubled|accelerated)\b/i],
 [11,/\b(?:plant |capacity |factory )utili[sz]ation (?:has |is |was )?(?:up|higher|risen|improved|climbed|increased)\b/i],
 [12,/\b(?:arr|recurring revenue|subscription revenue|renewal income) (?:was |is |has )?(?:up|grown|climbed|doubled|rose|grew|increased)\b/i],
 [13,/\b(?:gained|captured|picked up) (?:[\d.]+ (?:bps|basis points) (?:of )?)?market share (?:as|after|following) .{0,55}(?:exited|closures|consolidation)\b/i],
 [14,/\b(?:completed|implemented) (?:the |our )?(?:demerger|spin.off|business separation)\b/i]
];
export function additionalLeads(text:string){
 if(/\b(?:they can|their plant|domestic (?:and|&) export|merchandise exports|hotel|room rate|occupancy|tourism|revenue per available room)\b/i.test(text)&&/\b(?:they can|their plant|domestic (?:and|&) export|merchandise exports|arr)\b/i.test(text))return [];
 if(/\?|\b(?:industry|peers?|sector|assum\w*|scenario|formerly|not|never|unable|rumou?rs?|cancel\w*|failed|might|could|previously|denied|competitors?)\b/i.test(text))return [];
 const ids=actions.filter(([,test])=>test.test(text)).map(([id])=>id);
 const trend=/\b((?:operating|gross|ebitda|ebit|profit) margins?|(?:plant |capacity )utili[sz]ation|export (?:share|mix)|premium (?:share|mix)) (?:has |have |moved |went |gone |risen |up |increased |improved |climbed |rose )*from ([\d.]+)\s*% to ([\d.]+)\s*%/i.exec(text);
 if(trend&&Number(trend[3])>Number(trend[2])&&Number(trend[3])<=100){
  ids.push(/margin/i.test(trend[1])?0:/utili/i.test(trend[1])?11:/export/i.test(trend[1])?10:8);
 }
 return [...new Set(ids)];
}

export function patternEvidence(source?:BriefSource){
 const entries=source?.scan.entries??[];
 return patterns.map((name,i)=>{
  const notes=source?.signals?.filter(s=>s.id===i)??[];
  // A full page review also resolves false positives (for example a
  // hotel's average room rate described as ARR). Keep free-text detection
  // available for every other filing, including previous and future calls.
  const allow=source?.signals===undefined||notes.length>0;
  const hits=entries.filter(e=>allow&&e.ids.includes(i)&&e.kind!=='Risk'&&(e.kind!=='Outlook'||i===10));
  const hints=source?.scan.hints?.filter(e=>allow&&e.ids.includes(i)&&!hits.some(x=>x.text===e.text))??[];
  // Keep the scanner's raw passage behind the reviewed explanation. A
  // contrary or conditional assessment takes precedence over a keyword.
  const state:'reported'|'plan'|'risk'|'lead'|'outlook'|null=notes.some(n=>n.state==='reported')?'reported':notes.some(n=>n.state==='plan')?'plan':notes.length?'risk':
    hits.some(e=>e.kind!=='Outlook')||hints.some(e=>e.kind!=='Outlook')?'lead':hits.length?'outlook':hints.length?'plan':null;
  return {name,i,state,notes,hits:[...hits,...hints]};
 });
}
