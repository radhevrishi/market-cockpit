export const scanStyles = `
.wlscan{display:flex;flex-direction:column;min-width:0;width:100%;font-size:12px;line-height:1.4;color:var(--mc-text-1);background:var(--mc-bg-0);font-variant-numeric:tabular-nums;container-type:inline-size}
.wlscan *{box-sizing:border-box;min-width:0}
.wlscan :is(select,input[type=search],button){font:inherit;color:inherit;line-height:1.25;background:var(--mc-bg-0);border:1px solid var(--mc-border-1);min-height:31px;border-radius:7px;padding:4px 7px}
.wlscan :is(button,select,summary,label){cursor:pointer}
.wlscan :is(button,summary):hover:not(:disabled){color:var(--mc-accent)}
.wlscan button:disabled{opacity:.59;cursor:default}
.wlscan :is(button,input,select,summary,a):focus-visible{outline:2px solid var(--mc-accent);outline-offset:-2px}
.wlscan button.wlscan-primary,.wlscan button[aria-pressed=true],.wlscan button[aria-expanded=true]{font-weight:650;color:var(--mc-accent);border-color:var(--mc-accent);background:color-mix(in srgb,var(--mc-accent) 9%,var(--mc-bg-0))}
.wlscan button.wlscan-text,.wlscan a{padding:1px;border:none;background:none;color:var(--mc-accent);font-weight:600}
.wlscan label{display:flex;gap:4px;align-items:center}
.wlscan input[type=checkbox]{accent-color:var(--mc-accent);width:15px;height:15px;margin:0;flex-shrink:0}
.wlscan-compact{height:100%;min-height:0;overflow:auto;overscroll-behavior:contain}
.wlscan-wide{border:1px solid var(--mc-border-1);border-radius:11px;overflow:hidden;font-size:13px}
.wlscan-tools{display:grid;gap:6px;padding:4px 8px;flex-shrink:0}
.wlscan-title,.wlscan-line,.wlscan-info,.wlscan-pages,.wlscan-markets>div{display:flex;gap:5px;align-items:center;justify-content:space-between}
.wlscan-title strong{font-size:13px;color:var(--mc-text-0)}
.wlscan-line>select:first-child,.wlscan-filters>input{flex:1}
.wlscan-filters select{max-width:54%}
.wlscan-markets{flex-wrap:wrap}
.wlscan-markets>div{gap:2px}
.wlscan-markets label{white-space:nowrap;min-height:30px}
.wlscan-columns{display:none}
.wlscan-bulk{display:flex;align-items:center;gap:14px}
.wlscan-combine{padding:8px;display:grid;gap:6px;background:var(--mc-bg-1);border-radius:7px}
.wlscan-choices{max-height:180px;overflow:auto;display:grid;gap:3px}
.wlscan-choices label{padding:5px 2px;gap:8px;overflow-wrap:anywhere}
.wlscan-info{justify-content:flex-start;flex-wrap:wrap;gap:9px;padding:0 9px;min-height:34px}
.wlscan-info .wlscan-primary{margin-left:auto}
.wlscan-info,.wlscan-note,.wlscan-selection,.wlscan-empty,.wlscan-alert,.wlscan-pages{flex-shrink:0;overflow-wrap:anywhere}
.wlscan-note,.wlscan-selection,.wlscan-pages{font-size:11.5px;color:var(--mc-text-2)}
.wlscan-selection{max-height:55px;overflow:auto}
.wlscan-note,.wlscan-empty,.wlscan-alert{padding:4px 9px 8px}
.wlscan-alert{background:var(--mc-bg-1);border-left:3px solid var(--mc-bearish);max-height:120px;overflow:auto}
.wlscan-empty{padding-block:14px;color:var(--mc-text-2)}
.wlscan-body{overflow-y:auto;min-height:0;overscroll-behavior:contain;scrollbar-width:thin}
.wlscan-compact .wlscan-body{flex:1 0 100px}
.wlscan-wide .wlscan-body{max-height:72vh}
.wlscan-row{border-top:1px solid var(--mc-border-1);padding:4px 8px 7px;display:grid;grid-template-columns:1fr;align-items:center;column-gap:9px}
.wlscan-row:hover,.wlscan-row[aria-current=true]{background:color-mix(in srgb,var(--mc-accent) 7%,var(--mc-bg-0))}
.wlscan-row[aria-current=true]{box-shadow:inset 3px 0 var(--mc-accent)}
.wlscan button.wlscan-open{display:flex;align-items:center;justify-content:space-between;gap:5px;background:none;border:0;text-align:left;padding:3px 0;grid-column:1/-1;width:100%}
.wlscan-name strong{font-size:13px;overflow-wrap:anywhere}
.wlscan-name small{margin-left:5px;font-weight:600;color:var(--mc-text-2)}
.wlscan-name>span{display:block;color:var(--mc-text-2);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px}
.wlscan-numbers{text-align:right;white-space:nowrap;flex-shrink:0;display:grid;gap:2px}
.wlscan-numbers [data-direction=up]{color:var(--mc-bullish,#078461)}
.wlscan-numbers [data-direction=down]{color:var(--mc-bearish,#d13838)}
.wlscan-sources{font-size:11.5px;color:var(--mc-text-2);overflow-wrap:anywhere}
.wlscan-sources summary{color:var(--mc-accent)}
.wlscan-sources span{display:block;padding:2px 0}
.wlscan button.wlscan-add{font-size:12px;white-space:nowrap;justify-self:end}
.wlscan-wide .wlscan-row{grid-template-columns:minmax(0,1fr) auto}
.wlscan-pages{padding:6px 8px;border-top:1px solid var(--mc-border-1)}
@container(min-width:650px){
 .wlscan-tools{padding:8px 14px;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 22px}
 .wlscan-title,.wlscan-combine,.wlscan-selection{grid-column:1/-1}
 .wlscan-title strong{font-size:16px}
 .wlscan-combine{grid-row:3}
 .wlscan-selection{grid-row:3}
 .wlscan-choices{grid-template-columns:repeat(auto-fit,minmax(230px,1fr))}
 .wlscan-combine .wlscan-line,.wlscan-markets,.wlscan-filters{justify-content:flex-start;gap:12px}
 .wlscan-filters{grid-column:1/-1}
 .wlscan :is(button,select,input[type=search]){min-height:34px;padding-inline:12px}
 .wlscan-info,.wlscan-row,.wlscan-note,.wlscan-alert,.wlscan-pages{padding-inline:14px}
 .wlscan-info{padding-block:5px}
 .wlscan-columns{display:grid;align-items:center;padding-inline:14px;background:var(--mc-bg-1);font-size:12px;font-weight:600;color:var(--mc-text-2)}
 .wlscan-columns>span:first-child{display:flex;justify-content:space-between;padding-inline:12px}
 .wlscan-columns>span:last-child{text-align:right}
 .wlscan-wide .wlscan-row,.wlscan-columns{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr) 100px;column-gap:20px;padding-block:8px}
 .wlscan button.wlscan-open{grid-column:1}
 .wlscan-name strong{font-size:14px}
 .wlscan-name>span,.wlscan-sources,.wlscan-note{font-size:12.5px}
 .wlscan-numbers{display:flex;align-items:center;gap:10px}
 .wlscan-numbers>span{min-width:64px}
}
`;
