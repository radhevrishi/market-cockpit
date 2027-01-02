import {test} from 'node:test';
import assert from 'node:assert/strict';
import {earlyChange, type EarlyCompany, type EarlyEvent} from '../screener/early-change';

const asOf='2027-01-02';
const order='Received a purchase order worth ₹50 crore for supply of transformers.';
const event=(text=order,patch:Partial<EarlyEvent>={}):EarlyEvent=>({
  date:'2026-12-29',text,title:'Exchange disclosure',source:'NSE',primary:true,url:'https://example.test/a.pdf',...patch,
});
const company=(events:EarlyEvent[],patch:Partial<EarlyCompany>={}):EarlyCompany=>({
  t:'TEST',n:'Test Industries',mc:500,mcAt:'2027-01-01',advCr:2,events,...patch,
});
const one=(s:string,patch:Partial<EarlyCompany>={})=>earlyChange([company([event(s)],patch)],asOf)[0];

test('the cutoff covers exactly 180 IST days and never borrows a later size, filing or return',()=>{
  const ago=(n:number)=>new Date(Date.parse(asOf)-n*86400000).toISOString().slice(0,10);
  const old=company([event(order,{date:ago(179)})],{mcAt:ago(30)});
  const future=company([event()],{mc:40,mcAt:ago(-1)});
  const x=earlyChange([old],asOf);
  assert.equal(x[0].status,'signal');
  assert.deepEqual(earlyChange(JSON.parse(JSON.stringify([future,old])),asOf),x);
  assert.deepEqual(earlyChange([old],'2027-02-29'),[]);
  for(const date of [ago(180),ago(-1),'2026-11-31','2026',''])assert.deepEqual(earlyChange([company([event(order,{date})])],asOf),[]);
  for(const p of [{mcAt:ago(-1)},{mcAt:ago(31)},{mcAt:null},{mc:null},{mc:0},{mc:5000.01},{mc:NaN}])
    assert.deepEqual(earlyChange([company([event()],p)],asOf),[]);
  assert.deepEqual(earlyChange([old,company([event()],{mc:7200})],asOf),[]);
  assert.deepEqual(earlyChange([old,{...old,mc:480}],asOf),[]);
  assert.equal(one(order,{mc:500,salesCr:1000}),undefined);
  assert.equal(one(order,{mc:5000,salesCr:350}).status,'signal');
});

test('a completed handover and paid equity differ from proposed control and nominal allotment',()=>{
  // Language from a March 2020 exchange filing. A handover can predate the public release.
  const text='Pursuant to the successful implementation of approved Resolution Plan, the Implementation and Monitoring Committee at their meeting held on 02nd March 2020 handed over the Corporate Debtor to the successful Resolution Applicant.';
  const replay=company([event(text,{date:'2020-03-16'})],{mcAt:'2020-03-13'});
  assert.deepEqual(earlyChange([replay],'2020-03-13'),[]);
  const result=earlyChange([replay],'2020-03-16')[0];
  assert.equal(result.status,'signal');
  assert.equal(result.evidence[0].kind,'control');
  assert.equal(one('Change in control completed.').status,'signal');
  assert.equal(one('Proposal for change of control subject to lender approval').status,'watch');
  assert.equal(one('Appointment of a new CEO').status,'watch');
  const issue=one('Allotment of 21290701 securities pursuant to Preferential Issue');
  assert.equal(issue.status,'watch');
  assert.equal(issue.evidence[0].confirmed,false);
  assert.match(issue.risks.join(' '),/dilution/);
  const paid=one('Receipt of cash consideration towards preferential allotment of equity shares amounting to Rs. 25 Crores');
  assert.equal(paid.status,'signal');
  assert.equal(paid.evidence[0].amountCr,25);
  assert.equal(one('The company raised ₹24 crore via QIP').status,'watch');
  const partial=one('Warrant subscription money received as a first tranche against ₹140 crore.');
  assert.equal(partial.status,'watch');
  assert.equal(partial.evidence[0].amountCr,undefined);
});

