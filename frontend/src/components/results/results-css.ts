// zzz1455 — one look for Earnings Opportunities and Conviction Beats, both markets. Colours come from the page (light or dark).
export const RESULTS_CSS = `
.rb{--a:var(--mc-accent);--line:var(--mc-border-1);font-size:14px;line-height:1.45;color:var(--mc-text-1);width:100%;min-width:0}

.rb-review{margin:0 0 12px}
.rb-review-groups{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:7px;margin:6px 0}
.rb .rb-review-groups button.rb-b{flex-direction:column;align-items:flex-start;justify-content:flex-start;white-space:normal;overflow-wrap:anywhere;gap:3px}
.rb-review-groups span{font-weight:400}
.rb-review-groups button:disabled{opacity:.68}
.rb-page{padding:20px 24px 48px}
.rb *{box-sizing:border-box}
.rb h1{font-size:22px;line-height:1.25;font-weight:700;color:var(--mc-text-0);margin:0}
.rb h3{font-size:14px;font-weight:700;color:var(--mc-text-0);margin:0 0 6px}
.rb button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;text-align:left;padding:0}
.rb a{color:var(--mc-info)}
.rb :focus-visible{outline:2px solid var(--a);outline-offset:2px;border-radius:4px}
.rb .mut{color:var(--mc-text-3)} .rb .sm{font-size:12.5px} .rb .up{color:var(--mc-bullish)} .rb .dn{color:var(--mc-bearish)} .rb .num{font-variant-numeric:tabular-nums}
.rb-top{display:flex;align-items:flex-end;justify-content:space-between;gap:12px 24px;flex-wrap:wrap;margin-bottom:14px}
.rb-act{display:flex;gap:8px;flex-wrap:wrap}
.rb .rb-b{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:6px 12px;border:1px solid var(--line);border-radius:8px;background:var(--mc-bg-1);font-size:13px;font-weight:600;color:var(--mc-text-1);white-space:nowrap;text-decoration:none}
.rb .rb-b:hover{border-color:var(--mc-text-3)} .rb .rb-b[data-on="1"]{border-color:var(--a);background:color-mix(in srgb,var(--a) 14%,var(--mc-bg-1));color:var(--mc-text-0)}
.rb-kpi{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border:1px solid var(--line);border-radius:12px;background:var(--mc-bg-1);overflow:hidden;margin-bottom:14px}
.rb .rb-kpi>*{display:flex;flex-direction:column;justify-content:flex-start;padding:12px 16px;border-left:1px solid var(--line);min-width:0} .rb .rb-kpi>*:first-child{border-left:0}
.rb .rb-kpi button:hover,.rb .rb-kpi button[data-on="1"]{background:color-mix(in srgb,var(--a) 10%,transparent)}
.rb-kpi b{display:block;font-size:24px;line-height:1.2;font-weight:700;color:var(--mc-text-0)}
.rb-map{border:1px solid var(--line);border-radius:12px;background:var(--mc-bg-1);padding:12px 16px 8px;margin-bottom:14px}
.rb-mh{display:flex;justify-content:space-between;gap:6px 16px;flex-wrap:wrap;margin-bottom:8px}
.rb-leg{display:flex;gap:14px;flex-wrap:wrap;font-size:12.5px;color:var(--mc-text-2)} .rb-leg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}
.rb-bars{display:flex;align-items:flex-end;gap:2px;height:96px;border-bottom:1px solid var(--line)}
.rb .rb-bars button{flex:1 1 0;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;gap:2px;border-radius:4px 4px 0 0}
.rb .rb-bars button:hover{background:color-mix(in srgb,var(--mc-text-3) 16%,transparent)} .rb .rb-bars button[data-on="1"]{background:color-mix(in srgb,var(--a) 20%,transparent)} .rb-bars[data-sel="1"] button:not([data-on="1"]) i{opacity:.4}
.rb-bars i{display:block;width:100%} .rb-bars i:first-child{border-radius:4px 4px 0 0}
.rb-ax{display:flex;justify-content:space-between;font-size:12px;color:var(--mc-text-3);padding-top:4px;min-height:22px}
.rb-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:12px;overflow-x:auto;scrollbar-width:none}
.rb .rb-tabs button{padding:9px 14px;font-weight:600;color:var(--mc-text-3);white-space:nowrap;border-bottom:2px solid transparent;margin-bottom:-1px} .rb .rb-tabs button[aria-selected="true"]{color:var(--mc-text-0);border-color:var(--a)}
.rb-fil{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px}
.rb-fil input[type=search],.rb-fil select{font:inherit;font-size:13px;min-height:36px;border:1px solid var(--line);border-radius:8px;background:var(--mc-bg-1);color:var(--mc-text-1);padding:6px 10px;max-width:100%}
.rb-fil input[type=search]{width:220px}
.rb-evidence,.rb-coverage{display:flex;align-items:center;flex-wrap:wrap;gap:4px 14px;line-height:1.55;overflow-wrap:anywhere}
.rb-evidence{padding:0 16px 10px 92px;color:var(--mc-text-2)}
.rb-evidence a{font-weight:600;text-underline-offset:3px}
.rb-excluded{background:var(--mc-bg-2);border:1px solid var(--line);border-radius:5px;padding:1px 5px}
.rb-coverage{background:var(--mc-bg-2);border:1px solid var(--line);border-radius:8px;margin-bottom:10px;padding:9px 12px;font-size:13px;font-variant-numeric:tabular-nums}
.rb-coverage small{flex:1 1 100%;font-size:12px;color:var(--mc-text-3)}
.rb-x .rb-evidence{padding:0 0 12px;margin:0 0 14px;border-bottom:1px solid var(--line)}
.rb-mobile-detail{display:block;color:var(--mc-text-2);font-size:12px;margin-top:8px}
.rb-mobile-detail small{display:inline!important;margin-left:4px}
.rb-tbl{border:1px solid var(--line);border-radius:12px;background:var(--mc-bg-1);overflow:hidden}
.rb-g{display:grid;grid-template-columns:64px minmax(166px,2.4fr) 92px minmax(64px,.7fr) minmax(76px,.8fr) minmax(82px,.8fr) 112px minmax(70px,.7fr) minmax(70px,.7fr) 104px minmax(110px,1fr);gap:0 10px;align-items:center;padding:0 14px}
.rb-hd{font-size:12.5px;font-weight:600;color:var(--mc-text-3);min-height:40px;border-bottom:1px solid var(--line);background:var(--mc-bg-2)}
.rb-hd button{font-weight:600} .rb-hd button[data-on="1"]{color:var(--mc-text-0)}
.rb .rb-r{width:100%;min-height:58px;border-top:1px solid var(--line);cursor:pointer} .rb .rb-r:hover{background:var(--mc-bg-2)} .rb .rb-r[aria-expanded="true"]{background:color-mix(in srgb,var(--a) 9%,var(--mc-bg-1))}
.rb-nm{min-width:0} .rb-nm b{display:block;font-weight:650;color:var(--mc-text-0);overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .rb-nm span{display:block;font-size:12.5px;color:var(--mc-text-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rb-pt{font-size:18px;font-weight:700;color:var(--mc-text-0)}
.rb-gr{display:inline-block;font-size:12px;font-weight:700;padding:3px 8px;border-radius:6px;border:1px solid transparent;white-space:nowrap}
.rb-gr[data-g="BLOCKBUSTER"]{background:var(--a);color:var(--mc-bg-0)} .rb-gr[data-g="STRONG"]{background:color-mix(in srgb,var(--a) 22%,var(--mc-bg-1));color:var(--mc-text-0)} .rb-gr[data-g="MIXED"]{border-color:var(--line);color:var(--mc-text-2)} .rb-gr[data-g="AVOID"]{border-color:color-mix(in srgb,var(--mc-bearish) 60%,transparent);color:var(--mc-bearish)}
.rb-ph{display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:13px;color:var(--mc-text-1)} .rb-ph::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--mc-text-3);flex:none}
.rb-el{display:block;font-size:12.5px;color:var(--mc-text-3);margin-top:2px;padding-left:14px} .rb-el[data-s="PULL"],.rb-el[data-s="FIRST"]{color:var(--mc-bullish)} .rb-el[data-s="GIVEN"]{color:var(--mc-bearish)} .rb-m .rb-el{padding-left:0;margin-top:6px}
.rb-ph[data-p="READY"]::before{background:var(--mc-bullish)} .rb-ph[data-p="HOLD"]::before{background:none;box-shadow:inset 0 0 0 2px var(--mc-bullish)} .rb-ph[data-p="EXT"]::before{background:var(--mc-warn)} .rb-ph[data-p="FADE"]::before{background:var(--mc-bearish)}
.rb .rb-sec{display:flex;align-items:baseline;gap:4px 12px;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--line);background:var(--mc-bg-2);width:100%} .rb-sec b{color:var(--mc-text-0)}
.rb-x{padding:18px 16px 20px;border-top:1px solid var(--line);background:var(--mc-bg-2)}
.rb-x3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px 32px}
.rb-x ul{margin:0 0 14px;padding:0;list-style:none} .rb-x li{padding:3px 0 3px 16px;position:relative} .rb-x li::before{content:"";position:absolute;left:2px;top:12px;width:6px;height:6px;border-radius:50%;background:var(--mc-text-3)} .rb-x li[data-k="g"]::before{background:var(--mc-bullish)} .rb-x li[data-k="b"]::before{background:var(--mc-bearish)}
.rb-part{margin-bottom:12px} .rb-part>div:first-child{display:flex;justify-content:space-between;gap:10px;font-weight:600} .rb-mt{height:6px;border-radius:3px;background:color-mix(in srgb,var(--a) 18%,transparent);margin:4px 0;overflow:hidden} .rb-mt i{display:block;height:100%;background:var(--a);border-radius:3px}
.rb-kv{display:grid;grid-template-columns:1fr auto;gap:5px 14px;margin:0 0 14px} .rb-kv dt{color:var(--mc-text-3)} .rb-kv dd{margin:0;text-align:right;font-weight:600;color:var(--mc-text-0)}
.rb-q{display:flex;align-items:stretch;gap:4px;height:92px;margin:6px 0 16px} .rb-q div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;font-size:12px;color:var(--mc-text-3);min-width:0} .rb-q i{display:block;width:100%;max-width:24px;border-radius:4px 4px 0 0;background:color-mix(in srgb,var(--a) 45%,var(--mc-bg-2))} .rb-q div:last-child{color:var(--mc-text-0);font-weight:700} .rb-q div:last-child i{background:var(--a)} .rb-q i.neg{background:var(--mc-bearish);border-radius:0 0 4px 4px}
.rb-lk{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
.rb-ev{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums} .rb-ev th,.rb-ev td{padding:8px 12px;border-top:1px solid var(--line);text-align:right} .rb-ev th{font-size:12.5px;color:var(--mc-text-3);font-weight:600} .rb-ev th:first-child,.rb-ev td:first-child{text-align:left}
.rb-card{border:1px solid var(--line);border-radius:12px;background:var(--mc-bg-1);padding:16px;margin-bottom:14px} .rb-card p{margin:0 0 10px;max-width:80ch}
.rb .rb-up{display:grid;grid-template-columns:minmax(180px,2fr) 110px minmax(90px,.8fr) minmax(90px,.8fr) minmax(110px,1fr) minmax(150px,1.4fr);gap:0 14px;align-items:center;padding:9px 16px;border-top:1px solid var(--line)}
.rb-ck{display:inline-flex;gap:3px;margin-right:8px;vertical-align:middle} .rb-ck i{width:14px;height:8px;border-radius:2px;background:color-mix(in srgb,var(--mc-text-3) 35%,transparent)} .rb-ck i[data-v="1"]{background:var(--mc-bullish)} .rb-ck i[data-v="0"]{background:none;box-shadow:inset 0 0 0 1.5px var(--mc-bearish)}
.rb .rb-more{display:block;width:100%;text-align:center;padding:13px;border-top:1px solid var(--line);font-weight:600;color:var(--mc-info)}
.rb-m{display:none}
.rb .rb-fb{display:none}
@media (max-width:1180px){.rb-g{grid-template-columns:60px minmax(160px,2fr) 92px 60px 72px 78px 66px 66px 102px minmax(106px,1fr)}.rb-g>.c-q{display:none}}
@media (max-width:980px){
.rb-evidence{padding:0 12px 12px;gap:4px 10px}.rb-evidence a{display:inline-block;padding-block:4px}
.rb-act{width:100%;gap:6px} .rb .rb-act .rb-b{flex:1 1 auto;justify-content:center;padding:6px 8px;font-size:12.5px;min-height:40px}
.rb-page{padding:12px 12px 40px}
.rb h1{font-size:20px} .rb-top{margin-bottom:10px} .rb-kpi{grid-template-columns:repeat(6,1fr)} .rb .rb-kpi>*{padding:9px 12px;grid-column:span 2;border-top:1px solid var(--line)} .rb .rb-kpi>*:nth-child(-n+3){border-top:0} .rb .rb-kpi>*:nth-child(n+4){grid-column:span 3} .rb .rb-kpi>*:nth-child(4){border-left:0} .rb-kpi b{font-size:20px}
.rb-map{padding:10px 12px 6px} .rb-bars{height:72px;gap:1px}
.rb .rb-fb{display:inline-flex} .rb-fil[data-open="0"] .opt{display:none} .rb-fil input[type=search]{flex:1 1 150px;width:auto;font-size:16px} .rb-fil select{flex:1 1 45%;font-size:16px}
.rb-hd{display:none} .rb .rb-r{display:block;padding:12px} .rb-r>*{display:none} .rb .rb-r>.rb-m{display:block}
.rb-m .l1{display:flex;gap:10px;align-items:flex-start;justify-content:space-between} .rb-m .l1 .rb-nm b{white-space:normal} .rb-m .l1 .rb-nm span{white-space:normal}
.rb-m .fig{display:grid;grid-template-columns:repeat(4,1fr);gap:4px 8px;margin-top:8px} .rb-m .fig span{display:block;font-size:12px;color:var(--mc-text-3)} .rb-m .fig b{font-weight:650;color:var(--mc-text-0)} .rb-m .fig b.up{color:var(--mc-bullish)} .rb-m .fig b.dn{color:var(--mc-bearish)}
.rb-m .l3{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-top:8px}
.rb-x{padding:14px 12px} .rb-x3{grid-template-columns:minmax(0,1fr);gap:16px} .rb .rb-sec{padding:11px 12px}
.rb .rb-up{grid-template-columns:1fr auto;gap:4px 12px;padding:10px 12px} .rb-up>.wide{grid-column:1/-1} .rb-up>.hd{display:none} .rb .rb-up.head{display:none}
.rb-ev th,.rb-ev td{padding:7px 3px;font-size:12.5px;white-space:normal!important} .rb-ev .wd{display:none}
}`;
