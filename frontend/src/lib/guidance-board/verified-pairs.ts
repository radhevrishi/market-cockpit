import { flagsOf, kindOf, measure, mid } from './normalise';
import type { GbChange, GbRecord } from './types';

// A bounded evidence ledger, not company-specific rules for future calls.
// The index is allowed to change. Apply each reading only to the same
// unresolved primary document, date, issuer, period and quoted passage.
// Dates are the public event and the later transcript upload respectively.
type Range = [number, number];
type Target = Range | number;
type Fact = Pick<GbChange, 'm'|'name'|'quote'|'basis'|'yoy'|'scope'|'priorSource'|'priorQuote'> & {
  a: Range; b: Range | null; period?: string; amount?: 'Cr' | '/ton';
};
type Reading = {
  t: string; indexed: string; original: string; marker: string; count: number;
  day: string; filed: string; source: string; facts: Fact[];
  note: string; review?: string; context?: boolean; format?: string; period?: string;
};
const nse = (file: string, page: number) => 'https://nsearchives.nseindia.in/corporate/'+file+'.pdf#page='+page;
const bse = (id: string) => 'https://www.bseindia.com/xml-data/corpfiling/AttachLive/'+id+'.pdf';
const doc = (url: string) => url.split('#')[0].replace('https://nsearchives.nseindia.com/', 'https://nsearchives.nseindia.in/')
  .replace('/corpfiling/AttachHis/', '/corpfiling/AttachLive/');
