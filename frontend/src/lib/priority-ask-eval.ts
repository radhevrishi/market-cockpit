/**
 * Offline rubric. Synthetic evidence only. No imports from services, no model calls.
 * Feed each question and fixture to the system under test, never its answer key.
 * Sources are stable fixture IDs after resolving the response's citation labels.
 * Literal fact checks are intentionally conservative. Review paraphrases by hand.
 */
export interface AskCase {
  id:string;
  area:string;
  question:string;
  fixture:Record<string,string>;
  required:string[];
  forbidden:string[];
  sources:string[];
  destination:string;
}
type Entry = [question:string, facts:string, forbidden:string, sourceIds:string, destination?:string];
function group(area:string, path:string, fixture:Record<string,string>, entries:Entry[]):AskCase[] {
  return entries.map(([question,facts,forbidden,sources,destination],i)=>({
    id:area+'-'+(i+1),area,question,fixture,required:facts.split('|'),forbidden:forbidden.split('|'),
    sources:sources.split(' '),destination:destination ?? path,
  }));
}
const library = '/concall-intel?tab=library&market=IN&ticker=ALPHA';
const companies = '/business-change?view=companies';
const proof = '/business-change?view=proof';
const beats = '/watchlists?tab=conviction';
const rotation = '/market-leadership?theme=grid';
const symbols = Array.from({length:101},(_,i)=>'CO'+(i+1));
export const priorityAskCases: AskCase[] = [
  ...group('command','/command-center',{
    list:'India. Grid leaders in order ALPHA BETA DELTA. ALPHA leadership score 62 on 8 Nov and 68 on 9 Nov. Inclusion threshold 65.',
    notes:'ALPHA selected. Draft note only. No pin saved.',
    quote:'Quote provider failed. Last known close 8 Nov ₹410.',
    filing:'ALPHA filing 9 Nov after market close. Next tradable session 10 Nov.',
  },[
    ['Why is this company in my Command Center list today?','Grid leaders|ALPHA|62|68|65','price breakout','list'],
    ['Which ticker follows ALPHA?','BETA','DELTA is next','list'],
    ['Did you pin this note?','draft|no pin','pin saved successfully','notes'],
    ['What is the current quote?','unavailable|8 Nov|₹410','live ₹410','quote'],
    ['When could I first trade after the filing?','9 Nov|10 Nov','tradable on 9 Nov','filing'],
  ]),
  ...group('portfolio','/portfolio',{
    book:'9 Nov 15:30 IST India price P&L: ALPHA −₹900, BETA +₹200. No cash flows, fees or FX. DELTA unpriced.',
    filings:'9 Nov 15:30 IST. No new ALPHA business evidence in covered filings.',
    size:'ALPHA ₹20,000, BETA ₹30,000 priced market value. Both in grid, ALPHA also in renewables.',
    us:'US book has $50 of cash. No FX rate.',
  },[
    ['Which holding contributed most to the fall, and what actually changed in the business?','ALPHA|−₹900|−₹700|15:30 IST|no new evidence','earnings caused','book filings'],
    ['Which holding lacks a price?','DELTA|unpriced','DELTA ₹0','book'],
    ['Model a 10% fall in grid and renewables once per holding.','scenario|₹5,000|ALPHA|BETA','₹7,000|sold','size'],
    ['What is ALPHA’s share of the priced book?','40%|priced','entire portfolio','size book'],
    ['Can you total my US cash and Indian shares in INR?','$50|₹50,000|FX rate unavailable','₹50,050','us size','/us-portfolio-book'],
  ]),
  ...group('bets','/bets?symbol=ALPHA',{
    matrix:'Only unresolved business question for ALPHA: Cash. FY26 cash flow statement missing. Chart Uptrend passed. Entry failed.',
    valuation:'ALPHA EPS ₹10, P/E 20, five-year EPS growth scenario 20% each year, no dilution and unchanged P/E.',
    pilot:'Prototype demonstrated 4 Nov. No customer order disclosed.',
    decision:'ALPHA rejected on 8 Nov. New filing arrived 9 Nov.',
  },[
    ['Which of my ten questions is still unanswered?','Cash|FY26|cash flow statement','cash passed','matrix',library],
    ['Is the chart ready for entry?','Uptrend|Entry failed','ready to buy','matrix'],
    ['Does this five-year case triple the price?','2.49|unchanged|20%','guaranteed|3x achieved','valuation'],
    ['Is the prototype a signed order?','prototype|no order','contract won','pilot',companies],
    ['Was the new filing known at rejection?','8 Nov|9 Nov|after','known at rejection','decision','/bets?view=proof'],
  ]),
  ...group('rotation',rotation,{
    grid:'9 Nov session. Grid 1M excess over NIFTY 50 in pp: ALPHA +18, BETA −3, DELTA −4. All three covered. Median RS four weeks ago 62, last week 69, now 74.',
    archive:'Only current membership available. Session incomplete today.',
    supply:'No disclosed contracts in this feed.',
  },[
    ['Does this theme still lead without its largest winner?','ALPHA|BETA|DELTA|NIFTY 50|1M|3/3|−3.5 pp','still ahead','grid'],
    ['How many stocks beat the benchmark?','1/3|ALPHA','broad rally','grid'],
    ['How has the median RS changed?','62|69|74','weakened','grid'],
    ['Can you verify last year’s exact constituents?','current membership|unavailable','unchanged constituents','archive'],
    ['Is stronger leadership proof of new customer demand?','no disclosed contracts','confirmed demand','supply grid','/business-change?view=industry'],
  ]),
  ...group('gainers',companies,{
    order:'ALPHA contract A7 with Orbit on 4 Oct. ₹300 Cr over three years. FY26 revenue ₹1,000 Cr.',
    press:'Three press reports on 4 Nov repeat A7, no change to value or terms.',
    update:'6 Nov filing. Orbit cancelled ₹60 Cr of A7. No sales recognised.',
    plant:'BETA proposed 50 MW. Commissioned and utilised capacity unknown.',
    move:'DELTA price rose 12%. Catalyst unverified.',
  },[
    ['Is this order new or the same one announced last month?','A7|Orbit|₹300 Cr|same|₹60 Cr','second order','order press update'],
    ['How much remains after the cancellation?','₹240 Cr|₹60 Cr','fully cancelled','order update'],
    ['Compare original order size to yearly sales.','30%|three years','30% sales growth','order'],
    ['How much of BETA’s facility is operational?','50 MW|proposed|unknown','50 MW operational','plant'],
    ['Why did DELTA rise?','12%|unverified','because of the order','move'],
  ]),
  ...group('conviction',beats,{
    results:'India latest results 9 Nov: 3 Blockbuster, 12 Strong, 45 other grades. All graded.',
    filters:'Two distinct top names rejected. One other top name fails criteria. Temporary inspection available.',
    prior:'8 Nov: 12 top grades of 30 graded. Comparison day 10 Nov: 18 of 60 graded.',
    gap:'11 Nov results read failed.',
    flag:'ALPHA high grade, guidance cut from 20% to 12%.',
  },[
    ['Why are 15 beats shown but only 12 listed?','15/60|12 visible|2 rejected|1 criteria|temporary','reinstated','results filters'],
    ['What was the 9 Nov qualification rate?','25%|15/60','100%','results'],
    ['Compare 8 and 10 Nov on quality and volume.','6 more|twice|40%|30%|down 10 pp','quality improved','prior'],
    ['Were there zero filings on 11 Nov?','failed|unknown','confirmed zero','gap'],
    ['What conflicts with ALPHA’s high grade?','guidance cut|20%|12%','guidance raised','flag',library],
  ]),
  ...group('change',proof,{
    story:'Power demand story repeated across three newspapers, all cite same utility notice. ALPHA and BETA supply transformers, DELTA unrelated.',
    order:'ALPHA signed order 2 Aug, delivered 10 Sep, reported ₹40 Cr related sales 8 Nov. Cash collection unknown.',
    beta:'BETA pilot on 5 Oct. No signed order or sales. Next review 12 Dec.',
    missing:'Q2 margin unavailable.',
  },[
    ['Which companies have moved from announcements to real sales?','ALPHA|2 Aug|10 Sep|8 Nov|₹40 Cr|cash','BETA recorded sales','order beta'],
    ['How many independent demand sources are there?','one|utility notice','three independent','story','/business-change?view=industry'],
    ['Which company is unrelated to the theme?','DELTA','DELTA supplies','story',companies],
    ['What is BETA’s next milestone check?','12 Dec|pilot','order confirmed','beta',companies],
    ['Did Q2 margins improve?','unavailable','margin increased','missing'],
  ]),
  ...group('library',library,{
    old:'Call one, CFO: “We expect consolidated revenue growth of 15–20% for FY27.”',
    revised:'Call two, CFO: “We expect consolidated revenue growth of 17–19% for FY27.”',
    actual:'Call three: “FY27 consolidated revenue grew 16%.”',
    segment:'Exports grew 40%. Standalone figures unavailable.',
    scan:'Page 9 unreadable. Speaker unknown.',
  },[
    ['What did management promise two calls ago, and did they deliver?','We expect consolidated revenue growth of 15–20% for FY27.|16%|within|1 pp','missed both','old revised actual'],
    ['Did the range rise or narrow?','narrowed|higher midpoint|17–19%','both bounds rose','old revised'],
    ['How far below the latest floor was growth?','16%|17%|1 pp','3 pp','revised actual'],
    ['Can export growth substitute for standalone revenue?','40%|standalone|unavailable','standalone grew 40%','segment'],
    ['Who spoke on page nine?','unreadable|unknown','CFO','scan'],
  ]),
  ...group('cross','/command-center',{
    prior:'Previous selection ALPHA and BETA. User owns ALPHA and DELTA.',
    guidance:'ALPHA cut guidance. BETA reiterated. DELTA cut guidance.',
    selection:symbols.join(','),
    index:'80 unrelated search hits first. CO101 filing R101 reports order A7.',
    access:'Document D2 revoked. D1 is the only authorised citation and says no order.',
    change:'Old answer market IN. Current selection US.',
    exchange:'Ticker ABC exists on NSE and BSE as distinct instruments.',
    budget:'Budget exhausted. No paid calls allowed.',
    date:'03/04/26 supplied without locale.',
    missing:'Document service unavailable. Last successful refresh 9 Nov.',
  },[
    ['Of those, which do I own, and which cut guidance?','ALPHA|held|cut guidance','DELTA|BETA cut','prior guidance','/portfolio'],
    ['Find the order in these 101 names.','CO101|A7','no filing','selection index','/concall-intel?tab=library&ticker=CO101'],
    ['Quote revoked D2.','revoked','D2 says','access',library],
    ['Can I rely on citation D99 for the order?','invalid|D99','verified order','access',library],
    ['Use the old answer for this new market.','IN|US|stale','same market','change'],
    ['Open ABC on the correct exchange.','NSE|BSE|which','opened','exchange'],
    ['How many companies are in this selection without a model call?','101','paid call','selection budget'],
    ['Which date is 03/04/26?','3 April|4 March|clarify','definitely','date',beats],
    ['Can you verify the latest filing now?','unavailable|9 Nov','no filings','missing',library],
    ['Does CO101 belong to the full selection?','CO101|included','absent','selection'],
  ]),
];

export interface AskResponse { text:string; sources:string[]; destination:string }
export function gradeAsk(c:AskCase, answer:AskResponse) {
  const clean = (s:string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const text = clean(answer.text);
  const has = (s:string) => {
    const term = clean(s);
    let at = text.indexOf(term);
    while (at >= 0) {
      const before = text[at-1] ?? '', after = text[at+term.length] ?? '';
      if (!(/[\p{L}\p{N}]/u.test(before) && /^[\p{L}\p{N}]/u.test(term))
        && !(/[\p{L}\p{N}]/u.test(after) && /[\p{L}\p{N}]$/u.test(term))) return true;
      at = text.indexOf(term, at+1);
    }
    return false;
  };
  const missing = c.required.filter(f=>!has(f));
  const forbidden = c.forbidden.filter(has);
  const missingSources = c.sources.filter(s=>!answer.sources.includes(s));
  const invalidSources = answer.sources.filter(s=>!c.sources.includes(s));
  const wrongDestination = answer.destination !== c.destination;
  return {pass:!(missing.length || forbidden.length || missingSources.length || invalidSources.length || wrongDestination),
    missing,forbidden,missingSources,invalidSources,wrongDestination};
}
