import {CAT_DAYS,type Cat} from './bets-catalyst';
import type {Bet} from './bets';

// Historical disclosures missed by the rolling feed. Use announcement dates, never infer annualised sales.
const history:Record<string,Array<[string,Cat['k'],string,string,string?]>>={
 KRISHNADEF:[['2026-10-30','CONTRACT','Two Indian Navy development contracts for ISR and ASW platforms. Production volumes unconfirmed','jzze243kkxxpy39lq9d4xz26.pdf#page=5']],
 RATEGAIN:[['2026-11-12','CONTRACT','Uzbekistan Airways selected AirGain after a tender. Contract value undisclosed','hsarododur6ftfm5bpx5p8yy.pdf#page=2']],
 ANTELOPUS:[['2026-10-26','CONTRACT','Revenue sharing contracts signed on 22 October for two onshore fields in Andhra Pradesh and Gujarat. Production remains to be demonstrated','l0l9hxzf0a7ca2ca9cmu75et.pdf#page=7']],
 SCPL:[['2026-06-25','ORDER','Export order for 75 tonnes each of shrikhand and paneer. Verify shipment and collection','cib055eavu5r115zs06gl9l5.pdf#page=2','≈ ₹4 Cr']],
 DIFFNKG:[
  ['2026-06-29','ORDER','Domestic order for a power industry RAPH rotor assembly','zld3aioi8wv3q89szzkzslol.pdf#page=1','≈ ₹26.31 Cr'],
  ['2026-06-22','ORDER','Defence industry flux cored wire order including duties and taxes','f7b0dtrxibv6a6ll6vdvc7qa.pdf#page=1','≈ ₹7.49 Cr']
 ]
};
export function disclosed(t:string,now:number):Cat[]{
 if(!Object.prototype.hasOwnProperty.call(history,t))return [];
 return history[t].filter(([d])=>Date.parse(d)<=now&&now-Date.parse(d)<CAT_DAYS*86400000).map(([d,k,t,path,amt])=>({
  d,k,t,src:'Company disclosure · reviewed',url:'https://assets.stockscans.in/docs/'+path,amt:amt??null,own:true,done:true,pct:null,of:null
 }));
}
// Upgrade only unknowns in pre-deploy snapshots. Never change a pass count or overwrite a stronger match.
export function recover(b:Bet,now:number):Bet{
 if(b.cats?.length!==0||b.qs?.[1]?.id!=='edge'||b.qs[1].s!=='?')return b;
 const cats=disclosed(b.t,now);
 if(!cats.length)return b;
 const qs=b.qs.slice();
 qs[1]={...qs[1],s:'part',lines:cats.map(c=>({s:'part',t:[c.d,c.t,c.amt,'Annual impact unverified'].filter(Boolean).join(' · '),url:c.url}))};
 return {...b,cats,qs};
}
