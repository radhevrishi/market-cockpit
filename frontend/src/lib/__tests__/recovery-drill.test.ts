import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { syntheticBackup } from '../../../../.github/scripts/backup-drill-fixture.mjs';
import { backupHash, decryptBackup, drillDatabase, encryptBackup, redisCommand, verifyBackup, verifyNightly } from '../../../../.github/scripts/user-data-backup.mjs';

test('daily snapshot must be fresh and nonempty while old restores stay readable',()=>{
  const data=syntheticBackup(), now=Date.parse(data.exportedAt);
  assert.equal(verifyNightly(data,now).items.length,1);
  assert.throws(()=>verifyNightly(data,now+31*60_000));
  assert.throws(()=>verifyNightly(data,now-6*60_000));
  assert.throws(()=>verifyNightly({...data,items:[]},now));
  const snapshot={trades:[],files:[]};
  assert.throws(()=>verifyNightly({...data,tradebook:{snapshot,hash:backupHash(snapshot)}},now));
  assert.ok(verifyBackup({...data,exportedAt:'2025-01-01T10:00:00Z'}));
});

test('compressed encrypted snapshots restore identically, reject truncated tags and remain distinct from the prior format',()=>{
  const data=syntheticBackup(), pass='synthetic local test';
  data.items[0].value.notes.push('position notes '.repeat(1000));
  data.items[0].hash=backupHash(data.items[0].value);
  const old=encryptBackup(data,pass), encoded=encryptBackup(data,pass,true);
  assert.equal(JSON.parse(encoded).format,'MCBK3');
  assert.ok(encoded.length<old.length/2);
  assert.deepEqual(decryptBackup(encoded,pass),data);
  assert.deepEqual(decryptBackup(old,pass),data);
  const e=JSON.parse(encoded);
  assert.throws(()=>decryptBackup(JSON.stringify({...e,format:'MCBK2'}),pass));
  assert.throws(()=>decryptBackup(JSON.stringify({...e,tag:e.tag.slice(0,16)}),pass));
  assert.throws(()=>decryptBackup(encoded,'another password'));
});

test('alert definitions are hashed, unique and contain no activation state',()=>{
  const data=syntheticBackup();
  const original=data.priceAlerts.definitions[0];
  const changed=[{...original,name:'edited'}];
  assert.throws(()=>verifyBackup({...data,priceAlerts:{...data.priceAlerts,definitions:changed}}));
  for (const definitions of [[original,original],[{...original,status:'active'}],[{...original,version:0}]]){
    assert.throws(()=>verifyBackup({...data,priceAlerts:{definitions,hash:backupHash(definitions)}}));
  }
});

test('restore only accepts a named disposable loopback database without connection overrides',()=>{
  const local='postgres://drill:example@127.0.0.1:7777/restore_drill';
  assert.equal(drillDatabase(local).port,'7777');
  for(const url of [local+'?host=example.com',local.replace('127.0.0.1','example.com'),local.replace('restore_drill','portal'),local.replace('drill:','portal:'),local.replace('postgres:','https:')]){
    assert.throws(()=>drillDatabase(url));
  }
  for(const url of ['redis://example.com','redis://127.0.0.1?host=example.com','redis://127.0.0.1/2','http://localhost:6379']){
    assert.throws(()=>redisCommand(url,['PING']));
  }
});

test('disposable restore verifies the encrypted file after plaintext removal and before retention',()=>{
  const wf=readFileSync('../.github/workflows/backup-user-data.yml','utf8');
  const steps=['backup-drill-fixture.mjs','Export including US book','encrypt user-data.json user-data.json.enc','Remove plaintext even after failure','restore-artifact ../user-data.json.enc --nightly','actions/upload-artifact'].map(s=>wf.indexOf(s));
  assert.ok(steps.every((v,i)=>v>=0&&(!i||v>steps[i-1])));
  assert.match(wf,/path: user-data\.json\.enc\s+retention-days: 90/);
  assert.doesNotMatch(wf,/overwrite:\s*true/);
});
