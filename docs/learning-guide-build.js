const fs=require('fs');
const {Document,Packer,Paragraph,TextRun,HeadingLevel,Table,TableRow,TableCell,WidthType,ShadingType,AlignmentType,LevelFormat,PageBreak,BorderStyle,Footer,PageNumber}=require('docx');
const F='Arial';
const P=(t,o={})=>new Paragraph({spacing:{after:100},...o,children:Array.isArray(t)?t:[new TextRun({text:t,font:F,size:22,...(o.run||{})})]});
const B=(parts)=>new Paragraph({spacing:{after:100},children:parts.map(p=>typeof p==='string'?new TextRun({text:p,font:F,size:22}):new TextRun({font:F,size:22,...p}))});
const H1=t=>new Paragraph({heading:HeadingLevel.HEADING_1,pageBreakBefore:true,children:[new TextRun(t)]});
const H2=t=>new Paragraph({heading:HeadingLevel.HEADING_2,children:[new TextRun(t)]});
const L=(t)=>new Paragraph({numbering:{reference:'b',level:0},spacing:{after:60},children:(Array.isArray(t)?t:[t]).map(p=>typeof p==='string'?new TextRun({text:p,font:F,size:22}):new TextRun({font:F,size:22,...p}))});
const EX=(title,lines)=>{const w=9360;return new Table({width:{size:w,type:WidthType.DXA},columnWidths:[w],rows:[new TableRow({children:[new TableCell({width:{size:w,type:WidthType.DXA},shading:{type:ShadingType.CLEAR,fill:'EEF5FF'},margins:{top:100,bottom:100,left:160,right:160},borders:{top:{style:BorderStyle.SINGLE,size:6,color:'2563EB'},bottom:{style:BorderStyle.SINGLE,size:6,color:'2563EB'},left:{style:BorderStyle.SINGLE,size:6,color:'2563EB'},right:{style:BorderStyle.SINGLE,size:6,color:'2563EB'}},children:[new Paragraph({spacing:{after:60},children:[new TextRun({text:'Worked example — '+title,font:F,size:21,bold:true,color:'1D4ED8'})]}),...lines.map(l=>new Paragraph({spacing:{after:40},children:[new TextRun({text:l,font:F,size:21})]}))]})]})]});};
const TBL=(head,rows,widths)=>{const w=widths.reduce((a,b)=>a+b,0);const cell=(t,i,h)=>new TableCell({width:{size:widths[i],type:WidthType.DXA},shading:h?{type:ShadingType.CLEAR,fill:'E5E7EB'}:undefined,margins:{top:60,bottom:60,left:100,right:100},children:[new Paragraph({children:[new TextRun({text:t,font:F,size:20,bold:!!h})]})]});
 return new Table({width:{size:w,type:WidthType.DXA},columnWidths:widths,rows:[new TableRow({tableHeader:true,children:head.map((t,i)=>cell(t,i,true))}),...rows.map(r=>new TableRow({children:r.map((t,i)=>cell(t,i,false))}))]});};
const SP=()=>new Paragraph({spacing:{after:80},children:[]});
const BR=()=>new Paragraph({children:[new PageBreak()]});

const c=[];
c.push(new Paragraph({heading:HeadingLevel.TITLE,children:[new TextRun('What to Know Even When It Is Automated')]}));
c.push(P('A 10-page guide to the ideas behind Market Cockpit — guidance, valuation, quality, events and charts — in plain English with worked examples.',{run:{italics:true,color:'4B5563'}}));
c.push(P('Why read this: the app does the collecting and the maths. You still make the final call. These are the ideas you need to judge whether a number on screen makes sense, and when to ignore it.'));
c.push(H2('How to use this guide'));
c.push(L('Read one section a day. Each ends with a worked example you can repeat on a real company in the app.'));
c.push(L('The glossary on the last page has every key term in one line.'));
c.push(L('Nothing here is a forecast or advice. It is a checklist for thinking.'));

