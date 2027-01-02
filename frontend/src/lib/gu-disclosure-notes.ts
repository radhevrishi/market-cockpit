/** Dated research notes. These annotate searches and excluded statements only.
 * They are deliberately never inputs to the ranking, guidance or delivery engine. */
const nse='https://nsearchives.nseindia.in/corporate/';
const bse='https://www.bseindia.com/stockinfo/AnnPdfOpen.aspx?Pname=';
type Note={ticker:string;company:string;date:string;label:string;why:string;next:string;links:[string,string][]};
const notes:Note[]=[
  {ticker:'MACPOWER',company:'Macpower CNC Machines',date:'2026-10-30',label:'FY27 revenue · +35%',
   why:'The written outlook specifies revenue. The call mentions about 30% alongside machine deliveries and 25–30% over three years. Q1 was 30-plus, so 5 pp is a comparison with the floor.',
   next:'Compare FY27 sales with the 35% forecast. Check machine volumes separately.',
   links:[['Q2 deck p. 10',nse+'MACPOWER_27102026111147_Investor_Presentation_Q2FY27.pdf#page=10'],
     ['Q2 call pp. 5–6',nse+'MACPOWER_30102026150000_Q2H1FY27_Conference_Call_dated_27102026_Transcript.pdf#page=5'],
     ['Q1 call p. 4',nse+'MACPOWER_04082026181859_Q1FY27_Conference_Call_dated_30_07_2026_Transcript.pdf#page=4']]},
  {ticker:'MARKOLINES',company:'Markolines Pavement Technologies',date:'2026-12-19',label:'Three-year growth · 25–30% a year',
   why:'The December statement puts annual growth at 25–30%. The ₹1,000 Cr goal also depends on amalgamation. Its implied 42.2% uses a different business base.',
   next:'Check sales on a consistent post-merger basis.',
   links:[['December outlook',bse+'d27df3b4-f852-40df-9090-d71a8fead770.pdf'],['Call p. 10',nse+'MPTL2002_25112026150420_TranscriptPostEarningsCall191126.pdf#page=10']]},
  {ticker:'TIERAMET',company:'Tieramet',date:'2026-12-11',label:'FY26–30 revenue · 20.5% CAGR calculated',
   why:'Restated FY26 sales of ₹2,372 Cr to the FY30 target of ₹5,000 Cr imply 20.5% a year. A fivefold increase came from a question.',
   next:'Track annual sales and volume against the FY30 capacity target.',
   links:[['Target p. 5',bse+'ec16f9a5-1db1-4513-b915-05409d105913.pdf#page=5'],['Base p. 9',bse+'ec16f9a5-1db1-4513-b915-05409d105913.pdf#page=9'],['Call p. 9',nse+'TIERAMET_11122026173707_SEIntimationInvestorMeetingTranscriptQ2FY27.pdf#page=9']]},
  {ticker:'SKYGOLD',company:'Sky Gold and Diamonds',date:'2026-12-18',label:'FY30 ambition · sales ₹33,300 Cr and PAT ₹1,800 Cr',
   why:'The shareholder letter labels both figures an ambition and warns that operating cash flow could turn negative. Management had described the ₹945 Cr PAT figure as earlier guidance.',
   next:'Check for a firm forecast with acquisition assumptions and cash requirements.',
   links:[['December letter',bse+'4da6cd84-2fe4-49a3-81e9-197d58b9317e.pdf'],['Call p. 10',nse+'SKYGOLD_05112026145406_Transcript.pdf#page=10']]},
  {ticker:'KROSS',company:'Kross',date:'2026-10-22',label:'45% · export context',
   why:'The 45% follows a discussion of exports. The sentence leaves the measure unspecified.',
   next:'Look for explicit full-year sales growth across the entire company.',
   links:[['Call p. 4',nse+'8910457293_22102026090029_Reg_30_191026_Outcome_writtentranscript.pdf#page=4']]},
  {ticker:'BEML',company:'BEML',date:'2026-12-11',label:'30–40% · analyst question',
   why:'Management answered on EBITDA margin of around 12%. The ₹20,000 Cr aspiration concerns order inflows. A separate 6 November interview summary suggests over 35% sales growth, pending the original answer.',
   next:'Confirm the annual revenue target in an issuer disclosure or the original interview.',
   links:[['Call p. 10',nse+'BEML_11122026173543_Transcript_of_Inestor_meet__1_.pdf#page=10'],['Orders p. 8',nse+'BEML_11122026173543_Transcript_of_Inestor_meet__1_.pdf#page=8'],['Interview index · secondary','https://thewrap.in/india-data/company/BEML']]},
  {ticker:'RACLGEAR',company:'RACL Geartech',date:'2026-12-04',label:'Reversed growth range',
   why:'The earlier range was stated in descending order. The later call discusses the challenge of doubling sales without committing to a 35% annual growth rate.',
   next:'Check for confirmed endpoints and a dated revenue target.',
   links:[['Q1 call p. 18',nse+'RACL1983_01092026194403_Transcript_Intimation_-_Aug_25_-_final.pdf#page=18'],['Q2 filing',bse+'7c6d6343-ea03-4a6a-b46f-0d2560c16099.pdf']]},
  {ticker:'LMW',company:'LMW Lakshmi Machine Works',date:'2026-10-26',label:'50% · division outlook',
   why:'Management described growth in the machine tool division. Applying the same rate to total company sales would overstate the evidence.',
   next:'Check the consolidated FY27 forecast.',
   links:[['Call p. 6',nse+'LAXMIMACH_26102026143735_Transcript.pdf#page=6']]},
  {ticker:'AXISCADES',company:'Axiscades Technologies',date:'2026-11-20',label:'H2 execution · ₹600–720 Cr conditional',
   why:'Management cited supply and acquisition dependencies. An analyst mentioned ₹1,150 Cr for the year. Divestments and acquisitions make the prior sales base unreliable.',
   next:'Check retained revenue and the contribution from acquisitions separately.',
   links:[['H2 range p. 10',nse+'AXISCADES_20112026150512_TranscriptQ2FY27.pdf#page=10'],['Basis p. 12',nse+'AXISCADES_20112026150512_TranscriptQ2FY27.pdf#page=12']]},
];
export function disclosureNotes(market:string,query:string,excluded:Set<string>,asOf:number) {
  if(market==='US'||!Number.isFinite(asOf))return [];
  const term=query.trim().toUpperCase();
  return notes.filter(r=>{
    const released=Date.parse(r.date+'T23:59:59+05:30');
    if(asOf<released)return false;
    return term ? (r.ticker+' '+r.company).toUpperCase().includes(term) :
      excluded.has(r.ticker)&&asOf-released<=180*86400000;
  });
}
