import type {BriefSource} from '@/lib/call-brief';
import {isCallQuestion} from '@/lib/call-brief';
import {isSecondary} from '@/lib/call-secondary';

export type Entry=BriefSource['scan']['entries'][number];
export const readingStyle=`
.call-read{container-type:inline-size;font-size:14px;line-height:1.55;font-variant-numeric:tabular-nums;color:var(--mc-text-1)}
.call-read a{color:var(--mc-info,#2874c3);text-underline-offset:3px}
.call-read details{margin:0}
.call-read summary{cursor:pointer;padding:7px 0}
.call-read summary:focus-visible{outline:2px solid var(--mc-accent)}
.call-read .cr-jump{display:flex;flex-wrap:wrap;gap:4px;padding-block:6px;margin-block:0 6px;background:var(--mc-bg-0);border-bottom:1px solid var(--mc-border-2)}
.call-read[data-contained=true] .cr-jump{position:sticky;top:-10px;z-index:2}
.call-read .cr-jump button{border:1px solid var(--mc-border-2);background:var(--mc-bg-1);border-radius:6px;padding:6px 10px;color:var(--mc-text-1);font:inherit;font-size:12px;font-weight:650;cursor:pointer}
.call-read .cr-jump button:hover,.call-read .cr-jump button:focus-visible{border-color:var(--mc-accent);color:var(--mc-info)}
.call-read [data-reading]{scroll-margin-top:106px}
.call-read .cr-result{display:flex;flex-wrap:wrap;gap:3px 14px;font-size:13px;margin-top:3px}
.call-read .cr-result span{color:var(--mc-text-3)}
.call-read .cr-result b{color:var(--mc-text-1)}
.call-read a[href*="#page="]{display:inline-block;max-width:100%}
.call-read .cr-docs button[aria-pressed=true]{color:var(--mc-text-1);background:color-mix(in srgb,var(--mc-accent) 10%,var(--mc-bg-1))}
.call-read .cr-context{border-radius:6px;padding:10px 14px;margin-top:12px;border-left:3px solid #d28a3a;background:color-mix(in srgb,#d28a3a 8%,var(--mc-bg-1))}
.call-read .cr-context .cr-caption{margin-top:5px}
.call-read .cr-heading{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px;margin:17px 0 9px}
.call-read .cr-heading>strong{font-size:17px;letter-spacing:-.3px}
.call-read .cr-caption{font-size:12px;color:var(--mc-text-3)}
.call-read .cr-grid,.call-read .cr-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.call-read .cr-grid>div{border:1px solid var(--mc-border-2);background:var(--mc-bg-1);border-radius:8px;padding:12px 14px;display:flex;flex-direction:column;align-items:flex-start}
.call-read .cr-grid>div>b{display:block;font-size:15px;line-height:1.4;margin-bottom:5px;text-wrap:pretty}
.call-read .cr-grid>div>footer{margin-top:auto;padding-top:7px;font-size:12px}
.call-read .cr-grid>div:last-child:nth-child(odd),.call-read .cr-pair>div:only-child{grid-column:1/-1}
.call-read .cr-watch{border-left:3px solid var(--mc-accent);background:var(--mc-bg-1);padding:10px 12px;margin:10px 0}
.call-read .cr-voice{border-top:2px solid var(--mc-border-2);padding:10px 12px;min-width:0;background:var(--mc-bg-1);border-radius:5px}
.call-read .cr-voice[data-type="What changed"]{border-color:#23998a}
.call-read .cr-voice[data-type="Risk"]{border-color:#d28a3a}
.call-read .cr-voice[data-type="Outlook"]{border-color:#5387dc}
.call-read .cr-voice header{display:flex;flex-wrap:wrap;gap:3px 8px;align-items:baseline;margin-bottom:4px}
.call-read .cr-voice header span{font-size:12px;color:var(--mc-text-3)}
.call-read .cr-verify{margin-top:auto;font-size:12.5px;color:var(--mc-text-3);padding-top:6px;border-top:1px solid var(--mc-border-2)}
.call-read .cr-filters{display:flex;flex-wrap:wrap;gap:6px;margin-block:8px}
.call-read .cr-filters button,.call-read .cr-finder button{font:inherit;font-size:12px;padding:5px 10px;border:1px solid var(--mc-border-2);border-radius:16px;background:var(--mc-bg-1);color:var(--mc-text-1);cursor:pointer}
.call-read .cr-filters button[aria-pressed=true]{background:#12645b;color:#fff;border-color:#12645b}
.call-read .cr-caution{padding:5px 8px;border-left:2px solid #d28a3a;background:color-mix(in srgb,#d28a3a 8%,var(--mc-bg-1))}
.call-read .cr-finder{margin-block:8px;font-size:13px}
.call-read .cr-finder label{font-weight:600;display:block}
.call-read .cr-finder input{display:block;width:100%;margin:5px 0;padding:9px;font:inherit;font-weight:400;border:1px solid var(--mc-border-2);border-radius:7px;background:var(--mc-bg-1);color:var(--mc-text-1);box-sizing:border-box}
.call-read .cr-hit{border-bottom:1px solid var(--mc-border-2);padding-block:8px}
.call-read .cr-status{font-weight:650;margin-bottom:3px}
.call-read .cr-remaining{padding-top:12px;font-size:12px;font-weight:650;color:var(--mc-text-3)}
.call-read .cr-patterns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 10px;list-style:none;padding:0;margin:6px 0}
.call-read .cr-patterns li{min-width:0;border-top:1px solid var(--mc-border-2);font-size:13px}
.call-read .cr-patterns li[data-match=false]{color:var(--mc-text-3)}
.call-read .cr-patterns li[data-first-empty=true],.call-read .cr-patterns li[data-match=true]:has(+li[data-match=false]):nth-child(odd),.call-read .cr-patterns li:only-child,.call-read .cr-patterns li:has(details[open]){grid-column:1/-1}
.call-read .cr-patterns li[data-match=true]{display:flex;flex-direction:column;border-radius:6px;border-left:3px solid var(--mc-accent);border-top:none;padding:3px 12px 10px;background:var(--mc-bg-1);margin-bottom:8px;font-size:14px}
.call-read .cr-patterns li[data-match=true] summary{font-size:15px}
.call-read .cr-patterns li summary span{font-size:12px;font-weight:500;color:var(--mc-text-3)}
.call-read .cr-patterns li[data-match=true] summary span{font-weight:650;color:var(--mc-text-1)}
.call-read .cr-patterns li[data-match=true] summary span{display:inline-block;border:1px solid var(--mc-border-2);border-radius:5px;padding:1px 6px}
.call-read .cr-patterns li[data-evidence=reported]{border-left-color:#23998a}
.call-read .cr-patterns .cr-voice{border-top:0;padding:4px 0 10px}
.call-read .cr-numbers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:6px;margin-block:7px}
.call-read .cr-numbers>div{padding:9px 12px;border-radius:6px;background:var(--mc-bg-1)}
.call-read .cr-numbers b{font-size:18px;display:block}
@container(max-width:480px){.call-read .cr-jump{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.call-read .cr-jump button{font-size:11.5px;padding:5px 2px}}
@container(max-width:620px){.call-read .cr-grid,.call-read .cr-pair,.call-read .cr-patterns{grid-template-columns:minmax(0,1fr)}.call-read .cr-grid>div{padding:10px}.call-read .cr-numbers{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
export function highlight(text:string){
 return text.split(/((?:(?:INR|USD|Rs\.?|₹|\$)\s*)?[+~-]?\d[\d,]*(?:\.\d+)?(?:[–-]\d+(?:\.\d+)?)?\s*(?:%|×|bps\b|pp\b|(?:lakh\s+)?crores?\b|cr\b|million\b|billion\b|MW\b|tonnes?\b))/ig).map((part,i)=>i%2?<b key={i}>{part}</b>:part);
}
export function line(e:Entry,label?:string){
 const title=label||(e.kind==='Risk'||e.kind==='Outlook'?e.kind:e.topic);
 return <div key={e.text} className="cr-voice" data-type={title}>
  <header><strong>{title}</strong><span>{e.speaker||'Speaker unverified'}</span></header>
  {highlight(e.text.replace(/^[\uf0b7•]\s*/,''))}
 </div>;
}
// Display a complete passage with its business scope, conditions and units.
// Avoid making a headline out of an analyst question or a dangling answer.
export function distinctFacts(entries:Entry[]){
 const seen=new Set<string>();
 return entries.filter(e=>{
  if(e.kind==='Risk'||e.kind==='Outlook'||isCallQuestion(e.text)||e.text.length>355||
    !/\d/.test(e.text)||/^(?:yes|no|it|that|this|so that|correct|okay|sure)\b|\.\.\.|\b(?:never guided|competitors?|trying to get)\b/i.test(e.text)||
    !/[.!%]$/.test(e.text)||seen.has(e.topic))return false;
  seen.add(e.topic);return true;
 }).slice(0,4);
}
export const pageUrl=(url:string,page:number)=>/\.zip$/i.test(url)?url:url.split('#')[0]+'#page='+page;
export function CallHighlights({source,withFigures,facts}:{source:BriefSource;withFigures:boolean;facts:Entry[]}){
 const {notes,url}=source;
 const zip=/\.zip$/i.test(url);
 const label=isSecondary(url)?'Automated transcript':source.kind==='TRANSCRIPT'?'Call':source.kind==='PRESENTATION'?'Presentation':source.kind==='OTHER_COMPANY_DOC'?'Prepared remarks':'Results release';
 if(notes)return <section data-testid="call-figures" aria-label="Reviewed call takeaways">
  <div className="cr-heading"><strong>Key takeaways</strong><span className="cr-caption">Reviewed summary · {zip?'PDF inside the issuer ZIP':label==='Call'?'linked to transcript pages':label}</span></div>
  <div className="cr-grid">{notes.points.map(({title,body,page})=><div key={title}>
   <b>{title}</b><div>{highlight(body)}</div>
   <footer><a href={pageUrl(url,page)} target="_blank" rel="noopener noreferrer">{zip?'Issuer ZIP · PDF':label} p. {page} ↗</a></footer>
  </div>)}</div>
  <div className="cr-watch"><b>Watch next</b> · {highlight(notes.watch)}</div>
 </section>;

 if(!facts.length)return null;
 return <section data-testid={withFigures?'call-figures':undefined} aria-label="Selected financial passages">
  <div className="cr-heading"><strong>Key takeaways</strong><span className="cr-caption">{isSecondary(url)?'Automated summary':'Automatically selected passages'}</span></div>
  <div className="cr-pair">{facts.map(e=>line(e,e.kind==='Reported'&&e.ids.length?'What changed':undefined))}</div>
 </section>;
}