c.push(H1('1. Reading management guidance'));
c.push(P('Guidance is what management says the company will do: sales, profit, margins, orders or capacity, usually for the next year (FY27 = April 2026 to March 2027 in India). It is the single most useful forward signal for small and mid caps, because few analysts cover them.'));
c.push(H2('Four questions for every guide'));
c.push(L([{text:'Stated or worked out? ',bold:true},'"We will grow 30%" is stated. "₹950 Cr next year" against ₹654 Cr this year is worked out (45%). Stated is stronger; worked-out depends on using the right base year.']));
c.push(L([{text:'Which measure? ',bold:true},'Revenue, EBITDA or profit (PAT). Profit guidance moves the share price more, but revenue guidance is easier to check.']));
c.push(L([{text:'One year or several? ',bold:true},'"30% this year" and "30% a year for 3 years (CAGR)" are very different promises. A 3-year CAGR of 30% means about 2.2× in total.']));
c.push(L([{text:'Whole company or one part? ',bold:true},'A segment growing 60% inside a company growing 12% is not company growth. The app holds such figures back ("Not used as company growth").']));
c.push(H2('Ranges and plus signs'));
c.push(P('Use the middle of a range (30–35% → 32.5%). Treat "30%+" as 30%. A wide range (20–50%) means management itself is unsure; give it less weight.'));
c.push(EX('turning an amount into growth',['Kanohar guides ₹950 Cr revenue for FY27. FY26 revenue was ₹654 Cr.','Growth = 950 ÷ 654 − 1 = 45.3%.','Check the base: if ₹654 Cr was a part-year or included a merger, the 45% is wrong. Always confirm the base year in the document.']));

c.push(H1('2. Is the company delivering? (the most important check)'));
c.push(P('A guide is a promise. The quarters reported after it are the proof. Professional guidance investors watch one number: the year-to-date growth against the guided rate.'));
c.push(TBL(['Status','Meaning','What it usually leads to'],[
 ['Ahead of guide','Year-to-date growth beats the guide by 5+ points','A raise later in the year — the classic multibagger set-up'],
 ['On track','Within about 5 points of the guide','Guidance met; the market keeps trust'],
 ['Behind','Needs a clear step-up in the remaining quarters','Watch closely; often a quiet "second half" story'],
 ['Far behind','Needs far more than the current pace','A cut is likely; avoid new money']],[2000,3700,3660]));
c.push(SP());
c.push(EX('growth still needed',['Guide: FY27 revenue +40%. FY26 revenue ₹400 Cr → target ₹560 Cr.','H1 FY27 (two quarters) = ₹200 Cr vs ₹160 Cr last year → +25% so far.','Last year\'s H2 = ₹240 Cr. Needed in H2 FY27 = 560 − 200 = ₹360 Cr → +50% vs last year\'s H2.','Doing +25%, needs +50%: far behind. Unless orders or a new plant explain a big H2, expect a cut.']));
c.push(P('In the app: Guidance → Focus list → Decision column shows this as ▲ Ahead / ● On track / ▼ Behind, with the numbers.'));

c.push(H1('3. Freshness — old guidance must be re-confirmed'));
c.push(P('Indian companies hold a results call every quarter. A guide given in August is 4 months old by December, and a newer call has happened since. Management may have repeated it, raised it, or quietly stopped mentioning it — and silence is often a warning.'));
c.push(L('Under 45 days: current.'));
c.push(L('45–90 days: still usable, but check the latest quarter\'s numbers.'));
c.push(L('Over 75–90 days, or a newer results quarter out: re-confirm. Read the newest transcript (or let the 🤖 AI check read it) before acting.'));
c.push(P('A raise vs a repeat vs a cut: a raise changes the old figure upward (check both numbers in the company\'s own filing). A repeat ("we maintain 30%") is neutral-to-good. A small raise under 5% is real but weak. A cut, or a target pushed out a year, is the strongest negative signal.'));

c.push(H1('4. Valuation — what the price already assumes'));
c.push(TBL(['Measure','Formula','How to read it'],[
 ['P/E','Price ÷ earnings per share (or market cap ÷ profit)','Years of today\'s profit you pay. 20 = cheap for a fast grower, 80+ = a lot must go right'],
 ['Forward P/E','Price ÷ next year\'s expected EPS','Lower than P/E when profit grows'],
 ['PEG','P/E ÷ guided growth (%)','Under 1 cheap for the growth · 1–1.5 fair · above 2.5 the price assumes more than the guide'],
 ['P/S','Market cap ÷ sales','For loss-making or thin-margin firms'],
 ['EV/EBITDA','(Market cap + debt − cash) ÷ EBITDA','Compares firms with different debt'],
 ['Fair value band','Bear / base / bull price from guided growth and a sector multiple','A range, not a target. Within ±15% = "near fair value"']],[1700,3400,4260]));
