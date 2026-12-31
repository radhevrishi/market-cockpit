// Reviewed paraphrases of public calls with no readable issuer copy in the
// primary index. Dates are the calls, not the later exchange notifications.
// Never use these for speaker scoring, delivery or a new commitment.
export const secondaryCalls=[
 {ticker:'UNIONBANK',day:'2026-10-19',url:'https://assets.stockscans.in/docs/as-382a980896855f7ca594e0df.pdf',pages:21,
  facts:['Q2 net profit was INR 5,537 crore. Operating profit was INR 8,108 crore, up 18.99% YoY (p. 1).']},
 {ticker:'ADANIPORTS',day:'2026-10-28',url:'https://assets.stockscans.in/docs/as-7d13502562525076b31e965e.pdf',pages:16,
  facts:['Consolidated revenue grew 24% YoY to INR 11,340 crore. EBITDA increased 23% to INR 6,807 crore (p. 1).','Management described a gain in liquid cargo market share. This is a segment claim without a quantified change (p. 7).'],lead:13},
 {ticker:'WELCORP',day:'2026-10-30',url:'https://assets.stockscans.in/docs/as-1d0f8d48a2d150789bccc98e.pdf',pages:19,
  facts:['Q2 EBITDA was INR 782 crore, up 25% YoY. H1 EBITDA was INR 1,538 crore, up 30% YoY (p. 1).']}
];
const urls=new Set(secondaryCalls.map(x=>x.url));
export const isSecondary=(url:string)=>urls.has(url);
