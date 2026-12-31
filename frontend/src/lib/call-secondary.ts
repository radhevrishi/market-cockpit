// Reviewed paraphrases of public calls with no readable issuer copy in the
// primary index. Dates are the calls, not the later exchange notifications.
// Never use these for speaker scoring, delivery or a new commitment.
export const secondaryCalls=[
 {ticker:'APOLLOHOSP',day:'2026-11-05',url:'https://assets.stockscans.in/docs/as-5076bd54b7135388a0412a12.pdf',pages:9,
  facts:['Q2 FY27 consolidated revenue was INR 7,615 crore. EBITDA reached INR 1,191 crore with a 15.6% margin (p. 1).','Healthcare services contributed INR 3,900 crore, including INR 135 crore from new hospitals. Occupancy was 73% (p. 2).']},
 {ticker:'AJANTPHARM',day:'2026-10-30',url:'https://assets.stockscans.in/docs/as-31729670da0859b18c83b1d7.pdf',pages:16,
  facts:['Q2 operating revenue reached INR 1,794 crore. EBITDA was INR 543 crore and profit after tax was INR 388 crore (p. 1).']},
 {ticker:'NELCAST',day:'2026-11-03',url:'https://assets.stockscans.in/docs/as-3db232f5591b5d3f8ef85552.pdf',pages:7,
  facts:['Q2 revenue was INR 409.6 crore, including exports of INR 140.9 crore. EBITDA reached INR 36.4 crore (p. 1).']},
 {ticker:'IOC',day:'2026-10-31',url:'https://assets.stockscans.in/docs/as-fce2e87e09f75d85b4c87eeb.pdf',pages:19,
  facts:['Q2 FY27 operating revenue was INR 262,936 crore, compared with INR 275,972 crore the preceding quarter (p. 1).']},
 {ticker:'GAIL',day:'2026-10-30',url:'https://assets.stockscans.in/docs/as-92dfd99e70ec51f69f9a5080.pdf',pages:13,
  facts:['Q2 FY27 natural gas transmission averaged 130.10 million standard cubic metres per day, up from 122.36 in Q1. Gas marketing averaged 97.23 million standard cubic metres per day (p. 1).']},
 {ticker:'UNIONBANK',day:'2026-10-19',url:'https://assets.stockscans.in/docs/as-382a980896855f7ca594e0df.pdf',pages:21,
  facts:['Q2 net profit was INR 5,537 crore. Operating profit was INR 8,108 crore, up 18.99% YoY (p. 1).']},
 {ticker:'ADANIPORTS',day:'2026-10-28',url:'https://assets.stockscans.in/docs/as-7d13502562525076b31e965e.pdf',pages:16,
  facts:['Consolidated revenue grew 24% YoY to INR 11,340 crore. EBITDA increased 23% to INR 6,807 crore (p. 1).','Management described a gain in liquid cargo market share. This is a segment claim without a quantified change (p. 7).'],lead:13},
 {ticker:'WELCORP',day:'2026-10-30',url:'https://assets.stockscans.in/docs/as-1d0f8d48a2d150789bccc98e.pdf',pages:19,
  facts:['Q2 EBITDA was INR 782 crore, up 25% YoY. H1 EBITDA was INR 1,538 crore, up 30% YoY (p. 1).']}
];
const urls=new Set(secondaryCalls.map(x=>x.url));
export const isSecondary=(url:string)=>urls.has(url);