c.push(SP());
c.push(EX('PEG',['Stock at P/E 30, guides 40% profit growth → PEG = 30 ÷ 40 = 0.75 → cheap for the growth.','Another at P/E 120 guiding 50% → PEG 2.4 → the market already pays for most of the plan; a small miss can mean a big fall.']));
c.push(P('Rule of thumb: great guidance at a stretched price is a "good company, wait for price" — not a skip. Put it on a watchlist and wait for a pullback or for earnings to catch up.'));

c.push(H1('5. Quality — can the business carry the plan?'));
c.push(P('The Sky Gold score asks whether the business already shows the qualities a big plan needs. Learn what each check means:'));
c.push(TBL(['Check','Good level','Why it matters'],[
 ['Sales already growing','20%+','Customers first; plans without current growth are hopes'],
 ['Operating margin (OPM)','Steady or rising','Falling margins while growing = buying growth'],
 ['ROCE','15–20%+','Profit per rupee of capital; high ROCE can fund growth itself'],
 ['CFO / PAT','0.8× or more','Cash from operations should follow profit; low = paper profits'],
 ['Debt / equity','Under 0.5','High debt turns a slowdown into a crisis'],
 ['Promoter holding','Stable or rising, no pledge','Promoters selling or pledging is a red flag'],
 ['Other income','Small share of profit','Profit should come from the business, not interest or one-offs'],
 ['Share count','Stable','Big new issues (QIP, warrants) dilute your share']],[2300,1900,5160]));
c.push(SP());
c.push(EX('CFO / PAT',['Net profit ₹100 Cr, cash from operations ₹40 Cr → 0.4×.','Where did the other ₹60 Cr go? Usually receivables (customers not paying) or inventory. If it repeats for two years, trust the cash, not the profit.']));

c.push(H1('6. Events and the market\'s answer'));
c.push(P('Every official filing (results, orders, ratings, deals, insider trades) is an event. What matters is how the stock answered it. The Command Center Events panel shows this for two years.'));
c.push(L([{text:'Gap: ',bold:true},'open vs the previous close. A big gap up on results = the news was better than expected.']));
c.push(L([{text:'Day / 5D / 20D: ',bold:true},'the move on the reaction day, and 5 and 20 sessions later. If the 20D keeps rising after good results, that is post-earnings drift — the market slowly catching up.']));
c.push(L([{text:'Vol×: ',bold:true},'volume vs the 50-day average. 2× or more = institutions acting.']));
c.push(L([{text:'After the close: ',bold:true},'a filing at 6:30 pm is answered by the next session, not that day.']));
c.push(L([{text:'Unexplained moves: ',bold:true},'a big move on heavy volume with no filing = news, a block deal, or something not yet public. Look before you act.']));
c.push(EX('reading a results pattern',['Last 6 results days: 5 of 6 up, average +4%, average 20D +9%.','Meaning: the market has rewarded this company\'s results consistently. It is context, not a forecast — but a sharp fall on the next results day breaks the pattern and deserves attention.']));

c.push(H1('7. Chart terms you need'));
c.push(TBL(['Term','Plain meaning'],[
 ['Stage 1–4 (Weinstein)','1 base (sideways) · 2 uptrend (above a rising 30-week line) · 3 top · 4 downtrend. Buy in Stage 2, avoid Stage 4'],
 ['50 / 200-day average','Average closing price; price above a rising 200-day line = long-term uptrend'],
 ['Relative strength (RS)','How the stock did against the market; RS 80+ = better than 80% of stocks'],
 ['Base and pivot','A sideways period; the pivot is the top of the base. A close above it on volume = breakout'],
 ['VCP','Volatility contraction: each pullback in the base smaller than the last — sellers drying up'],
 ['ADR / ATR','Average daily range / true range: how much it normally moves in a day; used to set stops'],
 ['Extended','Far above the 50-day line (7+ ATR); good stock, bad entry — wait for a pullback'],
 ['Distribution day','Index down on higher volume — institutions selling; many in a few weeks = caution']],[2600,6760]));

c.push(H1('8. Turning research into a position'));
c.push(P('A simple, repeatable plan matters more than a perfect pick.'));
c.push(L([{text:'Starter (about a third): ',bold:true},'when guidance is current, delivery is on track, quality is good and the price is not stretched.']));
c.push(L([{text:'Add (a third): ',bold:true},'when the next quarter keeps the guided pace.']));
c.push(L([{text:'Full size: ',bold:true},'after the company meets or raises its guide.']));
c.push(L([{text:'Exit triggers (write them down before buying): ',bold:true},'guidance cut; two quarters well behind; cash stops following profit; promoter selling or pledging; Stage 4 on the weekly chart.']));
c.push(EX('sizing at 1% risk',['Account ₹50 lakh. You accept losing 1% = ₹50,000 if wrong.','Entry ₹500, stop ₹460 (8% below).','Position = 50,000 ÷ 40 = 1,250 shares = ₹6.25 lakh (12.5% of the account).','A tighter stop allows a bigger position; a wider stop, a smaller one.']));

