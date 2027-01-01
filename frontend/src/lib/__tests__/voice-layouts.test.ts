import test from 'node:test';
import assert from 'node:assert/strict';
import {readVoice} from '../call-evidence';
import {validateDoc} from '../guidance-docs-store';

const remarks='We opened the meeting with a review of operations in our existing locations. '.repeat(24);
const name='Maya Shah';
const roster='CORPORATE PARTICIPANTS\nMr. Maya Shah\nChief Financial Officer\n';
const call=roster+'Moderator\nWelcome.\nMaya Shah\n'+remarks+
 'Revenue from operations stood at INR 308 crores,\nregistering a YoY growth of 28%.\n'+
 'As far as deposits are concerned, there are no procedural delays. We are not confident.\n'+
 'Moderator\nThe next question is from the line of Mr. Sam Kumar from a brokerage.\n'+
 'Sam Kumar\nCongratulations on a great quarter. Sales increased 79%. What about margin pressure?\n'+
 'Maya Shah\nWe expect that growth will exceed 40%.\n'+
 'Guest Investor\nRevenue grew 88%. We are confident.';

test('standalone labels preserve wrapped results and separate even one-off questions',()=>{
 const v=readVoice(call);
 assert.deepEqual(v?.management,{facts:1,confidence:0,risks:0,quote:'Revenue from operations stood at INR 308 crores, registering a YoY growth of 28%.'});
 assert.deepEqual(v?.analysts,{praise:1,concern:1,quote:'What about margin pressure?'});
});

test('column labels do not invent facts from plans, questions, peers or illustrative numbers',()=>{
 const v=readVoice(roster+'Moderator    Welcome.\nMaya Shah    '+remarks+
 'We reported quarterly revenue of ₹80 crores. Industry sales grew 80%.\n'+
 'Unknown Guest    Our sales rose by 90%.\nMaya Shah    Can we assume revenue grew 13%? '+
 'Our sales target was 60% growth. Suppose for example sales grew 30%. We are confident.');
 assert.equal(v?.management?.facts,1);
 assert.equal(v?.management?.confidence,1);
 assert.equal(v?.analysts,undefined);
});

test('rejects role ambiguity, forwarded calls, fragments and speakers with no title',()=>{
 assert.equal(readVoice(call.replace(roster,'')),undefined);
 assert.equal(readVoice(call.replace(/Sam Kumar/g,name)),undefined);
 assert.equal(readVoice('Based on information received from Other Company Limited, we attach the transcript.\n'+call),undefined);
 assert.equal(readVoice(call.replace(remarks,'')),undefined);
});

test('US EDGAR table labels are scored at ingest and a results release never supplies speakers',()=>{
 const text='Operator | Welcome.\nJulia Jones | Chief Financial Officer | '+remarks+
 'Revenue rose by 24% to $51 million.\nMarcus West | Analyst | Congratulations on a great quarter. Profit increased 31%.\n'+
 'Julia Jones | CFO | We expect growth of 32%.';
 const raw={docId:'1'.repeat(20),market:'US',ticker:'DEMO',company:'Demo',kind:'TRANSCRIPT',
  title:'Earnings transcript',url:'https://www.sec.gov/Archives/edgar/data/1/ex99.htm',
  sourceHost:'www.sec.gov',filedAt:'2026-10-25',text};
 const result=validateDoc(raw,'edgar');
 assert.equal(result.ok,true);
 assert.equal(result.doc.callVoice?.management?.facts,1);
 assert.equal(result.doc.callVoice?.analysts?.praise,1);
 const release=validateDoc({...raw,kind:'RESULTS_RELEASE'},'edgar');
 assert.equal(release.ok,true);
 assert.equal(release.doc.callVoice,undefined);
});

test('US double-dash officer names and analyst names preserve roles',()=>{
 const v=readVoice('Operator\nWelcome.\nJulia Jones -- Chief Executive Officer\n'+remarks+
 'Our sales grew to $4 billion.\nPeter West -- Analyst\nProfit increased 12%. We are concerned about downside.\n'+
 'Julia Jones -- Chief Executive Officer\nWe are confident.');
 assert.equal(v?.management?.facts,1);
 assert.equal(v?.management?.confidence,1);
 assert.equal(v?.analysts?.concern,1);
});
