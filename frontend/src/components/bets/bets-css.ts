// zzz1490 — what Multibagger Bets adds to the look of the results pages (components/results/results-css).
export const BETS_CSS = `
.rb.bt .rb-kpi{grid-template-columns:repeat(4,minmax(0,1fr))}
.bt .bt-g{display:grid;grid-template-columns:minmax(150px,1.2fr) 74px minmax(170px,1.5fr) minmax(200px,1.9fr) 236px 60px 72px;gap:0 14px;align-items:center;padding:0 16px}
.bt-w{font-size:13px;color:var(--mc-text-1);min-width:0} .bt-w b{display:block;color:var(--mc-text-0);font-weight:650}
.bt .rb-r.bt-g{padding-top:10px;padding-bottom:10px} .bt .bt-g .num.bt-p{display:flex;flex-direction:column;align-items:flex-end} .bt-p b{font-size:17px;color:var(--mc-text-0)} .bt .bt-p b.up,.bt .bt-w b.up{color:var(--mc-bullish)}
.bt-c{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden} .bt-w b.mut{color:var(--mc-text-3)} .bt-t{display:block} .bt-t>.sm{display:block;margin-top:4px} .bt-exp{margin:0 0 10px;max-width:110ch;color:var(--mc-text-2)}
.bt-s{display:flex;align-items:center;gap:3px} .bt-s i{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:5px;font-style:normal;font-size:12px;font-weight:700;border:1px solid transparent;color:var(--mc-text-3)} .bt-s i:nth-child(8){margin-left:9px}
.bt [data-s="yes"]>.k,.bt-s i[data-s="yes"]{background:color-mix(in srgb,var(--mc-bullish) 24%,var(--mc-bg-1));color:var(--mc-text-0)}
.bt [data-s="part"]>.k,.bt-s i[data-s="part"]{border-color:var(--mc-warn);color:var(--mc-text-1)}
.bt [data-s="no"]>.k,.bt-s i[data-s="no"]{background:color-mix(in srgb,var(--mc-bearish) 26%,var(--mc-bg-1));color:var(--mc-text-0)}
.bt [data-s="?"]>.k,.bt-s i[data-s="?"]{border:1px dashed var(--mc-text-3)}
.bt-q{display:grid;grid-template-columns:24px minmax(0,1fr);gap:0 10px;margin-bottom:12px} .bt-q>.k{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;font-size:13px;font-weight:700;border:1px solid transparent}
.bt-q b{color:var(--mc-text-0);font-weight:650} .bt-q p{margin:2px 0 0;font-size:13px} .bt-q p[data-s="no"]{color:var(--mc-bearish)} .bt-q p.hand{color:var(--mc-text-3)}
.bt-q label{display:inline-flex;gap:8px;align-items:center;font-size:13px;margin-top:4px;min-height:28px;cursor:pointer} .bt-q input{width:17px;height:17px;accent-color:var(--a)}
.bt-st{display:grid;grid-template-columns:repeat(6,1fr);gap:3px;margin:4px 0 6px} .bt-st i{height:8px;border-radius:3px;background:color-mix(in srgb,var(--mc-text-3) 28%,transparent)} .bt-st i[data-on="1"]{background:color-mix(in srgb,var(--a) 45%,var(--mc-bg-1))} .bt-st i[data-on="2"]{background:var(--a)}
.bt-note{width:100%;min-height:64px;font:inherit;font-size:13px;color:var(--mc-text-1);background:var(--mc-bg-1);border:1px solid var(--line);border-radius:8px;padding:8px 10px;resize:vertical}
.bt-empty{padding:14px 16px;border-top:1px solid var(--line);color:var(--mc-text-2)}
.bt-leg{display:flex;gap:6px 16px;flex-wrap:wrap;align-items:center;font-size:12.5px;color:var(--mc-text-2);margin:0 0 12px} .bt-leg .bt-s{gap:6px}
.bt .rb-card ul{margin:0 0 10px;padding-left:18px} .bt .rb-card li{margin-bottom:5px;max-width:84ch}
@media (max-width:1330px){.bt .bt-g{grid-template-columns:minmax(140px,1.2fr) 66px minmax(150px,1.4fr) minmax(170px,1.8fr) 236px}.bt .bt-g>.c2{display:none}}
@media (max-width:900px){.rb.bt .rb-kpi{grid-template-columns:repeat(2,minmax(0,1fr))}.rb.bt .rb-kpi>*:nth-child(n){grid-column:auto;border-top:1px solid var(--line);border-left:1px solid var(--line)}.rb.bt .rb-kpi>*:nth-child(odd){border-left:0}.rb.bt .rb-kpi>*:nth-child(-n+2){border-top:0}
.bt .bt-g.rb-hd{display:none} .rb-m .bt-s{margin-top:8px} .bt-mc{display:flex;gap:14px;align-items:flex-start;margin-top:8px} .bt .bt-mc .bt-w{margin-top:0} .bt .bt-mc .bt-p{align-items:flex-start!important;min-width:64px} .bt-s i{width:24px;height:24px} .rb-m .bt-w{margin-top:8px} .bt-note{font-size:16px} .bt-q label{min-height:40px}}
`;
