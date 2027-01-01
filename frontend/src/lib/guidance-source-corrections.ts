// Reviewed earlier disclosure of the same words. A later archive reference
// cannot establish a second announcement or renew the age of this guidance.
const nse='https://nsearchives.nseindia.in/corporate/BBOX_20082026205218_SE_Transcript_Q1FY27.pdf#page=7';
const compact=(s:string)=>s.toLowerCase().replace(/\s+/g,'').replace(/[–—]/g,'-');
const lines:Record<string,string>={
  REVENUE:'Revenue, we should do between INR7,800 crores to INR8,000 crores, which is a growth of 23% to 27%.',
  PAT:'Profit after tax, we are expecting between INR300 crores to INR 325 crores (inadvertently stated - INR325 crores to INR350 crores: to be ignored), a growth of 38% to 50%.',
  EBITDA:'EBITDA, we should do between INR725 crores to INR750 crores (inadvertently stated - INR700 crores to INR725 crores: to be ignored), which is a growth of 27% to 32%.',
};

// Aug 13 call, filed Aug 20. Use the filing date, as elsewhere in the
// guidance universe. A different quote, filing ID or fiscal year is distinct.
export function earlierGuidanceFiling(market:string,ticker:string|null|undefined,period:string,
  metric:string,url:string|null|undefined,date:string|null,quote:string|null|undefined) {
  if(market!=='IN'||!ticker||period!=='FY27'||!date||!url||!quote)return;
  const c=checks[ticker.toUpperCase()];
  if(metric==='REVENUE'&&c?.earlier&&date===c.earlier.archive&&isSource(url,c.id,c.original)&&normal(quote).includes(normal(c.quote))){
    return {date:c.earlier.day,url:fromNse(c.original,c.earlier.page),note:'The August filing already contains this wording. The September record does not establish a new forecast.'};
  }
  if(ticker.toUpperCase()!=='BBOX'||date!=='2026-09-22'||
    !/^https:\/\/www\.bseindia\.com\/xml-data\/corpfiling\/Attach(?:Live|His)\/dbc40c9d-b8a6-4d3a-867b-4c92cb3b2a57\.pdf(?:#page=\d+)?$/i.test(url))return;
  const line=lines[metric];
  if(typeof line!=='string'||compact(quote)!==compact(line))return;
  return {date:'2026-08-20',url:nse, note:'Guidance from the 13 August call, filed on 20 August. The same wording in the September record does not establish a new target.'};
}

// These are observations about individual disclosures, never issuer-wide
// overrides. A new fiscal year, source or statement takes the normal path.
const corp='https://nsearchives.nseindia.in/corporate/';
const fromNse=(file:string,page:number)=>corp+file+'#page='+page;
const normal=(s:string)=>compact(s).replace(/[’‘]/g,"'");
function isSource(url:string,id:string,nseFile:string) {
  const clean=url.split('#')[0].replace('https://nsearchives.nseindia.com/', 'https://nsearchives.nseindia.in/');
  return clean===corp+nseFile || (id!==''&&['His','Live'].some(s=>clean==='https://www.bseindia.com/xml-data/corpfiling/Attach'+s+'/'+id+'.pdf'));
}

const reviews:Record<string,{id:string,file:string,line:string,date:string,reason:string}>={
  KMEW:{
    id:'7816b917-1659-4898-b01f-587f7008ef27',file:'KMEW_16112026182103_Earnings_Call_-_Transcript-s.pdf',date:'2026-11-16',
    line:'First, just to clarify on the guidance',
    reason:'This is a question. On page 12 the CEO uses 60% as a reference and makes 80% conditional on expected order inflows. Do not compare with ₹200 crore.',
  },
  KROSS:{
    id:'4f06fcc5-e797-40ad-bf5d-c519c8c6bad1',file:'8910457293_22102026090029_Reg_30_191026_Outcome_writtentranscript.pdf',date:'2026-10-22',
    line:'Year-on-year, we expect this year to be 45% higher than our previous year.',
    reason:'The 45% remark follows an export discussion on page 4. Management does not identify total company sales as the measure.',
  },
  BEML:{
    id:'e50aa5ac-57f7-4e58-8270-1a555003669d',file:'BEML_11122026173543_Transcript_of_Inestor_meet__1_.pdf',date:'2026-12-11',
    line:'You are aspiring to 30% to 40% kind of growth this year.',
    reason:'An analyst suggested 30–40% growth on page 10. Management discussed margins and did not confirm revenue growth.',
  },
  AXISCADES:{
    id:'44936f02-4f89-4aa7-9026-b10fb97d820d',file:'AXISCADES_20112026150512_TranscriptQ2FY27.pdf',date:'2026-11-20',
    line:'for the full year, we have targeted about 1,150 crores revenue.',
    reason:'An analyst cited ₹1,150 crore. Pages 10–12 explain the figure includes potential acquisitions after divestments. The prior sales base is not comparable.',
  },
  MACPOWER:{
    id:'',file:'MACPOWER_04082026181859_Q1FY27_Conference_Call_dated_30_07_2026_Transcript.pdf',date:'2026-10-30',
    line:'we are - confirm our delivering another year of robust growth and are looking at plus 30%.',
    reason:'The 30 October filing cites nearly 35% growth on page 5 and nearly 30% on page 6 in a unit discussion. Confirm the FY27 sales target.',
  },
};

export function reviewedAnnualIssue(ticker:string|null|undefined,period:string,metric:string,url:string|null|undefined,quote:string|null|undefined,now=new Date()):string|null {
  if(ticker==='WELENT'&&url&&quote&&/REVENUE/.test(metric)&&/medium.term/i.test(period)
    &&isSource(url,'34e05155-e98e-4108-bd68-bb976ec77422','WELENT_23112026102400_Group_upload.pdf')
    &&normal(quote).includes(normal('Drive 20%+ CAGR in the medium term'))&&now.getTime()>=Date.parse('2026-11-23T23:59:59+05:30'))
    return 'The 20%+ on page 24 belongs to Welspun Living. Page 58 gives Welspun Enterprises revenue CAGR of about 15%.';
  if(!ticker||!url||!quote||!/^FY\s*(?:20)?27$/i.test(period)||!/^REVENUE(?:_GROWTH)?$/i.test(metric))return null;
  const r=reviews[ticker.toUpperCase()];
  if(!r?.line||!isSource(url,r.id,r.file)||!normal(quote).includes(normal(r.line)))return null;
  return now.getTime()>=Date.parse(r.date+'T23:59:59+05:30')?r.reason:null;
}

// Match only the original filing and the range as stated. Never back-date a
// new forecast, use the new source as an upgrade, or renew guidance on another basis.
interface Confirmation {
  id:string; original:string; earlier?:{day:string;archive:string;page:number}; quote:string; low:number; high:number;
  date:string; file:string; confirmedPage:number; note:string;
}
const checks:Record<string,Confirmation>={
  KARAMTARA:{
    id:'fc1f6092-a094-4012-b638-23e910212888',original:'9833315135_09102026173828_Intimation_Earning_call_transcript.pdf',
    quote:'for FY27, we endeavor to grow our revenues by 60% to 65% over the last year.',low:60,high:65,
    date:'2026-11-10',file:'9833315135_10112026171352_EC_Transcript.pdf',confirmedPage:7,
    note:'The 10 November filing explicitly kept FY27 revenue growth at 60–65% over FY26.',
  },
  MTARTECH:{
    id:'31540446-ebf5-41a7-954a-4a975f0025bd',original:'MTARTECH_06082026204853_Transcript_sw.pdf',earlier:{day:'2026-08-06',archive:'2026-09-21',page:6},
    quote:'I would like to reiterate our confidence in achieving the guidance given earlier at 80% revenue growth for the current fiscal year with an EBITDA margin of 24% plus-minus 100 basis points',low:80,high:80,
    date:'2026-11-06',file:'MTARTECH_06112026175100_Transcript_sw.pdf',confirmedPage:9,
    note:'On 6 November management retained the 80% revenue goal. It declined to raise that forecast.',
  },
  NPST:{
    id:'0f41063d-d7a5-4d63-9c31-8c361d8a4966',original:'NPST_14082026152137_Transcript_of_Investor_Call_signed.pdf',earlier:{day:'2026-08-14',archive:'2026-09-24',page:5},
    quote:'we gave a guidance of about 60% to 70% growth and that remains unchanged.',low:60,high:70,
    date:'2026-11-16',file:'NPST_16112026185132_SE_Intimation_TRANSCRIPT_OF_EARNINGS_CALL_16112026.pdf',confirmedPage:3,
    note:'The 16 November filing repeats 60–70% growth. The separate multi-year aspiration is excluded.',
  },
  BLUSPRING:{
    id:'86166771-2512-4d0d-bc60-636888c2dfa4',original:'BLUSPRING_02082026211013_Analyst_call.pdf',earlier:{day:'2026-08-02',archive:'2026-09-26',page:11},
    quote:"But I'd like to stick to the guidance of crossing almost INR4,700 crores of revenue, which will at least be a 42% year-on-year growth in revenue",low:42,high:42,
    date:'2026-11-13',file:'BLUSPRING_13112026193902_Earnings_Call_Transcript_Final.pdf',confirmedPage:5,
    note:'The 13 November filing reaffirmed the ₹4,700 crore threshold. The earlier 42% growth floor excludes investment businesses and includes acquisitions.',
  },
};

export function annualConfirmation(ticker:string|null,period:string,metric:string,url:string|null,quote:string,low:number|null,high:number|null,now:Date) {
  const c=ticker&&checks[ticker];
  if(!url||!quote||!c||period!=='FY27'||metric!=='REVENUE'||low!==c.low||(high??low)!==c.high||
    !isSource(url,c.id,c.original)||!normal(quote).includes(normal(c.quote))||!(now.getTime()>=Date.parse(c.date+'T23:59:59+05:30')))return;
  return {date:c.date,url:fromNse(c.file,c.confirmedPage),note:c.note};
}
