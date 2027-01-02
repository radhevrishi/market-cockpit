import {flagsOf,kindOf} from './normalise';
import {disclosedPair as pair} from './sector-revisions';
import type {GbRecord,GbChange} from './types';

// Page-checked history for statements that need the call's fiscal context
// or a second filing. Never extrapolate this reading onto a later call.
const nse=(file:string,page:number)=>'https://nsearchives.nseindia.in/corporate/'+file+'.pdf#page='+page;
const facilities="We're pleased to announce an upward revision in our guidance. We are now targeting an addition of 65 new facilities during the year, which includes 55 new surgical facilities as against the earlier guidance of 60 facilities, which included 40 surgical centers.";
const renewables='from 10 GW (25 GWh) → 15 GW (50 GWh)';
const renewablesPrior={
  priorSource:{u:nse('ACMECS_29072026204105_InvestorPresentation',21),d:'2026-07-29'},
  priorQuote:'Target to have a portfolio of 10 GW generation capacity and 25 GWh BESS capacity by 2030',
};
const sjs='In light of the global macroeconomic environment, we have recalibrated our FY 2027 revenue growth outlook to 1.2x-1.5x of the growth of the passenger vehicle and motorcycle industry from 1.5x-2x earlier. At the same time, we continue focus on driving cost efficiencies and an improving product mix gives us the confidence to raise our EBITDA margin guidance to 29%-30% from 27%-28% earlier.';
type Disclosure={t:string;n:string;d:string;filed:string;u:string;deck?:boolean;why:string;ch:GbChange[];context?:string};
const disclosures:Disclosure[]=[
  {
    t:'AGARWALEYE',n:"Dr. Agarwal’s Health Care",d:'2026-11-05',filed:'2026-11-11',
    u:nse('DRAGARWALS_11112026151449_C056_Transcript_SE',6),
    ch:[pair('New facilities','FY27','facilities',[60,60],[65,65],facilities),
      pair('New surgical centres','FY27','centres',[40,40],[55,55],facilities)],
    why:'The 55 surgical centres are included in the 65 new facilities. Check openings against the remaining 26 after H1.',
  },
  {
    t:'ACMESOLAR',n:'ACME Solar Holdings',d:'2026-10-28',filed:'2026-10-28',deck:true,
    u:nse('ACMECS_28102026212157_IntimationInvstPresnt',23),
    ch:[{...pair('Renewable generation target','By 2030','GW',[10,10],[15,15],renewables),...renewablesPrior},
      {...pair('Battery storage target','By 2030','GWh',[25,25],[50,50],renewables),...renewablesPrior}],
    context:'By 2030, renewable generation rises from 10 to 15 GW and battery storage from 25 to 50 GWh.',
    why:'Long-term capacity targets. FY27 battery commissioning remains a separate minimum of 12+ GWh on page 5.',
  },
  {
    t:'DDEVPLSTIK',n:'Ddev Plastiks Industries',d:'2026-11-13',filed:'2026-11-16',
    u:nse('DDEVPLASTIKS_16112026144537_Outcome-Transcripts',10),
    ch:[pair('Sales','FY27','Cr',[3340,3340],[3800,3800],
      'So when we say the quarter -- the annual estimates have been revised to INR3,800 crores from INR3,340 crores, we have definitely considered the average increase in the prices as well as the volume target we have considered.','REVENUE')],
    why:'The ₹460 crore increase includes higher prices. Check volumes separately. The revision is calculated from rupee amounts.',
  },
  {
    t:'EBGNG',n:'GNG Electronics',d:'2026-11-03',filed:'2026-11-09',
    u:nse('GNGNSE_09112026140429_Transcript_of_Q2FY27_Earnings_Call',8),
    ch:[{...pair('Sales growth','FY27','%',[30,30],[40,40],
      'Just I want to move the guidance up. On the top line for this financial year, we should grow by 40% over previous financial year.','REVENUE_GROWTH'),
      priorQuote:'we would like to revise our revenue guidance from earlier 25% to 30%',
      priorSource:{u:nse('GNGNSE_05082026112427_Transcript_of_Q1FY27_Earnings_Call',10),d:'2026-07-30'}}],
    why:'The Q1 call already raised growth to 30%. Page 9 of the Q2 transcript confirms 30% as the baseline for this revision.',
  },
  {
    t:'SIYSIL',n:'Siyaram Silk Mills',d:'2026-10-28',filed:'2026-11-03',
    u:nse('SIYSIL_03112026153821_InvestorMeetTranscript03112026',4),
    ch:[{...pair('Sales growth','FY27','%',[12,12],[14,15],
      'We are also optimistic of the upcoming festive season and it will give a boost to our performance and we also revise our revenue guidance to 14%-15% for this year.','REVENUE_GROWTH'),
      priorQuote:'We have given a guidance earlier in the last quarter of about approximately 12% revenue growth with a 14% kind of EBITDA margin with a drop of 150-odd basis points of the retail business.',
      priorSource:{u:nse('SIYSIL_05082026190717_InvestorMeetTranscript05082026',11),d:'2026-07-31'}}],
    why:'The earlier 12% sales growth target was approximate. The new midpoint is about 2.5 points higher. Check festive demand.',
  },
  {
    t:'SJS',n:'SJS Enterprises',d:'2026-11-05',filed:'2026-11-10',
    u:nse('SJS_10112026143915_IntimationofTranscriptsofInvestorcall',8),
    ch:[pair('EBITDA margin','FY27','%',[27,28],[29,30],sjs,'OP_MARGIN'),
      pair('Revenue growth vs industry','FY27','×',[1.5,2],[1.2,1.5],sjs)],
    why:'The margin target rose, but the growth multiple relative to the passenger vehicle and motorcycle industry fell.',
  },
  {
    t:'MACPOWER',n:'Macpower CNC Machines',d:'2026-10-27',filed:'2026-10-30',
    u:nse('MACPOWER_30102026150000_Q2H1FY27_Conference_Call_dated_27102026_Transcript',5),ch:[],
    context:'I think in last first quarter we committed 30% growth and I think we delivered that growth in quarter 2 and now I am increasing our guidance for this year growth is nearly 35%.',
    why:'FY27 growth is now nearly 35%. Q1 described 30% plus, so the exact size of the increase is unknown.',
  },
  {
    t:'KISSHT',n:'OnEMI Technology Solutions',d:'2026-10-29',filed:'2026-11-04',
    u:nse('ONEMI_04112026152235_Earningscalltranscript_',6),ch:[],
    context:'Given the momentum in the first half, we are raising our FY27 AUM growth guidance from 40% plus to 60% plus.',
    why:'The FY27 AUM growth floor rose 20 percentage points. Neither forecast gives a midpoint.',
  },
  {
    t:'LUMAXIND',n:'Lumax Industries',d:'2026-10-27',filed:'2026-11-03',
    u:nse('LUMAXIND_03112026180036_LIL_Transcript_Q2_FY_27',5),ch:[],
    context:'Also, on the top line, we are revising our guidance from earlier 20% plus to 25% plus for the full year.',
    why:'Management cites a higher growth floor. Check the original range before comparing point estimates.',
  },
  {
    t:'DHOOTTRANS',n:'Dhoot Transmission',d:'2026-11-03',filed:'2026-11-10',
    u:nse('DTL_10112026182338_Dhoot_results_Transcript_signed',3),ch:[],
    context:'On an overall basis, considering all positives, we revise our growth guidance for this year from 30% to more than 40%.',
    why:'Management also discussed a 40–45% band on page 8. Verify acquisition scope before quantifying the change.',
  },
];

export function reviewedRevisions(today:string,first:string):GbRecord[]{
  return disclosures.filter(x=>x.filed<=today).map(({t,n,d,filed,u,deck,ch,why,context})=>{
    const text=context&&!ch.length?[context]:[...new Set(ch.map(c=>c.quote!))];
    return {id:'annual:IN:'+t+':'+d+':'+u.split('#')[0].split('/').pop(),m:'IN',t,n,d,k:context?'CONTEXT':kindOf(ch,'UNSURE'),
      ch:ch.map(c=>({...c})),first,src:{u,primary:true,ty:deck?'RESULTS_RELEASE':'TRANSCRIPT',n:(deck?'Investor deck':'Earnings call')+' · filed '+filed},
      also:context?[context]:[],text,why,fl:flagsOf(text.join(' '),ch)};
  });
}
