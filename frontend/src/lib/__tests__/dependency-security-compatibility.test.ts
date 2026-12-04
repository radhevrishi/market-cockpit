import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import nodemailer from 'nodemailer';

test('spreadsheet compatibility: financial values, zero, blank, Unicode and dates survive XLSX round trip',()=>{
 const values=[['Ticker','Revenue','Debt','Notes','Date'],['SYNTH',125.25,0,'₹ – München',new Date('2026-12-04T00:00:00Z')],['OTHER',42,null,'',null]];
 const book=XLSX.utils.book_new();
 const sheet=XLSX.utils.aoa_to_sheet(values,{cellDates:true});
 XLSX.utils.book_append_sheet(book,sheet,'Data Sheet');
 const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
 const restored=XLSX.read(bytes,{type:'buffer',cellDates:true});
 const rows=XLSX.utils.sheet_to_json<any[]>(restored.Sheets['Data Sheet'],{header:1,defval:null,raw:true});
 assert.equal(rows[1][0],'SYNTH');
 assert.equal(rows[1][1],125.25);
 assert.equal(rows[1][2],0);
 assert.equal(rows[1][3],'₹ – München');
 assert.ok(rows[1][4] instanceof Date);
 assert.equal(rows[1][4].toISOString(),'2026-12-04T00:00:00.000Z');
 assert.equal(rows[2][2],null);
 assert.equal(rows[2][4],null);
});

test('email compatibility: local JSON transport preserves recipients and content without sending mail',async()=>{
 const transport=nodemailer.createTransport({jsonTransport:true,disableFileAccess:true,disableUrlAccess:true});
 try {
  const info=await transport.sendMail({from:'sender@example.invalid',to:'recipient@example.invalid',subject:'Synthetic alert',text:'Market event',html:'<p>Market event</p>'});
  const message=JSON.parse(typeof info.message==='string'?info.message:Buffer.from(info.message).toString('utf8'));
  assert.equal(message.subject,'Synthetic alert');
  assert.equal(message.text,'Market event');
  assert.equal(message.html,'<p>Market event</p>');
  assert.equal(info.envelope.from,'sender@example.invalid');
  assert.deepEqual(info.envelope.to,['recipient@example.invalid']);
 }finally{transport.close()}
});
