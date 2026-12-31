// Reviewed against the issuer's current call. A revision describes the
// forecast, never delivery. Bind it to exactly one market, issuer and result.
type Revision={line:string;direction:'raised'|'maintained';source:string};
const revisions:Record<string,Revision>={
 'COFORGE/2026-10-23':{
  line:'Guidance raised — FY27 consolidated EBIT margin to 16% from 15.5%',
  direction:'raised',
  source:'https://investors.coforge.com/hubfs/Coforge-Limited-Earnings-Call-Transcript-Q2FY27-October-23-2026.pdf?hsLang=en#page=2'
 },
 'YASHO/2026-10-28':{
  line:'Guidance reiterated — EBITDA margin above 20%, subject to freight costs',
  direction:'maintained',
  source:'https://nsearchives.nseindia.in/corporate/8291904474_03112026162658_TRANSCRIPTS_-_FY2027-Q2.pdf#page=8'
 },
 'STLTECH/2026-10-23':{
  line:'Guidance raised — FY29 EBITDA margin to about 30% from 27%',
  direction:'raised',
  source:'https://nsearchives.nseindia.in/corporate/STLTECH_27102026164226_SEIntimation_Transcript_Signed.pdf#page=9'
 },
 'SATIN/2026-10-28':{
  line:'Guidance reiterated — FY27 consolidated AUM growth of 20% to 25%',
  direction:'maintained',
  source:'https://nsearchives.nseindia.in/corporate/SATIN_03112026155807_SCNLTRANSCRIPT.pdf#page=8'
 },
};
export function reviewedGuidance(r:{t:string;date:string;market:string}):Revision|null{
 return r.market==='IN'?revisions[r.t+'/'+r.date]??null:null;
}