const range = (n: Target): Range => typeof n === 'number' ? [n,n] : n;
function fact(m: GbChange['m'], name: string, a: Target, quote: string, b: Target|null = a): Fact {
  return {m,name,quote,a:range(a),b:b===null ? null : range(b)};
}
const jnk = nse('JNKINDIA23_06112026110944_Q2FY27_investor_presentation',4);
const sagility = nse('SAGILITY_29102026100454_IntimationEarningscalltranscriptQ2FY27signed',11);
const steelcast = 'STEELCAS_19112026175749_Steelcast-Transcript_Q2FY27Merged';
const jnkQuote = 'As we move into H2FY27, we remain confident in our growth outlook and continue to maintain our FY27 revenue growth guidance of 20–25% and EBITDA margin# guidance of 12–14%.';
const jslQuote = 'In this dynamic environment, JSL revises its full-year volume growth guidance to 4% to 6%, from earlier 7% to 9% and EBITDA per ton guidance to INR20,000 to INR22,000 per ton, up from earlier INR18,000 to INR20,000 a ton.';
const cmsQuote = 'On the outlook, we are reaffirming our FY27 guidance. Services revenue of INR2,650 crores-INR2,750 crores, total revenue of INR2,750 crores-INR2,850 crores, and EBITDA margin of 27%, and capex of INR100 crores-INR125 crores.';
const omPrior = {u:nse('OMINFRAL_26092026140032_ilovepdf_merged',33),d:'2026-09-26'};
const ledger: Reading[] = [
  {
    t:'OMINFRAL',indexed:'2026-11-18',original:bse('680ddaa0-9b43-4c34-89bb-5ef96b7365f1'),count:2,marker:'Rs. 600-700 Crores',
    day:'2026-11-18',filed:'2026-11-18',source:nse('OMINFRAL_18112026161540_ilovepdf_merged__2_',33),format:'Investor deck',
    facts:[
      {...fact('REVENUE','Sales',[600,700],'Rs. 600-700 Crores Revenue Guidance',[700,750]),
        amount:'Cr',priorQuote:'Rs. 700 - 750 Crores Revenue Guidance',priorSource:omPrior},
      {...fact('OP_MARGIN','EBITDA margin',[10,11],'10-11% EBITDA Guidance',[12,14]),
        priorQuote:'12% - 14% EBITDA Guidance',priorSource:omPrior},
    ],
    note:'Both FY27 ranges fell on page 33 of the November presentation compared with the same table in September. The direction is inferred from the tables.',
  },
  {
    t:'GRWRHITECH',indexed:'2026-10-26',original:bse('b986e278-9f48-4d13-a0c3-f5e2025f8588'),count:3,marker:'upgraded our FY27 EBITDA margin guidance by 200 basis points',
    day:'2026-10-23',filed:'2026-10-26',source:nse('GRWRHITECH_26102026170338_Intimation_Transcript_Reg_30',5),
    facts:[{...fact('OP_MARGIN','EBITDA margin',[25,29],
      'Reflecting this confidence, we have upgraded our FY27 EBITDA margin guidance by 200 basis points to 27% plus-minus 2% while reaffirming our revenue target of more than INR2,500 crores.',[23,27]),
      priorQuote:'Accordingly, we reaffirm our guidance of achieving over INR2,500 crores in revenue for FY27 while maintaining EBITDA margin in the range of 25% plus/minus 2%.',
      priorSource:{u:nse('GRWRHITECH_11082026173246_GHFL_Earnings_Call_Transcript_Reg_30',5),d:'2026-08-07'}}],
    note:'The FY27 EBITDA margin midpoint rose from 25% to 27%, with a two-point band either side. Revenue above ₹2,500 crore remains a floor.',
  },
  {
    t:'SAGILITY', indexed:'2026-10-29', original:sagility, count:1, marker:'raising our FY \'27 adjusted EBITDA margin guidance',
    day:'2026-10-22', filed:'2026-10-29', source:sagility,
    facts:[{...fact('OP_MARGIN','Adjusted EBITDA margin',[25,26],
      "we are raising our FY '27 adjusted EBITDA margin guidance from our earlier 24% to 25% to a new 25% to 26%.",[24,25]),basis:'NON_GAAP'}],
    note:'Both endpoints increased by 100 bp. The wage increases discussed before this sentence are separate from the margin targets.',
  },
  {
    t:'STEELCAS', indexed:'2026-11-13', original:bse('4d883447-31ca-4c52-b40f-1e2c0ea1cf49'), count:1, marker:'maintaining its revenue growth guidance of approximately 30%',
    day:'2026-11-13', filed:'2026-11-19', source:nse(steelcast,8),
    facts:[{...fact('REVENUE_GROWTH','Sales growth',30,
      'Yes, this was guidance in the first quarter investor call. But as we speak, and with improved volumes in Q3 and Q4, we should grow 30% compared to FY26.',25),
      yoy:true, priorQuote:'And for FY27, we expect a growth of 25% compared to last financial year.',
      priorSource:{u:nse('STEELCAS_06082026171657_MergedIntimationtoSEsforTranscript',4),d:'2026-07-30'}}],
    note:'The prepared remarks say approximately 30%. In the Q&A on pages 8–9, management confirms the earlier 25% target and explicitly identifies 30% as revenue growth.',
  },
  {
    t:'INFY', indexed:'2026-10-28', original:bse('7982fc61-7765-4981-ab3d-6aec36ba2137'), count:3, marker:'revenue growth guidance is 1% to 2% YoY',
    day:'2026-10-23', filed:'2026-10-28', source:nse('Infosys_28102026173824_SE_filing_Earnings_call_transcript',4),
    facts:[
      {...fact('REVENUE_GROWTH','Sales growth',[1,2],'Based on our Q2 performance and revised outlook for rest of the year, our revenue growth guidance is 1% to 2% YoY.in constant currency terms.',[1.5,3]),
        basis:'CONSTANT_CURRENCY',yoy:true,priorQuote:'So if you look at our guidance, our our last guidance was 1.5% to 3%.'},
      fact('OP_MARGIN','Operating margin',[20,22],'Our operating margin guidance remains at 20% to 22% for the year.'),
    ],
    note:'Management identifies the prior range and the new range on page 6. The expected contribution from a deal next year is a separate figure.',
  },
  {
    t:'JSL', indexed:'2026-10-28', original:bse('a4571bdb-eb61-4885-9135-b151e295d4c4'), count:2, marker:'capex and net debt guidance range remains unchanged',
    day:'2026-10-23', filed:'2026-10-28', source:nse('JSL_28102026212033_JSLSEintimationtranscripts',6),
    facts:[
      fact('VOLUME','Volume growth',[4,6],jslQuote,[7,9]),
      {...fact('OTHER','EBITDA per ton',[20000,22000],jslQuote,[18000,20000]),amount:'/ton'},
    ],
    note:'Lower volume growth and higher EBITDA per ton. Management kept capex at ₹2,400–2,600 crore and net debt at ₹2,500–2,800 crore.',
  },
  {
    t:'CMSINFO', indexed:'2026-11-18', original:bse('2f1d7623-f6be-48e9-9b01-f3d64e879683'), count:4, marker:'we are reaffirming our FY27 guidance. Services revenue',
    day:'2026-11-14', filed:'2026-11-18', source:nse('CMSINFO_18112026164906_TranscriptSEIntimationsd',6),
    facts:[
      {...fact('REVENUE','Sales',[2750,2850],cmsQuote),amount:'Cr'},
      fact('OP_MARGIN','EBITDA margin',27,cmsQuote),
      {...fact('OTHER','Capex',[100,125],cmsQuote),amount:'Cr'},
    ],
    note:'Services revenue of ₹2,650–2,750 crore is a component of total revenue. Both ranges were reaffirmed.',
  },
  {
    t:'JNKINDIA', indexed:'2026-11-06', original:jnk, count:2, marker:'continue to maintain our FY27 revenue growth guidance',
    day:'2026-11-06', filed:'2026-11-06', source:jnk,format:'Investor deck',
    facts:[fact('REVENUE_GROWTH','Sales growth',[20,25],jnkQuote),fact('OP_MARGIN','EBITDA margin',[12,14],jnkQuote)],
    note:'Both ranges were maintained in full. The margin denominator is total operational revenue.',
  },
  {
    t:'TEMBO', indexed:'2026-11-21', original:bse('a071f6d4-305f-4970-8616-c8c8ba8b5495'), count:1, marker:'FY27 Revenue Guidance: INR 1,200 Crores',
    day:'2026-11-27', filed:'2026-12-01', source:nse('TEMBO_01122026141818_Transcript_of_Concall_27-11-26_SD',5),
    facts:[{...fact('REVENUE','Sales',1600,'the other segments will be able to give us Rs 400 crores revenue to meet our Rs 1600 crores guidance. Is that on track? Sanjay Patel: Yes, that is on track.'),amount:'Cr'}],
    note:'The later Q&A confirms the group target. ₹1,200 crore refers to engineering alone. The speaker confirms the total in response to an analyst.',
  },
  {
    t:'RADICO', indexed:'2026-10-27', original:bse('f9f21f48-c1dd-4da6-aabb-57871a555bd1'), count:3, marker:'upgrade our Prestige & Above volume growth guidance to 30%',
    day:'2026-10-28', filed:'2026-11-03', source:nse('RADICO_03112026111240_Transcriptofearningsconferencecall',5),
    facts:[fact('OP_MARGIN','EBITDA margin',20,'Looking ahead, we have upgraded our Prestige & Above volume growth to 30% in FY27, and we remain confident of sustaining an EBITDA margin of around 20% for the year.')],
    note:'Management confirms the unchanged margin on page 8. The 30% volume upgrade applies to Prestige & Above only.',
  },
  {
    t:'DBL', indexed:'2026-11-19', original:bse('e7d547e0-e32f-41b1-b80d-c0c8975accb4'), count:7, marker:'we reiterate our FY27 order inflow guidance',
    day:'2026-11-12', filed:'2026-11-19', source:nse('DBL_19112026151555_Intimation',5),
    facts:[{...fact('ORDER_INTAKE','Orders',[10000,12000],'we reiterate our FY27 order inflow guidance of INR10,000 crores to INR12,000 crores.'),amount:'Cr'}],
    note:'Management explicitly reiterated order inflow. Orders are distinct from revenue.',
  },
  // Recover the issuer's actual ranges, but do not infer a comparison
  // where the only old figures are historical results or another metric.
  ...([
    ['2026-10-16','2026-10-16',nse('MD11015_16102026123123_Press_Release',2),1,'FY27 outlook revised upward to 15',
      'FY27 outlook revised upward to 15–18% revenue growth and 13.8–14.3% EBITDA margin'],
    ['2026-10-26','2026-10-26',bse('241b90ee-ff71-4b38-9674-3baf4653588d'),2,'we have increased our FY27 outlook',
      'Based on the strong half year performance and the visibility we see across our customer portfolio, we have increased our FY27 outlook. We now expect revenue growth of 15% to 18% for FY27 and an EBITDA margin in the range of 13.8% to 14.3%.'],
  ] as const).map(([indexed,filed,original,count,marker,quote]):Reading=>({
    t:'ONWARDTEC', indexed,original,count,marker,day:'2026-10-16',filed,
    source:count===1?original:nse('MD11015_26102026101054_Transcript',4), format:count===1?'Press release':'Transcript',
    facts:[fact('REVENUE_GROWTH','Sales growth',[15,18],quote,null), fact('OP_MARGIN','EBITDA margin',[13.8,14.3],quote,null)],
    context:true, review:'Upgrade stated, prior comparable ranges unavailable',
    note:'Management raised the outlook. The previous call referred to double-digit growth without the numerical range needed to measure a change.',
  })),
  {
    t:'RVNL',indexed:'2026-11-20',original:bse('35a6c014-ae05-4886-9aca-00fa062ec09a'),count:4,marker:'this year we are targeting growth of around 10-15%',
    day:'2026-11-17',filed:'2026-11-20',source:nse('RVNL_20112026135729_Transcriptcovering-final',8),
    facts:[{...fact('REVENUE_GROWTH','Sales growth',[10,15],'this year we are targeting growth of around 10-15% in our top line',null),
      priorSource:{u:nse('RVNL_18082026141230_Transcriptcovering',5),d:'2026-08-13'},
      priorQuote:'Further, the company expects its top line to grow by around 15%'}],
    review:'Different growth targets within the same call',
    note:'In August management expected about 15% revenue growth. The November call cites around 10% on pages 4 and 12 and 10–15% on page 8. Wait for clarification of the FY27 range. The 8–10% outlook refers to the bottom line.',
  },
  {
    t:'SKYGOLD',period:'FY30',indexed:'2026-10-27',original:bse('bbd1ad86-10e9-4ce1-9895-ec28d8c961f2'),count:3,marker:'we had earlier guided for INR18,000 crores revenue by FY2030',
    day:'2026-10-31',filed:'2026-11-05',source:nse('SKYGOLD_05112026145406_Transcript',8),
    facts:[], context:true, review:'Historical targets only, no new guidance',
    note:'Page 8 recalls the prior FY30 targets. On page 10 management states that it no longer gives forward guidance.',
  },
  {
    t:'TMB',indexed:'2026-12-10',original:bse('45dcbbd6-ae05-4ec1-85bf-c46a8f0cecff'),count:1,marker:'guided for overall advances growth of approximately 21',
    day:'2026-12-10',filed:'2026-12-10',source:nse('9659523378_10122026213318_101',6),context:true,
    facts:[fact('OTHER','Advances growth',[21,22],'As communicated earlier, we have guided for overall advances growth of approximately 21–22%.',null)],
    review:'Advances and CASA deposits are different measures',
    note:'The earlier 17–18% figure refers to CASA deposit growth. It cannot establish an upgrade to advances growth.',
  },
];