test('material order value requires correct units and firm evidence',()=>{
  assert.equal(one('We secured a ₹50.5 crore order for cables.').status,'signal');
  assert.match(one('Received a Letter of Award worth INR 5,000 lakh.').why,/10.0% of market cap/);
  assert.equal(one('Order received for INR 499 million'),undefined);
  assert.equal(one('Bagged an order valued at INR 500 million').status,'signal');
  assert.equal(one('Orders received').status,'watch');
  assert.equal(one('We received an order worth ₹50 crore and another for ₹100 crore.').status,'watch');
  assert.equal(one('Received an order for US$100 million').status,'watch');
  for(const patch of [{primary:false},{url:null},{url:'javascript:alert(0)'},{source:''}]){
    const row=earlyChange([company([event(order,patch)])],asOf)[0];
    assert.equal(row.status,'watch');
    assert.equal(row.evidence[0].confirmed,false);
  }
});

test('executed capacity, first sales and operating recovery each have distinct follow-up checks',()=>{
  assert.equal(one('Plans for a new manufacturing facility').status,'watch');
  assert.equal(one('The company has commenced commercial production at the new plant.').status,'signal');
  assert.equal(one('New drug launch announced').status,'watch');
  const sales=one('First commercial shipment of the new product to a customer');
  assert.equal(sales.status,'signal');
  assert.match(sales.next,/repeat/);
  const recovery='Profit of ₹20 crore against a loss of ₹15 crore last year. Revenue grew 20%.';
  assert.equal(one(recovery).status,'signal');
  assert.equal(one(recovery+' Included exceptional gains.').status,'watch');
  assert.equal(one('Turned profitable this quarter').status,'watch');
});

test('noise, bids, regulatory orders, divestments and opposite-direction transactions stay out',()=>{
  for(const text of [
    'Change in management', 'Re-appointment of Managing Director', 'Appointment of an independent director',
    'Change in company secretary', 'Acquisition of control in another company completed by the company.',
    'Investment in subsidiary under preferential allotment', 'Allotment of shares under ESOP',
    'Order / contract received','MoU signed for a ₹100 crore contract', 'Lowest bidder for an order worth ₹300 crore',
    'Receipt of a demand order for ₹15 crore', 'Received an order from the Commissioner of Customs for ₹100 crore',
    'Orders cancelled by the customer','We have not received any orders','No new orders received.',
    'Temporary disruption at manufacturing facility','Sale of manufacturing unit','Our plant is not commissioned',
    'Received an order book update for ₹300 crore', 'A contract awarded to someone else',
    'Change in registered office','The company reported profit growth of 55%.',
  ])assert.equal(one(text),undefined,text);
  const feed=event('The company received a letter of intent for a project',{title:'Order / contract received'});
  assert.deepEqual(earlyChange([company([feed])],asOf),[]);
});

test('material adverse evidence gates promotion and later cancellations retire a claim',()=>{
  for(const p of [{advCr:0.2},{fsc:40},{plg:20},{de:2.1},{de:99}]){
    const r=one(order,p);
    assert.equal(r.status,'watch');
    assert.ok(r.risks.length);
    assert.equal(r.evidence[0].confirmed,true);
  }
  const dated=(text:string,date:string)=>event(text,{date,url:'https://example.test/'+date+'.pdf'});
  const notice=dated('Order cancelled by customer','2027-01-02');
  const c=company([notice,event()]);
  assert.equal(earlyChange([c],'2027-01-01')[0].status,'signal');
  assert.deepEqual(earlyChange([c],asOf),[]);
  const adverse=dated('Resignation of the statutory auditor','2027-01-01');
  assert.equal(earlyChange([company([event(),adverse])],asOf)[0].status,'watch');
  const duplicate=dated(order,'2027-01-01');
  const series=company([duplicate,event(),dated('Appointed a CEO','2026-12-28')]);
  const out=earlyChange([series,series,company([event()],{t:'A',de:5})],asOf);
  assert.deepEqual(out.map(r=>r.t),['TEST','A']);
  assert.equal(out[0].date,'2026-12-29');
  assert.equal(out[0].evidence.length,2);
});

