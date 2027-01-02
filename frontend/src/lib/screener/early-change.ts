// India business changes, evaluated at the end of an explicit IST calendar day.
// The adapter supplies a single dated company snapshot. No prices or later
// performance enter the ranking. A signal names an event to research.
export type EarlyKind = 'control'|'leadership'|'capital'|'product'|'capacity'|'order'|'turnaround'|'acquisition'|'credit';
export type DocumentReview = {
  kind?:string; label?:string; note:string; source:string; extra?:string; original?:string; watch:boolean; first?:string;
  subsidiary?:boolean; amount?:number; recap?:boolean; available:string;
};
export type EarlyEvent = {
  review?: DocumentReview;
  date:string; title:string; text?:string|null; url?:string|null; source:string;
  primary?:boolean; kind?:string; amountCr?:number|null;
};
export type EarlyCompany = {
  t:string; n:string; sec?:string|null; exchange?:string;
  mc:number|null; mcAt:string|null; events:readonly EarlyEvent[];
  includeSmallOrders?:boolean;
  advCr?:number|null; de?:number|null; plg?:number|null; fsc?:number|null; salesCr?:number|null;
};
export type EarlyEvidence = {
  review?:DocumentReview;
  kind:EarlyKind; label:string; date:string; title:string; text:string;
  url:string|null; source:string; confirmed:boolean; amountCr?:number|null;
  amountFloor?:{cr:number;qualifier:'over'|'at least'|'+'};
};
export type EarlyRow = {
  t:string; n:string; sec?:string|null; mc:number; mcAt:string;
  research?:{
    priority:boolean; clue:boolean; confirmed:number; paired?:boolean; blocked?:string[]; headline:string; caution:string;
    year?:string; basis?:string; sales?:number; cfo?:number; quarter?:string; revenue?:number; eps?:number; move?:number;
  };
  status:'signal'|'watch'; date:string; why:string; next:string; risks:string[]; evidence:EarlyEvidence[];
};
export const EARLY_LIMITS = { days:180, maxMcCr:5000, maxSizeAge:30, orderPct:10, capitalPct:5 } as const;

