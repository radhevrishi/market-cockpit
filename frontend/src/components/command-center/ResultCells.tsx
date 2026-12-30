import {change,pattern,volumeDate} from '@/lib/command-center/result-table';
export function ReturnCell({value,snapshot}:{value:unknown;snapshot?:boolean}){
 const n=typeof value==='number'&&Number.isFinite(value)?value:0;
 return <td className={'n rt-return '+(n>0?'up':n<0?'dn':'dim')}><span>{change(value)}</span>{snapshot&&<small className="rt-quote dim">Snapshot</small>}</td>;
}
export function VolumeCell({score,date,delayed,source,venue}:{score:number;date:string;delayed:boolean;source:string;venue?:string|null}){
 return <span className="rt-score" title={source+' · through '+date+(delayed?' · delayed':'')+(venue?' · '+venue:'')}>
   <b className={score>=70?'up':score<45?'dn':''}>{score}</b>
   <small className={delayed?'rt-old':'dim'}>{delayed?'As of '+volumeDate(date):'Latest'}{venue?' · '+venue:''}</small>
 </span>;
}
export function PatternCell({score,count,age,tip}:{score:number;count:number|null;age:number|null;tip:string}){
 const {base,breakout}=pattern(score,count,age);
 return <span className="rt-score" title={tip}>
   <span><b className={score>=65?'up':score<50?'dim':''}>{score}</b> <small className="dim">{base}</small></span>
   {breakout&&<small className="rt-break">{breakout}</small>}
 </span>;
}
export function TableGuide(){
 return <details className="rt-guide"><summary>Key</summary>
   <div><b>Scores out of 100</b> · Buy combines setup checks. Volume uses completed sessions. An amber date means the score is delayed. Business measures operating quality. Higher forensic scores indicate fewer warning signs.</div>
   <div><b>VCP</b> · Below 50 means no qualifying contraction pattern. Pulls count contractions. Breakout age counts trading sessions since price cleared a base, even when the pattern score is low.</div>
   <div><b>CFO / PAT</b> · Operating cash flow divided by profit. A negative value means cash outflow. Extreme values may reflect small profits. Old accounts are unscored.</div>
   <div><b>RS</b> · Higher is stronger. Industry rank 1 is strongest. CB = Conviction Beats. WL = Watchlist. Held and manual review tags are independent of scores.</div>
   <div><b>Quotes</b> · Recent means within 20 minutes during trading. Closed and delayed quotes may be older. Snapshot uses the screener price. Select a header to sort or # to restore screen order.</div>
 </details>;
}
export const resultStyle=`
.rt-tools{display:flex;flex-wrap:wrap;gap:5px;align-items:center;font:12px system-ui;padding:5px 0}
.rt-views{display:flex;gap:2px;background:var(--mc-bg-1);border:1px solid var(--mc-border-2);border-radius:8px;padding:2px}
.rt-views button,.rt-guide summary,.rt-h{font:inherit;color:inherit;cursor:pointer;background:none;border:0;padding:5px 8px;border-radius:6px;white-space:nowrap}
.rt-views button[aria-pressed=true]{color:white;background:#116561;font-weight:650}
.rt-tools input{min-width:92px;width:110px;flex:1;max-width:230px;border-radius:7px;border:1px solid var(--mc-border-2);color:inherit;background:var(--mc-bg-0);padding:6px 8px;font:inherit}
.rt-guide[open]{width:100%;max-height:140px;overflow:auto;line-height:1.55}.rt-guide div{margin:4px 8px}
.mc-cc-list:focus-visible{outline:2px solid var(--mc-accent);outline-offset:-2px}
.mc-cc-list .mc-cc-tbl{border-collapse:separate;border-spacing:0;font:500 13px/1.35 system-ui;font-variant-numeric:tabular-nums}
.mc-cc-list .mc-cc-tbl td{vertical-align:middle;padding:7px 8px;scroll-margin-top:38px}
.mc-cc-list .mc-cc-tbl th{z-index:2;padding:6px 8px;white-space:nowrap}
.rt-h{display:block;width:100%;text-align:inherit;padding:5px 0}
.mc-cc-tbl th:is([aria-sort=ascending],[aria-sort=descending]){box-shadow:inset 0 -3px #14958c;color:var(--mc-text-0)}
.mc-cc-list .mc-cc-tbl .rt-name{position:sticky;left:0;z-index:1;background:var(--mc-bg-0);box-shadow:1px 0 var(--mc-border-2);text-align:left}
.mc-cc-list .mc-cc-tbl th.rt-name{z-index:3;background:var(--mc-bg-1)}
.mc-cc-tbl .rt-name b{font-weight:750;letter-spacing:.01em}
.mc-cc-list .mc-cc-tbl .rt-name .nm{max-width:164px;font-size:11.5px;line-height:1.45}
.mc-cc-pane.full .mc-cc-list .mc-cc-tbl .rt-name .nm{max-width:220px}
.mc-cc-list .mc-cc-tbl tr.on .rt-name{background:color-mix(in srgb,var(--mc-accent) 15%,var(--mc-bg-0));box-shadow:inset 3px 0 var(--mc-accent),1px 0 var(--mc-border-2)}
.mc-cc-tbl .rt-tags{display:flex;gap:3px;flex-wrap:wrap;max-width:162px}
.rt-tags small{font-size:10px;font-weight:650;background:var(--mc-bg-2,var(--mc-bg-1));padding:1px 4px;border-radius:4px;margin-top:2px}
.rt-tags small:first-child[data-held=true]{background:#d6f5ea;color:#075b48}
.rt-score{display:inline-flex;flex-direction:column;align-items:end;gap:2px}
.rt-score small,.rt-quote{font-size:10.5px;font-weight:550;display:block}
.rt-score span small{display:inline}.rt-old{color:#915309;background:#fff0cc;padding:1px 4px;border-radius:4px}
.rt-break{color:var(--mc-accent)}.rt-return span{display:inline-block;min-width:47px}
.mc-cc-list .mc-cc-tbl .rt-start{border-left:1px solid var(--mc-border-2)}
.mc-cc-tbl .rt-quote{font-weight:500;opacity:.8}
.mc-cc-list .mc-cc-tbl .rt-return.up span{background:#108c7212}.mc-cc-list .mc-cc-tbl .rt-return.dn span{background:#e4525212}
.mc-cc-list .mc-cc-tbl .rt-return span{padding:3px 4px;border-radius:4px}
@media(max-width:700px){.mc-cc-list .mc-cc-tbl .rt-name .nm,.mc-cc-pane.full .mc-cc-list .mc-cc-tbl .rt-name .nm,.rt-tags{max-width:112px!important}.mc-cc-list .mc-cc-tbl td,.mc-cc-list .mc-cc-tbl th{z-index:2;padding:6px 5px}.rt-views button{padding:6px;font-size:11.5px}}
`;
