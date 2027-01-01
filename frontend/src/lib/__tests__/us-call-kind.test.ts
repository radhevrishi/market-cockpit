import test from 'node:test';
import assert from 'node:assert/strict';
import {usCallKind,secVoice} from '../us-call-kind';
import {validateDoc} from '../guidance-docs-store';

const url='https://www.sec.gov/Archives/edgar/data/999/000000099926000001/ex99.htm';
const script='Conference Call Script\nOperator\nWelcome to our third quarter earnings call.\nChief Executive Officer\nRevenue rose by 17% this quarter.';
const qa='Operator:\nThe next question is from Anna Gray with Acme Research.\nAnna Gray:\nHow did unit volume perform this quarter?\nChief Executive Officer:\nOur volumes were up 6%.';
const end='That completes our prepared remarks. Operator, please proceed with the Q&A session.';

test('EDGAR filenames and body evidence distinguish presentations, press releases and scripts from dialogue',()=>{
 assert.equal(usCallKind({url:url.replace('ex99','q4conferencecallprese')}),'PRESENTATION');
 assert.equal(usCallKind({url,title:'Conference Call',text:'FOURTH QUARTER INFORMATIONAL SLIDES'}),'PRESENTATION');
 assert.equal(usCallKind({url,title:'Press release and conference call',text:'For immediate release. Our conference call will be held on Thursday.'}),'RESULTS_RELEASE');
 assert.equal(usCallKind({url,text:script+'\n'+end}),'OTHER_COMPANY_DOC');
 assert.equal(usCallKind({url,text:script+'\n'+qa}),'TRANSCRIPT');
 assert.equal(usCallKind({url,text:'Transcript of Earnings Conference Call\nPrepared remarks by management.\n'+qa}),'TRANSCRIPT');
 assert.equal(usCallKind({url,title:'Transcript of earnings call'}),'TRANSCRIPT');
});

test('new US decks retain their text but cannot create a call scan, speaker score or call summary',()=>{
 const raw={docId:'2'.repeat(20),market:'US',ticker:'DEMO',company:'Demo',kind:'TRANSCRIPT',
  title:'Quarterly earnings call',url,sourceHost:'www.sec.gov',filedAt:'2026-10-25',
  text:'INFORMATIONAL SLIDES\nFinancial results\nOur EBITDA grew to $10 million. We are on track.'};
 const saved=validateDoc(raw,'edgar');
 assert.equal(saved.ok,true);
 assert.equal(saved.doc.kind,'PRESENTATION');
 assert.ok(saved.doc.text?.includes('$10 million'));
 assert.equal(saved.doc.callScan,undefined);
 assert.equal(saved.doc.callVoice,undefined);
 assert.equal(saved.doc.callBrief,undefined);
 const india=validateDoc({...raw,market:'IN',url:'https://www.bseindia.com/exhibit.pdf'},'bse');
 assert.equal(india.ok,true);
 assert.equal(india.doc.kind,'TRANSCRIPT');
});

test('verified SEC exhibits require the exact issuer, filing day and accession URL',()=>{
 const base='https://www.sec.gov/Archives/edgar/data/';
 for(const [ticker,day,path,needle] of [
  ['WYY','2026-11-16','1034760/000165495426009819/wyy_ex991.htm','$45.1 million'],
  ['MRDN','2026-11-12','1437925/000147793226006829/meridian_ex991.htm','$46 million'],
  ['OPRX','2026-11-13','1448431/000144843126000022/ex992transcript.htm','$21.6 million'],
  ['PEBO','2026-10-26','318300/000031830026000235/ex991q32026conferencecallt.htm','$0.91'],
 ]){
  const url=base+path;
  assert.equal(usCallKind({url}),'TRANSCRIPT');
  assert.equal(usCallKind({url,text:'Conference Call Script\n[…]',title:'EX-99.1'}),'TRANSCRIPT');
  assert.ok(secVoice(ticker,day,url)?.management?.quote.includes(needle));
  assert.equal(secVoice('OTHER',day,url),undefined);
  assert.equal(secVoice(ticker,'2026-09-11',url),undefined);
  assert.equal(secVoice(ticker,day,url+'?amendment'),undefined);
 }
 for(const [ticker,day,path,kind] of [
  ['BRC','2026-12-08','746598/000074659826000060/f27q1conferencecallprese.htm','PRESENTATION'],
  ['INUV','2026-11-13','829323/000165495426009773/inuvo_ex992.htm','OTHER_COMPANY_DOC'],
  ['PXLW','2026-11-12','1040161/000104016126000046/q32026conferencecallscript.htm','OTHER_COMPANY_DOC'],
 ]){
  assert.equal(usCallKind({url:base+path}),kind);
  assert.equal(secVoice(ticker,day,base+path),undefined);
 }
});