const DAY=86400000;
function day(value:string|null) {
  if (!value || !/^\d{4}-\d\d-\d\d$/.test(value)) return NaN;
  const ms=Date.parse(value);
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value ? ms : NaN;
}
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const clean=(s?:string|null)=>String(s??'').replace(/&#(?:8377|x20b9);/ig,'₹').replace(/\s+/g,' ').trim();
const link=(v?:string|null)=>{
  try {
    const u=new URL(String(v));
    return /^https?:$/.test(u.protocol)&&!u.username&&!u.password ? u.href : null;
  } catch { return null; }
};
const next: Record<EarlyKind,string>={
  control:'Check the closing disclosure, new promoter stake and first board decisions.',
  leadership:'Check when the new executive takes charge and what changes in capital allocation.',
  capital:'Verify cash received, issue price, fully diluted shares and where the money went.',
  product:'Check first paid shipments, repeat purchases and gross margin.',
  capacity:'Check commercial output, utilisation and cash generated after expansion.',
  order:'Check the signed value, delivery period, margins and customer payments.',
  acquisition:'Verify the closing date, cash or shares paid, net debt and the first revenue from the acquired business.',
  credit:'Check the next rating rationale, borrowing cost and operating cash flow.',
  turnaround:'Verify operating profit and cash conversion in the next two results.',
};

// Require explicit INR units and one unambiguous total. Never convert a bid,
// per-share price, project budget, multiple amounts or a USD value by guessing.
function amount(e:EarlyEvent,s:string) {
  if (/\b(?:per share|face value|issue price|order book|backlog|market size|project cost|up\s*to|USD|million dollars)\b|\$/i.test(s)) return null;
  const hits=[...s.matchAll(/(?:₹|\bINR|\bRs\.?)\s*([0-9][0-9,]*(?:\.\d+)?)\s*(crores?|crs?|lakhs?|lacs?|million|billion)\b/gi)];
  if (hits.length>1) return null;
  const supplied=finite(e.amountCr)&&e.amountCr>0 ? e.amountCr : null;
  if (!hits.length) {
    // Exact rupees on a completed allotment. Ignore the share count and
    // retain the explicit /- requirement when the currency unit is omitted.
    const paid=s.match(/\breceived\s+(?:₹|INR|Rs\.?)\s*(\d{1,2}(?:,\d{2}){2,},\d{3})\s*\/-\s+on allotment of [\d,]+ equity shares\b/i);
    if(!paid)return supplied;
    if((s.match(/(?:₹|\bINR\b|\bRs\.?\s*\d)/gi)??[]).length!==1)return null;
    const rupees=Number(paid[1].replace(/,/g,''));
    return Number.isSafeInteger(rupees)&&rupees>0&&(!supplied||Math.round(supplied*1e7)===rupees)?rupees/1e7:null;
  }
  const [,num,unit]=hits[0];
  if (!/^(?:\d+|\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(num)) return null;
  const cr=Number(num.replace(/,/g,''))*(/^la/i.test(unit)?0.01:/^m/i.test(unit)?0.1:/^b/i.test(unit)?100:1);
  return cr>0&&finite(cr)&&(!supplied||Math.abs(supplied-cr)<0.001) ? cr : null;
}

type Candidate=EarlyEvidence&{material:boolean; priority:number};
const priority:Record<EarlyKind,number>={control:7,capital:6,capacity:5,order:4,turnaround:3,product:2,leadership:1,acquisition:1,credit:0};
const cancel=/\b(?:cancell?ed|cancell?ation|revoked|rescinded|terminated|withdrawn|called off|abandoned|lapsed|denied|withdrawal of)\b/i;
const proposed=/\b(?:propos\w*|plans?|intends?|discussions?|intention|explor\w*|may(?!\s+\d)|could|would|expected|will|subject to|pending|scheduled|consider(?:ing|s)?|in principle|to be|yet to|seeking|tentative|non[- ]binding|trial run|anticipated|aims?|in talks|likely|about to|projections?|seeks?|to commence|forecast|targets?)\b/i;
const sharedAward=/\b(?:J\.?\s?V\.?s?|joint[- ]ventures?|consorti(?:um|a)(?:s)?|jointly|in partnership with)\b/i;
const subsidiary=/\b(?:subsidiar(?:y|ies)|WOS)\b/i;
const genericStart=/\bcommencement of commercial (?:production(?:\s*\/\s*operations?)?|operations?)\s*[."]?$/i;
function orderFloor(s:string):NonNullable<EarlyEvidence['amountFloor']>['qualifier']|undefined {
  if(/\b(?:over|above|exceeding|in excess of|more than)\s*(?:₹|INR|Rs\.?)\s*\d/i.test(s))return 'over';
  if(/\b(?:at least|minimum(?: of)?|no less than)\s*(?:₹|INR|Rs\.?)\s*\d/i.test(s))return 'at least';
  if(/\b(?:crores?|crs?|lakhs?|lacs?|million|billion)\s*\+(?!\s*(?:GST|tax|duties|\d))/i.test(s))return '+';
  return undefined;
}
// The one amount must belong to this transaction, even if a different
// sentence in the same press release contains the only currency sign.
function awardValue(e:EarlyEvent,s:string){
  if(/\b(?:bank guarantee|security deposit|performance (?:security|bond|guarantee)|advance (?:received|payment)|earnest money|penalty|retention money|funds? received|preferential (?:issue|allotment))\b/i.test(s))return null;
  const pos=s.search(/(?:₹|\bINR\b|\bRs\.?)\s*\d/i);
  if(pos<0)return null;
  const before=s.slice(0,pos).split(/[!?;]|\.(?:\s|$)/).pop()??'';
  const after=s.slice(pos).replace(/^(?:₹|INR|Rs\.?)\s*[\d,.]+\s*(?:crores?|crs?|lakhs?|lacs?|million|billion)\b/i,'');
  const related=/\b(?:orders?|contracts?|LoA|letter of award)\b(?:(?!\b(?:revenue|sales|cost|capex|income|profit|turnover|investment|budget|backlog|capital|book)\b).){0,120}$/i.test(before)
    ||/^\s*\+?\s*(?:[\w-]+\s+){0,4}(?:orders?|contracts?)\b/i.test(after)&&/\b(?:won|received|secured|bagged|wins|bags|secures|awarded)\b[^.]{0,40}$/i.test(before);
  return related?amount(e,s):null;
}
const orderNoun=/\b(?:orders?|contracts?|letter of award|LoA)\b/i;
const capitalNoun=/\b(?:preferential|warrants?|rights issue|QIP|qualified institutions? placement|capital infusion|equity infusion|equity capital|allotment of (?:[\d,]+ )?equity shares|fresh equity|fund ?rais\w*)\b/i;
const plant=/\b(?:plant|factory|facility|production line|capacity|manufacturing unit|commercial (?:production|operations?))\b/i;
const control=/\b(?:change (?:in|of) (?:management )?control|transfer of control|new promoters?|control (?:changed|passed|transferred)|took (?:over )?control|open offer|board reconstitut\w*|reconstitution of (?:the )?board|acquisition of control|handed over (?:the )?(?:corporate debtor|management|control)|handover of (?:the )?management|resolution plan (?:has been )?implemented)\b/i;
const executive=/\b(?:managing director|chief executive officer|whole[- ]time director|CEO|(?<![/])CMD(?![/])|executive chairman)\b/i;
const product=/\b(?:new product|product launch|new drug|first commercial|new model|new formulation|new business line|new molecule|new market|new technology|new vertical|ANDA|drug approval|marketing authori[sz]ation)\b/i;
const setback=/\b(?:corrigendum|rectification|clarification|amendment|revised disclosure|addendum|correction)\b/i;
const stoppage=/\b(?:suspend\w*|suspension|closure|shut ?down|halted|ceased|discontinued|stoppage)\b/i;
function blocksProduction(s:string){
  if(!plant.test(s)||!(stoppage.test(s)||cancel.test(s)||setback.test(s)))return false;
  // Remove only the unrelated phrase. A mixed notice may still report
  // an actual shutdown, and another kind (such as an order) can still lapse.
  const operating=s
    .replace(/\b(?:credit|loan|banking|borrowing|overdraft|working capital) facilit(?:y|ies)\b/gi,'')
    .replace(/\b(?:closure of (?:the )?trading window|trading window closure)\b/gi,'')
    .replace(/\bcancell?ation of (?:a |the )?(?:customer|sales) orders?\b/gi,'');
  return plant.test(operating)&&(stoppage.test(operating)||cancel.test(operating)||setback.test(operating));
}
const rating=/\b(?:credit ratings?|long[- ]term ratings?|short[- ]term ratings?|ICRA|CRISIL|CARE Ratings?|India Ratings?|IND RATINGS?|Acuite|Infomerics|Brickwork)\b/i;
const worse=/\b(?:downgrad\w*|outlook (?:revised |changed )?(?:from positive )?to (?:stable|negative)|credit watch with negative)\b/i;
function creditChange(s:string){
  if(!rating.test(s)||worse.test(s))return;
  // A rating which is still BB+ is not an upgrade merely because the outlook improved.
  if(/\boutlook (?:has been |was |is )?(?:revised|changed|improved|raised)?\s*(?:from (?:stable|negative) to positive|to positive from (?:stable|negative))\b/i.test(s))
    return 'Credit outlook moved to positive';
  if(/\b(?:ratings? (?:has been |have been |was |were )?upgraded|upgraded (?:the |our |its |company.s |long[- ]term |short[- ]term |credit |bank loan ){0,5}ratings?)\b/i.test(s))
    return 'Credit rating upgraded';
  return undefined;
}

function classify(c:EarlyCompany,e:EarlyEvent,s:string):Candidate[] {
  const out:Candidate[]=[];
  if (!s || /\?|\b(?:rumou?rs?|exchange has sought|newspaper publication|trading window|analyst meet|notice of board meeting|duplicate share certificate|no (?:new )?(?:orders?|change|control|plans?|such|contract|capital)|has not|have not|did not|not|never|denies|denied|without|neither)\b/i.test(s)) return out;
  const url=link(e.url), source=clean(e.source);
  const primary=!!url&&!!source&&e.primary===true;
  const firm=primary&&!proposed.test(s.replace(/\bresolution plan\b/ig,'resolution'));
  function add(kind:EarlyKind,label:string,execution:boolean,material:boolean,amountCr?:number|null,amountFloor?:EarlyEvidence['amountFloor']) {
    const review=e.review?.kind?(e.review.kind===kind?e.review:undefined):
      (kind==='order'||kind==='capacity')?e.review:undefined;
    if(kind==='capacity'&&genericStart.test(s)&&!review)execution=false;
    if(review?.watch){
      execution=false;
      label=review.label??(review.recap?'Earlier announcement repeated':kind==='order'?'Letter of intent':'Operating scope to check');
      amountCr=null;
      amountFloor=undefined;
    }else if(kind==='capacity'&&review){
      label=review.subsidiary?'Subsidiary operations reported':'Production started';
    }else if(kind==='order'&&review?.amount){
      amountCr=review.amount;
      material=amountCr>=(c.salesCr??c.mc!)*EARLY_LIMITS.orderPct/100;
    }
    out.push({kind,label,review,date:review?.first??e.date,title:clean(e.title),text:s,source:source||'Source unavailable',url,
      confirmed:firm&&execution,material:firm&&execution&&material,priority:priority[kind],amountCr,amountFloor});
  }

  // A dated review can resolve a generic exchange heading, only for the
  // issue and attachment validated in attachReview. A proposal stays open.
  const r=e.review;
  if(primary&&r?.kind&&['order','capacity','capital','product'].includes(r.kind)){
    const kind=r.kind as EarlyKind;
    const min=kind==='capital'?c.mc!*.05:(c.salesCr??c.mc!)*.1;
    add(kind,kind==='capital'?'Cash received on warrant conversion':kind==='order'?'Order award reported':'Production started',
      !r.watch,kind==='capacity'||(r.amount??0)>=min,r.amount);
    return out;
  }
  const retired=/\b(?:repaid|settled|cleared) (?:the |its )?(?:entire|all|full) (?:outstanding )?(?:dues|debt|loans?|borrowings)\b/i.test(s);
  if(retired&&primary)add('credit','Debt settlement reported',true,false);
  const credit=creditChange(s);
  if(credit&&firm)add('credit',credit,true,false);
  else if(primary&&rating.test(s)&&!worse.test(s)&&/\brevision (?:in|of) (?:the )?outlook of (?:the )?(?:credit )?ratings?\b/i.test(s)
    &&!/\b(?:reaffirm\w*|unchanged|stable|negative|positive|withdraw\w*)\b/i.test(s))
    add('credit','Outlook revised · direction unverified',false,false);
  // A laboratory or a restart is operating evidence, not proof of extra sales.
  const lab=/\b(?:quality control|QC) lab(?:oratory)?\b/i.test(s)&&/\b(?:inaugurat\w*|commissioned|opened|operational)\b/i.test(s);
  const resumed=plant.test(s)&&/\b(?:resumed (?:commercial )?(?:operations|production|manufacturing)|restarted production|resumption of (?:commercial )?(?:production|operations)|production (?:has |was )?resumed)\b/i.test(s);
  if(lab||resumed)add('capacity',firm?(lab?'Quality control lab opened':'Production resumed'):'Operations update to verify',true,false);

  if(control.test(s)&&!/\b(?:subsidiary|joint venture|target company|no open offer|acquisition of control (?:in|over|of) (?!our company|the company)|acquired (?:a )?controlling stake in|took control of (?!our company|the company))\b/i.test(s)){
    const done=/\b(?:took (?:over )?control|has taken control|became (?:the )?promoter|control (?:has )?(?:been )?(?:passed|transferred|changed)|change (?:in|of) control (?:has )?(?:taken place|occurred)|handed over (?:the )?(?:corporate debtor|management|control) to (?:the )?(?:successful )?(?:resolution applicant|new promoter))\b/i.test(s)
      ||/\b(?:change (?:in|of) control|transfer of control)\b/i.test(s)&&/\b(?:completed|consummated|implemented)\b/i.test(s);
    add('control',firm&&done?'Control changed':'Control or board change to verify',done,true);
  }
  // The issuer buying another business is distinct from a change of
  // control of this issuer. Price, closing and integration are still open.
  const stake=s.match(/\b(?:acquisition of|acquir(?:ed|ing|e))\s+(\d{1,3}(?:\.\d+)?)\s*%\s+(?:of (?:the )?)?(?:equity )?(?:shares?|stake|shareholding|share capital)\s+(?:of|in)\b/i);
  if(stake&&Number(stake[1])>50&&Number(stake[1])<=100&&primary&&
    !/^\s*(?:our|the) company\b/i.test(s.slice((stake.index??0)+stake[0].length))&&
    !/\b(?:by the promoter|open offer|inter[- ]se|subsidiary|upto|up to)\b/i.test(s))
    add('acquisition','Majority acquisition to verify',false,false);
  if(executive.test(s)&&/\b(?:appoint(?:ed|ment|s)|named|takes? charge|joins?)\b/i.test(s)&&
    !/\b(?:re[- ]?appoint\w*|renewal|extension|resign\w*|cessation|tenure|independent director|independent capacity|non[- ]executive|interim|subsidiary)\b/i.test(s)){
    add('leadership',firm?'Executive appointment':'Executive change to verify',true,false);
  }

  if(capitalNoun.test(s)&&!/\b(?:in lieu of (?:equ\s*ity )?shares|shares in lieu of|statement (?:of|on) deviation|listing approval|trading approval|monitoring agency|utili[sz]ation of (?:issue |the )?proceeds|rights issue application|application submitted|application form|statement of deviation)\b/i.test(s)&&!/\b(?:subsidiar\w*|ESOP\w*|employee stock|bonus shares|debt conversion|conversion of (?:debt|loans?)|non[- ]cash|other than cash|dividend warrant|offer for sale|inter[- ]se)\b/i.test(s)){
    const paid=/\b(?:(?:funds?|cash|money|payment|consideration|proceeds) (?:was |has been )?received|(?:received|receipt of) (?:the |new |cash |full |entire |balance |remaining |subscription |warrant |share application ){0,5}(?:funds|amount|money|payment|consideration|proceeds)|raised (?:₹|INR|Rs)|(?:capital|equity) (?:was |has been )?infused|infused (?:₹|INR|Rs))|(?:received|receipt of)\s+(?:₹|INR|Rs)/i.test(s)
      && !/\b(?:subscription applications?|applications? received|received (?:an? )?(?:offer|approval|proposal)|loan|debentures?|credit limit|proceeds (?:of|from) sale)\b/i.test(s);
    // Never assign one cheque to two events or count bank financing as equity.
    const competing=orderNoun.test(s)||/\b(?:advance|from (?:the |our |a )?bank|bank financing|security deposit|guarantee|asset sale|sold (?:our |its |the )?assets?|sale of (?:land|property|assets?))\b/i.test(s);
    const amountCr=competing?null:amount(e,s);
    const partial=/\b(?:partly paid|partial|upfront|tranche|application money|warrants?)\b/i.test(s)&&!/\b(?:fully paid|entire consideration|full payment)\b/i.test(s);
    const scale=amountCr!=null&&amountCr>=(c.mc! * EARLY_LIMITS.capitalPct/100);
    if(paid||/\b(?:preferential|warrants?|rights issue|QIP|qualified institutions? placement|infusion|raising of funds)\b/i.test(s)&&/\b(?:allot\w*|issued|placement|approved|infusion|raising of funds|rights issue)\b/i.test(s))
      add('capital',firm&&paid&&!competing?(partial?'Partial funding reported':'Equity funding received'):'Equity funding to verify',paid&&!competing,scale&&!partial,paid&&!partial?amountCr:null);
  }

  if(!lab&&!resumed&&plant.test(s)&&!/\b(?:shutdown|closure|shut down|disruption|sale of|disposal|closed|fire at|outage|resumption|maintenance|credit facility|banking facility)\b/i.test(s)){
    const done=/\b(?:commissioned|commissions [^.!?]{1,90}(?:plant|manufacturing (?:unit|facility)|production line)|(?:fully )?operationali[sz]ed (?:its |the )?(?:manufacturing )?(?:facility|plant)|commercial (?:production|operations?) (?:has |have |was )?(?:started|commenced|begun)|(?:commenced|started|commencement of) commercial (?:production|operations?)|began production|started manufacturing)\b/i.test(s);
    const ancillary=/\b(?:captive (?:solar |wind )?(?:power|plant|energy)|(?:solar|power) (?:plant|project).{0,80}captive|(?:plant|facility) for (?:our |a |the )?(?:client|customer)|machinery (?:was |has been )?commissioned)\b/i.test(s);
    const dated=s.match(/\b(?:commissioned|operational(?:ised)?|started|commenced)\s+(?:in|on|since|during)\s+(?:\d{1,2}[\s/-]+)?(?:[A-Za-z]+[\s,/-]+)?(20\d\d)\b/i);
    const historical=dated&&Number(dated[1])<Number(e.date.slice(0,4))-1;
    const client=sharedAward.test(s)||/\b(?:customer|client) (?:has )?commissioned (?:us|our company)\b/i.test(s);
    if(ancillary||historical||client)add('capacity','Project scope to verify',false,false);
    else if(done||/\b(?:expansion|capacity addition|new plant|new (?:manufacturing )?facility|commissioning|new production line)\b/i.test(s))
      add('capacity',firm&&done
        ? subsidiary.test(s)?'Subsidiary production or commissioning reported'
          : genericStart.test(s)?'Commercial start reported · scope to verify':'Production or commissioning reported'
        : 'Capacity plan to verify',done,true);
  }
  // Some issuers describe entry by the first completed delivery, without
  // using the phrase “new product”. A first order received is insufficient.
  const shipped=/\b(?:supplied|shipped|delivered|dispatched) (?:our |its |the )?(?:first|tirst) (?:commercial )?(?:order|consignment|batch) (?:successfully )?to\b/i.test(s)
    &&/\b(?:forayed into|entered|entry into|new product|first commercial|new market|new vertical)\b/i.test(s);
  if(shipped&&!subsidiary.test(s)&&!sharedAward.test(s))add('product',firm?'First customer deliveries':'First deliveries to verify',true,true);
  const softwareLaunch=/\b(?:launched|launches|introduced)\b[^.?!]{0,80}\b(?:AI[- ]powered|software platform|digital platform|mobile app|cloud platform)\b/i.test(s);
  if(!shipped&&(product.test(s)||softwareLaunch)&&!/\b(?:recall|rejected|inspection|warning letter|patent dispute)\b/i.test(s)){
    const sales=/\b(?:first (?:commercial )?(?:sale|shipment|dispatch|supply|delivery)|began suppl\w*|started suppl\w*|repeat purchases?|paid shipments?)\b/i.test(s);
    if(sales||/\b(?:launch\w*|introduced|approv\w*|licen[cs]\w*|rollout|entered|clearance)\b/i.test(s))
      add('product',firm&&sales?'First customer deliveries':'Product or market entry to verify',sales,true);
  }

  // Backlog and new awards may appear in the same release. A separate
  // award can be reviewed, but never size it using the outstanding book.
  if(primary&&/\bawarding of order(?:s|\(s\))?\s*\/\s*contract(?:s|\(s\))?\.?$/i.test(s))
    add('order','Contract direction to verify',false,false);
  const orderText=s.replace(/\border book\b/ig,'backlog');
  if(orderNoun.test(orderText)&&!subsidiary.test(s)&&!/\b(?:judg\w*|tribunal|tax|GST|SEBI|customs?|excise|court|GSTIN|CGST|SGST|IGST|penal\w*|adjudication|commissioner|statutory|litigation|regulatory|appeal|contempt|penalties|impos\w*|penalty|regulator|demand notice|demand order|arbitr\w*|tender|lowest bidder|L-?1|MoU|LoI|letter of intent|subcontracted|contract labour|share purchase|awarded to (?!us\b|the company\b)|placed (?:an? )?order|purchase of shares|subsidiary|unauthori[sz]ed|show cause|workmen|criminal|arbitration|in order to|awarding of|NCLT)\b/i.test(s)){
    const win=/\b(?:secured|secures|bagged|bags|won|wins|receipt of|receiv(?:ed|es|ing)(?: of)?|been awarded|bagging of)\b[^.?!]{0,80}\b(?:orders?|contracts?|letter of award|LoA)\b|\b(?:orders?|contracts?) (?:has been |were |was )?(?:won|received|secured|awarded)\b/i.test(orderText.replace(/(\d)\.(?=\d)|\bRs\./gi,'$1'));
    const repeat=/\b(?:previous|last|prior) (?:financial |fiscal )?year\b|\b(?:previously|already|earlier) (?:announced|reported|disclosed|secured|won)\b|\b(?:execution (?:has begun|is underway)|recently received|in continuation of|progress update on)\b/i.test(s);
    const intent=/(?:letter[\W_]*of[\W_]*intent|(?:^|[^a-z])(?:loi|l-?1(?:[\W_]*bidder)?)(?![a-z]))/i.test((url??'').split(/[?#]/)[0].replace(/%20/ig,' '));
    if(win&&intent)add('order','Letter of intent or bid · verify award',false,false);
    else if(win&&!repeat){
      // A consortium award is not issuer revenue. Even a supplied amount
      // may be the gross contract value rather than the member's share.
      const shared=sharedAward.test(s);
      const approximate=/\b(?:approx(?:imately)?\.?|nearly|around|about|up to|less than|under)\s*(?:₹|INR|Rs\.?)\s*\d/i.test(s);
      const amountCr=shared||approximate?null:awardValue(e,s);
      const qualifier=orderFloor(s);
      const floor=qualifier&&amountCr!=null?{cr:amountCr,qualifier}:undefined;
      const sales=finite(c.salesCr)&&c.salesCr>0?c.salesCr:null;
      const scale=amountCr!=null&&amountCr>=(sales??c.mc!)*EARLY_LIMITS.orderPct/100;
      const header=/\bbagging\s*\/\s*receiving of orders?\s*\/\s*contracts?\s*\.?$/i.test(s);
      if(amountCr==null||scale||floor||c.includeSmallOrders) add('order',
        shared?'Joint order · issuer share unverified':firm&&!header?'Order award reported':'Order to verify',
        !header&&!shared,scale,floor?null:amountCr,floor);
    }
  }
  if(/\b(?:swung to (?:a )?profit|returned to profit|turn(?:ed|s) profitable|first profitable quarter|back (?:in|to) (?:the )?(?:black|profit)|profit (?:of |after tax )?.{0,55}(?:against|versus|vs\.?|from) (?:a )?(?:net )?loss|loss to (?:a )?profit)\b/i.test(s)){
    const growth=/\b(?:sales|revenue) (?:grew|increased|rose|up|growth) (?:by |of )?\+?[1-9]\d*(?:\.\d+)?\s*%/i.test(s);
    const quality=!/\b(?:one[- ]off|exceptional|tax credit|asset sale|sale of (?:assets?|land|property|investments?)|disposal gain|other income|write[- ]back)\b/i.test(s);
    add('turnaround',firm?'Return to profit reported':'Profit recovery to verify',true,growth&&quality);
  }
  return out;
}

function readCompany(c:EarlyCompany,cut:number): EarlyRow|null {
  const sizeDay=day(c.mcAt);
  const t=clean(c.t).toUpperCase();
  if(!t||!Array.isArray(c.events)||!finite(c.mc)||c.mc<=0||c.mc>EARLY_LIMITS.maxMcCr||
    !c.mcAt||!finite(sizeDay)||sizeDay>cut||cut-sizeDay>EARLY_LIMITS.maxSizeAge*DAY)return null;
  const risks:string[]=[];
  if(finite(c.advCr)&&c.advCr<0.25)risks.push('Thin trading · below ₹25 lakh a day');
  if(finite(c.plg)&&c.plg>=20)risks.push('Promoter pledge '+c.plg+'%');
  if(finite(c.de)&&(c.de>2||c.de<0))risks.push(c.de>=99||c.de<0?'Check negative equity':'Debt/equity '+c.de+'×');
  if(finite(c.fsc)&&c.fsc<=40)risks.push('Forensic score '+c.fsc+'/100');
  const filings=c.events.filter(e=>{
    const d=day(e?.date);
    return d<=cut&&cut-d<EARLY_LIMITS.days*DAY;
  }).sort((a,b)=>a.date.localeCompare(b.date)||Number(!!b.primary)-Number(!!a.primary));
  const signals:Candidate[]=[],blocked=new Map<EarlyKind,string>(),seen=new Set<string>();
  for(const e of filings){
    // An archive title may be a machine-assigned label (a bid can be titled
    // "Order / contract received"). Prefer the actual filing description.
    const s=(clean(e.text)||clean(e.title)).slice(0,1200);
    if(!s||/^(?:order \/ contract received|order win \/ contract|capacity \/ plant update|fund raise|management change|results filed)$/i.test(s))continue;
    if(e.primary&&link(e.url)){
      const defaultRisk=/\bdefault(?:s|ed)? (?:on|in) (?:the |a )?(?:(?:re)?payment of (?:the )?)?(?:loans?|debts?|interest|principal|dues)\b/i.test(s)&&
        !/\b(?:no|nil|zero|not|without|no instances? of) defaults?\b|\bdefaults?[^.;]{0,80}\b(?:nil|none)\b/i.test(s);
      const pledge=s.match(/\bpromoters?\b[^.]{0,50}\bpledged\s+(\d+(?:\.\d+)?)\s*%/i);
      const hold=defaultRisk||!!pledge&&Number(pledge[1])>=20||
        /\b(?:resignation of (?:the |our |a )?(?:statutory )?auditors?|auditor (?:has )?resigned|admitted (?:to|into) (?:CIRP|insolvency)|fraud reported)\b/i.test(s);
      if(hold)risks.push(e.date+' · '+clean(e.source)+' · '+s.slice(0,150));
      if(rating.test(s)&&worse.test(s))blocked.set('credit',e.date);
      if(blocksProduction(s))blocked.set('capacity',e.date);
      if(cancel.test(s)||setback.test(s)){
        // Without stable transaction IDs, a later adverse notice for the same
        // kind blocks promotion. Never re-use a superseded amount as live.
        if(rating.test(s))blocked.set('credit',e.date);
        if(orderNoun.test(s))blocked.set('order',e.date);
        if(/\b(?:acquisition|stake|acquir\w*)\b/i.test(s))blocked.set('acquisition',e.date);
        if(control.test(s))blocked.set('control',e.date);
        if(capitalNoun.test(s))blocked.set('capital',e.date);
        if(executive.test(s))blocked.set('leadership',e.date);
        if(product.test(s))blocked.set('product',e.date);
        if(/\b(?:results|profit|earnings)\b/i.test(s))blocked.set('turnaround',e.date);
      }
    }
    if(cancel.test(s)||setback.test(s))continue;
    for(const a of classify(c,e,s)){
      if(day(a.date)>cut||cut-day(a.date)>=EARLY_LIMITS.days*DAY)continue;
      // A syndicated copy, mirror or repost cannot add a second catalyst.
      const doc=a.kind+'|'+a.url?.split('#')[0],quote=a.kind+'|'+a.text.toLowerCase()+
        (a.url&&(genericStart.test(a.text)||/\b(?:bagging|awarding)\s*(?:\/\s*receiving)? of orders?\s*\/\s*contracts?\.?$/i.test(a.text))?'|'+doc:'');
      if(a.url&&seen.has(doc)||seen.has(quote))continue;
      if(a.url)seen.add(doc);
      seen.add(quote);
      signals.push(a);
    }
  }
  const eligible=signals.filter(a=>a.date>(blocked.get(a.kind)??''));
  if(!eligible.length)return null;
  eligible.sort((a,b)=>Number(b.material)-Number(a.material)||Number(b.confirmed)-Number(a.confirmed)||
    b.date.localeCompare(a.date)||b.priority-a.priority||a.text.localeCompare(b.text));
  // One representative per economic change. Multiple mentions of a weak
  // lead cannot turn that lead into a confirmed event.
  const byKind=new Map<EarlyKind,Candidate>();
  for(const a of eligible)if(!byKind.has(a.kind))byKind.set(a.kind,a);
  const first=eligible[0];
  const signal=first.material&&!risks.length&&finite(c.advCr);
  const origin=first.source+' · '+first.date;
  let why=first.label;
  if((first.kind==='order'||first.kind==='capital')&&!first.review?.watch){
    const cr=first.amountFloor?.cr??first.amountCr;
    if(cr!=null){
      const sales=first.kind==='order'&&finite(c.salesCr)&&c.salesCr>0?c.salesCr:null;
      const denominator=sales??c.mc;
      const pct=100*cr/denominator;
      const q=first.amountFloor?.qualifier;
      // Rounding a minimum up would overstate what was disclosed.
      const showPct=q?(q==='over'?'>':'≥')+(Math.floor(1000*cr/denominator)/10).toFixed(1):pct.toFixed(1);
      const showAmount='₹'+cr.toLocaleString('en-IN',{maximumFractionDigits:7})+' Cr';
      why+=' · '+(q==='+'?showAmount+'+':q?q+' '+showAmount:showAmount)+' · '+showPct+'% of '+(sales?'annual sales':'market cap');
      if(q&&cr<denominator*EARLY_LIMITS.orderPct/100)risks.push('Disclosed minimum falls short of the '+EARLY_LIMITS.orderPct+'% screen threshold');
    }else if(first.kind==='order'&&!sharedAward.test(first.text))risks.push('Check the contract value and issuer share');
  }
  if(sharedAward.test(byKind.get('order')?.text??''))risks.push('Verify the issuer’s share of the joint venture or consortium order in the original filing');
  const facility=byKind.get('capacity')?.text;
  if(facility&&subsidiary.test(facility))risks.push('Subsidiary scope · verify ownership and consolidated impact before attributing output to the parent');
  if(facility&&genericStart.test(facility)&&!byKind.get('capacity')?.review)risks.push('Verify the facility, scale and operating entity in the original filing');
  if(byKind.has('capital'))risks.push('Check dilution and cash actually received');
  if(byKind.has('acquisition'))risks.push('Deal completion and contribution unverified');
  if(first.kind==='credit'&&!first.confirmed)risks.push('Check the rating rationale for a possible deterioration');
  else if(!first.confirmed)risks.push(!first.url?'Original link unavailable':!first.source||first.source==='Source unavailable'?'Source missing':'Verify execution in the primary filing');
  else if(!first.material){
    if(first.kind==='turnaround')risks.push('Confirm sales growth and recurring earnings');
    if(first.kind==='leadership')risks.push('Appointment alone leaves operating impact open');
    if(first.kind==='credit')risks.push('Check whether earnings and cash flows improve');
    if(first.kind==='capacity')risks.push('Check output and sales after the operational change');
    if(first.kind==='capital')risks.push('Material cash infusion unconfirmed');
  }
  if(!finite(c.advCr))risks.push('Trading liquidity unknown');
  if(first.kind==='turnaround'&&first.material)why+=' · sales also grew';
  const evidence=[...byKind.values()].map(({kind,label,date,title,text,url,source,confirmed,amountCr,amountFloor,review})=>
    ({kind,label,date,title,text,url,source,confirmed,...(review?{review}:{}),...(amountCr!=null?{amountCr}:{}),...(amountFloor?{amountFloor}:{})}));
  return {t,n:clean(c.n)||t,sec:c.sec,mc:c.mc,mcAt:c.mcAt,status:signal?'signal':'watch',
    date:first.date,why:why+' · '+origin,next:first.label==='Debt settlement reported'?'Check the remaining debt and whether recurring cash generation funded repayment.':first.kind==='credit'&&!first.confirmed?'Compare the old and new outlook and rating in the original before drawing a conclusion.':next[first.kind],risks:[...new Set(risks)],evidence};
}

export function earlyChange(companies:readonly EarlyCompany[],asOf:string):EarlyRow[] {
  const cut=day(asOf);
  if(!finite(cut))return [];
  const latest=new Map<string,EarlyCompany>();
  const conflicts=new Set<string>();
  for(const c of companies){
    const t=clean(c.t).toUpperCase();
    if(!t||!(day(c.mcAt)<=cut))continue;
    const prev=latest.get(t);
    if(!prev||c.mcAt!>prev.mcAt!){latest.set(t,c);conflicts.delete(t);}
    else if(c.mcAt===prev.mcAt&&c.mc!==prev.mc)conflicts.add(t);
  }
  const rows:EarlyRow[]=[];
  for(const [t,c] of latest){
    if(conflicts.has(t))continue;
    const r=readCompany(c,cut);
    if(r)rows.push(r);
  }
  return rows.sort(rankEarly);
}

export function rankEarly(a:EarlyRow,b:EarlyRow) {
  return Number(!!b.research?.priority)-Number(!!a.research?.priority)||
    Number(!!b.research?.clue)-Number(!!a.research?.clue)||
    Number(b.status==='signal')-Number(a.status==='signal')||
    (b.research?.confirmed??0)-(a.research?.confirmed??0)||
    b.date.localeCompare(a.date)||priority[b.evidence[0].kind]-priority[a.evidence[0].kind]||a.t.localeCompare(b.t);
}