test('credit and remediation can indicate an early change without establishing a financial recovery',()=>{
  const text='Long Term Rating [ICRA] BB+ (Positive); Reaffirmed; Outlook revised from Stable to Positive.';
  const improved=one(text);
  assert.equal(improved.status,'watch');
  assert.equal(improved.evidence[0].kind,'credit');
  assert.match(improved.why,/outlook moved to positive/);
  assert.doesNotMatch(improved.why,/upgraded/);
  assert.equal(one('CRISIL has upgraded the long-term credit rating to BBB from BBB-').status,'watch');
  for(const noise of ['ICRA BB+ (Positive) reaffirmed', 'Credit rating of cash credit facility increased to ₹30 Cr',
    'ICRA reaffirmed the outlook at Positive', 'ICRA revised the outlook from Positive to Stable',
    'Revenue outlook revised from Stable to Positive','CARE Ratings enhanced credit facilities',
    'The company has not resumed production at the plant'])assert.equal(one(noise),undefined,noise);
  assert.equal(one('Inauguration of New Quality Control Laboratory').status,'watch');
  assert.equal(one('The plant has resumed commercial production.').status,'watch');
  const downgrade=event('ICRA has downgraded the rating',{url:'https://example.test/downgrade',date:asOf});
  assert.deepEqual(earlyChange([company([event(text),downgrade])],asOf),[]);
});

test('cash paid on equity allotment, operational capacity and new orders alongside a backlog',()=>{
  const equity='The Company has received Rs. 80,25,00,000 on allotment of 3,21,00,000 Equity Shares from the allottees.';
  const replay=earlyChange([company([event(equity,{amountCr:80.25})],{mc:589.4})],asOf)[0];
  assert.equal(replay.status,'signal');
  assert.match(replay.why,/13.6% of market cap/);
  assert.notEqual(one(equity).status,'signal');
  const orders=one('The company has secured orders worth nearly 40 Crores. This has taken the total current order book to ₹55 Crores.');
  assert.equal(orders.status,'watch');
  assert.equal(orders.evidence[0].amountCr,undefined);
  assert.equal(one('The company has received an update on its order book for ₹530 crore.'),undefined);
  assert.equal(one('The company fully operationalised its manufacturing facility').status,'signal');
  assert.equal(one('Company commissions new raw materials manufacturing facility').status,'signal');
  assert.equal(one('Company plans to commission a new manufacturing facility').status,'watch');
  assert.equal(one('Board approved allotment of equity shares under employee stock options'),undefined);
});

test('exchange categories and product launches are leads without award details or paid demand',()=>{
  const header='The company has informed the Exchange about Bagging/Receiving of orders/contracts';
  const review=earlyChange([company([event(header,{amountCr:200})])],asOf)[0];
  assert.equal(review.status,'watch');
  assert.equal(review.evidence[0].confirmed,false);
  const launch=one('The company launched its AI-powered design tool.');
  assert.equal(launch.status,'watch');
  assert.equal(launch.evidence[0].kind,'product');
  assert.equal(one('The company uses an AI-powered ERP tool.'),undefined);
});