c.push(H1('9. A daily routine with the app'));
c.push(TBL(['When','Where','What to look for'],[
 ['Morning','Today hub / Best Picks','Market regime; names with two or more independent signals'],
 ['Results season','Earnings Ops, Conviction Beats','BLOCKBUSTER / STRONG grades; check they are not already up 40% in 3 months'],
 ['Weekly','Guidance → Focus list','★ Top setups; "Re-confirm" names — read their newest call'],
 ['Before any buy','Command Center','Stage, RS, entry not extended, Events panel reactions, next results date'],
 ['Weekly','My Book / Portfolio Catalysts','Holdings behind plan or with a broken thesis']],[1700,2800,4860]));
c.push(SP());
c.push(H2('What never to automate'));
c.push(L('The final buy / sell decision.'));
c.push(L('Reading the newest call yourself for your top 3–5 names — tone, hesitation and what is NOT said matter.'));
c.push(L('Checking one source document when a number looks too good (a 400% growth is almost always a wrong base).'));

c.push(H1('10. Glossary — one line each'));
const g=[['Guidance','Management\'s own forecast for a future period'],['CAGR','Compound annual growth rate: the steady yearly rate over several years'],['YoY / QoQ','Versus the same period last year / versus the previous quarter'],['TTM','Trailing twelve months: the last four quarters added up'],['FY27','India: April 2026 – March 2027'],['EBITDA','Profit before interest, tax, depreciation and amortisation'],['PAT','Profit after tax (net profit)'],['EPS','Profit per share'],['OPM','Operating profit margin: operating profit ÷ sales'],['ROCE / ROE','Return on capital employed / on shareholders\' equity'],['CFO / FCF','Cash from operations / free cash flow (CFO minus capex)'],['D/E','Debt ÷ equity'],['Market cap','Price × shares. India small < ₹5,000 Cr, mid to ₹30,000 Cr (app\'s band)'],['Promoter / pledge','Founding owners / their shares given as loan security'],['QIP / preferential','Selling new shares to institutions / to chosen buyers'],['Reg 30 / 8-K','Indian / US rule that material events must be filed promptly'],['Concall / transcript','Results conference call / its written record'],['Order book, book-to-bill','Orders not yet executed / new orders ÷ revenue'],['Capacity utilisation','Output ÷ maximum output; near 80%+ often means new capex'],['Post-earnings drift','A stock keeps moving in the direction of a results surprise for weeks'],['Beat and raise','Results above expectations and guidance raised — the strongest pattern']];
c.push(TBL(['Term','Meaning'],g,[2600,6760]));

const doc=new Document({creator:'Market Cockpit',title:'What to Know Even When It Is Automated',
 styles:{default:{document:{run:{font:F,size:22}}},paragraphStyles:[
  {id:'Title',name:'Title',basedOn:'Normal',run:{font:F,size:40,bold:true,color:'111827'},paragraph:{spacing:{before:0,after:120},keepNext:true}},
  {id:'Heading1',name:'Heading 1',basedOn:'Normal',next:'Normal',quickFormat:true,run:{font:F,size:30,bold:true,color:'1D4ED8'},paragraph:{spacing:{before:300,after:120},keepNext:true,outlineLevel:0}},
  {id:'Heading2',name:'Heading 2',basedOn:'Normal',next:'Normal',quickFormat:true,run:{font:F,size:24,bold:true,color:'111827'},paragraph:{spacing:{before:180,after:80},keepNext:true,outlineLevel:1}}]},
 numbering:{config:[{reference:'b',levels:[{level:0,format:LevelFormat.BULLET,text:'•',alignment:AlignmentType.LEFT,style:{paragraph:{indent:{left:540,hanging:270}}}}]}]},
 sections:[{properties:{page:{margin:{top:1200,bottom:1200,left:1300,right:1300}}},
  footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.CENTER,children:[new TextRun({text:'Market Cockpit learning guide · page ',font:F,size:16,color:'6B7280'}),new TextRun({children:[PageNumber.CURRENT],font:F,size:16,color:'6B7280'})]})]})},
  children:c}]});
Packer.toBuffer(doc).then(b=>fs.writeFileSync('MarketCockpit_Learning_Guide.docx',b));
