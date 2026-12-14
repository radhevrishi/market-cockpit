import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const db = process.env.PORTAL_TEST_DATABASE_URL;
const base = 'http://127.0.0.1:39125';
test('customer portal on disposable PostgreSQL', { skip: !db && 'Set PORTAL_TEST_DATABASE_URL to run' }, async t=>{
  const u=new URL(db);
  assert.ok(['127.0.0.1','localhost'].includes(u.hostname) && /_(test|demo)$/.test(u.pathname));
  const pool=new pg.Pool({connectionString:db});
  const handle='test'+randomBytes(8).toString('hex');
  const account=randomUUID();
  const token=randomBytes(32).toString('base64url');
  const pw=randomBytes(24).toString('hex');
  const digest=x=>createHash('sha256').update(x).digest('hex');
  const server=spawn(process.execPath,['server.mjs'],{env:{PATH:process.env.PATH,PORT:'39125',CUSTOMER_DATABASE_URL:db,CUSTOMER_ORIGIN:base,MC_LOCAL_PORTAL:'1'},stdio:'inherit'});
  t.after(async()=>{
    server.kill();
    await pool.query('DELETE FROM portal_accounts WHERE id=$1',[account]);
    await pool.end();
  });
  await pool.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
  let up=false;
  for(let i=0;i<60;i++){
    try { if((await fetch(base+'/health')).ok){up=true;break;} }catch{}
    await delay(100);
  }
  assert.ok(up && server.exitCode===null);
  const post=async(data,cookie='',origin=base)=>fetch(base+'/api',{method:'POST',
    headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(data)});
  await pool.query(`INSERT INTO portal_accounts(id,handle,watchlist,valuation,invite_hash,invite_until)
    VALUES ($1,$2,true,false,$3,now()-interval '1 minute')`,[account,handle,digest(token)]);
  await t.test('an expired invitation cannot be claimed',async()=>{
    assert.equal((await post({action:'activate',token,password:pw})).status,410);
  });
  await pool.query("UPDATE portal_accounts SET invite_until=now()+interval '1 hour' WHERE id=$1",[account]);
  await t.test('activation checks origin and password length',async()=>{
    assert.equal((await post({action:'activate',token,password:pw},'','https://other.invalid')).status,403);
    assert.equal((await post({action:'activate',token,password:'short'})).status,400);
  });
  await t.test('only one simultaneous activation succeeds, and the link is erased',async()=>{
    const both=await Promise.all([1,2].map(()=>post({action:'activate',token,password:pw})));
    assert.deepEqual(both.map(x=>x.status).sort(),[200,410]);
    const {rows}=await pool.query('SELECT invite_hash,password_hash FROM portal_accounts WHERE id=$1',[account]);
    assert.equal(rows[0].invite_hash,null);
    assert.ok(rows[0].password_hash && !rows[0].password_hash.includes(pw));
  });
  const result=await post({action:'login',handle,password:pw});
  assert.equal(result.status,200);
  const cookie=result.headers.get('set-cookie').split(';')[0];
  await t.test('session required and permissions checked on server',async()=>{
    assert.equal((await post({action:'me'})).status,401);
    assert.equal((await post({action:'value',earnings:10,multiple:20,marketCap:100},cookie)).status,403);
    assert.equal((await post({action:'add',symbol:'SAMPLE'},cookie)).status,200);
    assert.deepEqual((await (await post({action:'me'},cookie)).json()).symbols,['SAMPLE']);
  });
  await t.test('suspended access is rejected and removal clears stored data',async()=>{
    await pool.query('UPDATE portal_accounts SET suspended=true WHERE id=$1',[account]);
    assert.equal((await post({action:'me'},cookie)).status,401);
    await pool.query('DELETE FROM portal_accounts WHERE id=$1',[account]);
    for (const table of ['portal_sessions','portal_symbols']) {
      const result=await pool.query('SELECT 1 FROM '+table+' WHERE account_id=$1',[account]);
      assert.equal(result.rowCount,0);
    }
  });
});