test('purchases of a majority stake are leads only and do not imply a promoter change',()=>{
  const r=one('Board approved acquisition of 51% stake in New Power Limited.');
  assert.equal(r.status,'watch');
  assert.equal(r.evidence[0].kind,'acquisition');
  for(const s of ['Acquisition of 49% stake in Holdings Ltd','Acquisition of 99% stake in the company',
    'Acquisition of 90% stake in subsidiary','Acquisition of 51% stake in the factory cancelled'])
    assert.equal(one(s),undefined);
});
test('cash paid on allotment only parses unambiguous exact rupees',()=>{
  const s='Received Rs. 37,50,00,000/- on allotment of 5,00,00,000 equity shares';
  assert.equal(one(s).evidence[0].amountCr,37.5);
  for(const text of [s+' at Rs. 7.50',s.replace('/-',''),s.replace('37,50','37,500'),s.replace('Received','Expected')])
    assert.notEqual(one(text)?.status,'signal');
});

test('joint order values never stand in for the listed issuer share',()=>{
  const text='Gayatri Projects wins Rs.342 crore JV contract for Bengaluru Suburban Transport Project corridor-4 works.';
  for(const s of [text,text.replace('JV','joint-venture'),text.replace('JV','consortium'),
    'Our consortium has been awarded a contract of ₹342 crore',
    'We won the ₹342 crore contract jointly with another contractor']){
    const r=earlyChange([company([event(s,{amountCr:342})],{mc:710})],asOf)[0];
    assert.equal(r.status,'watch',s);
    assert.equal(r.evidence[0].confirmed,false);
    assert.equal(r.evidence[0].amountCr,undefined);
    assert.equal(r.evidence[0].amountFloor,undefined);
    assert.match(r.risks.join(' '),/issuer’s share/);
    assert.doesNotMatch(r.why,/342|48\.2|market cap/);
    assert.equal(r.evidence[0].text,s);
  }
  assert.equal(one(text.replace('JV ',''),{mc:710}).status,'signal');
});

test('preserve and round down disclosed order minima without claiming an exact issuer amount',()=>{
  const text='Bajel Projects Limited Bags a Mega order worth INR 350 Cr+ for the construction of 400 kV Transmission Line';
  const r=one(text,{mc:3000});
  assert.equal(r.status,'signal');
  assert.match(r.why,/₹350 Cr\+ · ≥11\.6% of market cap/);
  assert.equal(r.evidence[0].amountCr,undefined);
  assert.deepEqual(r.evidence[0].amountFloor,{cr:350,qualifier:'+'});
  const over=one('Wins contract worth over Rs. 350 crore',{salesCr:3000});
  assert.match(over.why,/over ₹350 Cr · >11\.6% of annual sales/);
  const boundary=one('Wins order worth at least ₹350 Cr',{mc:3500});
  assert.equal(boundary.status,'signal');
  assert.match(boundary.why,/at least ₹350 Cr · ≥10\.0%/);
  const low=one(text,{mc:3501});
  assert.equal(low.status,'watch');
  assert.match(low.why,/≥9\.9%/);
  assert.match(low.risks.join(' '),/10% screen threshold/);
  assert.equal(one(text.replace('Cr+','Cr'),{mc:3501}),undefined);
  assert.equal(one(text.replace('INR','approximately INR')).status,'watch');
  assert.equal(one(text.replace('Cr+','Cr+ JV')).status,'watch');
  assert.equal(one(text.replace('INR','up to INR')).status,'watch');
});

test('operating announcements distinguish subsidiary scope and bare commencement headings',()=>{
  const header='R&B Denims Limited has informed the Exchange about Commencement of commercial production/operations';
  const generic=one(header);
  assert.equal(generic.status,'watch');
  assert.equal(generic.evidence[0].confirmed,false);
  assert.match(generic.risks.join(' '),/facility, scale and operating entity in the original filing/);
  const sub=one('A wholly owned subsidiary commenced commercial production at its new plant');
  assert.equal(sub.status,'signal');
  assert.match(sub.why,/Subsidiary/);
  assert.match(sub.risks.join(' '),/ownership and consolidated impact/);
  assert.equal(one('The company commenced commercial production at its new plant').risks.length,0);
  assert.equal(one('The subsidiary plans to start commercial production at the new plant').status,'watch');
});