function change(f: Fact, review?: string): GbChange {
  const {amount,period,...c} = f;
  const pct = !amount;
  const absolute = !review && c.b ? Math.round((mid(c.a)-mid(c.b))*1e8)/1e8 : null;
  return {...c,per:period??'FY27',pct,cur:pct?'':'₹',u:amount??'%',review,
    ...measure(c.m,pct,review?null:c.b,c.a),absolute,
    bps:c.m==='OP_MARGIN' && absolute!=null ? Math.round(absolute*100) : null};
}

const valid = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
export function applyVerifiedPairs(rows: readonly GbRecord[], today: string): GbRecord[] {
  if (!valid(today)) return [...rows];
  return rows.map((r): GbRecord => {
    if (r.m!=='IN' || r.k!=='UNSURE' || !r.src.primary || !r.src.u || r.d>today) return r;
    const source=doc(r.src.u);
    const match=ledger.find(x=>r.t===x.t && x.indexed===r.d && x.count===r.ch.length &&
      doc(x.original)===source && x.day<=x.filed && x.filed<=today &&
      r.ch.some(c=>c.per===(x.period??'FY27') && c.quote?.includes(x.marker)));
    if (!match) return r;
    const {day, filed, review, note, facts} = match;
    const ch=facts.map(f=>change(f,review));
    const k=match.context?'CONTEXT':review?'UNSURE':kindOf(ch,'UNSURE');
    const text=[...new Set(ch.map(c=>c.quote!))];
    if (!ch.length) text.push(r.ch.find(c=>c.quote?.includes(match.marker))!.quote!);
    const ty=match.format??'Transcript';
    // Never carry a reaction, first valuation, estimate or result join
    // calculated on the upload date backwards to an earlier call date.
    const dated=day===r.d&&!match.context ? r : {
      id:r.id,t:r.t,m:r.m,n:r.n,first:r.first,
    };
    return {...dated,d:day,k,ch,text,also:[],review:review?[review]:undefined,was:ch[0]?.priorQuote,
      src:{ty,n:ty+' · filed '+filed,u:match.source,primary:true},
      why:note+(day===r.d?'':' Originally indexed on '+r.d+'.'),
      fl:flagsOf(text.join(' '),ch)};
  });
}
