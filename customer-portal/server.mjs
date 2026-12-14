import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const db = process.env.CUSTOMER_DATABASE_URL;
const url = new URL(process.env.CUSTOMER_ORIGIN);
const local = process.env.MC_LOCAL_PORTAL === '1' && ['localhost','127.0.0.1'].includes(url.hostname);
if (!db || db === process.env.DATABASE_URL || (!local && url.protocol !== 'https:') ||
    url.href !== url.origin + '/') throw Error('Set a dedicated customer origin and database.');
const pool = new pg.Pool({ connectionString: db, max: 8, connectionTimeoutMillis: 5000, statement_timeout: 8000 });
pool.on('error', () => console.error('Portal storage unavailable'));
const cookieName = local ? 'mc_customer_test' : '__Host-mc_customer';
const cookie = (value,age) => cookieName+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(local?'':'; Secure');
const session = req => digest((req.headers.cookie || '').split(/;\s*/).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1) || '');
const allowed = /^[a-z0-9][a-z0-9_.-]{2,39}$/;
const token = /^[a-zA-Z0-9_-]{43}$/;
const files = new Map();
for (const [path,name,type] of [['/','index.html','text/html'],['/style.css','style.css','text/css'],['/app.js','app.js','text/javascript']]) {
  files.set(path, { type, content: await readFile(new URL('./public/'+name,import.meta.url)) });
}
function fail(status, message) { throw Object.assign(new Error(message), { publicStatus:status }); }
function denied() { fail(401,'Sign in again or ask the owner to check your access.'); }
function send(res, value, code=200) {
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}
async function body(req) {
  if(req.headers.origin !== url.origin || req.headers['content-type']?.split(';')[0] !== 'application/json')
    fail(403,'Open the customer site and try again.');
  let size=0; const chunks=[];
  for await (const chunk of req) {
    size+=chunk.length;
    if(size>4096) fail(413,'Request too large.');
    chunks.push(chunk);
  }
  try {
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(data && typeof data==='object' && !Array.isArray(data))return data;
  } catch {}
  fail(400,'Invalid form.');
}
async function limited(key, cap) {
  const {rows}=await pool.query(`INSERT INTO portal_limits AS t (bucket,attempts,until_at)
    VALUES ($1,1,now()+interval '10 minutes')
    ON CONFLICT (bucket) DO UPDATE SET attempts=CASE WHEN t.until_at<=now() THEN 1 ELSE t.attempts+1 END,
    until_at=CASE WHEN t.until_at<=now() THEN EXCLUDED.until_at ELSE t.until_at END RETURNING attempts`,[digest(key)]);
  if(rows[0].attempts>cap) fail(429,'Too many attempts. Try again in ten minutes.');
}
let running=0;
async function passwordKey(password,salt) {
  if(running>=4)fail(503,'Sign-in is busy. Please retry shortly.');
  running++;
  try {return await derive(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});}
  finally {running--;}
}
async function inviteInfo(value) {
  if(typeof value==='string' && token.test(value)){
    const {rows}=await pool.query(`SELECT handle,watchlist,valuation FROM portal_accounts
      WHERE invite_hash=$1 AND invite_until>now() AND NOT suspended`,[digest(value)]);
    if(rows.length)return rows[0];
  }
  fail(410,'This invitation is expired, replaced or already used. Ask the owner for a new link or sign in.');
}
async function signin(req,res,data) {
  const handle=typeof data.handle==='string'?data.handle.trim().toLowerCase():'';
  const pw=data.password;
  if(!allowed.test(handle)||typeof pw!=='string'||!pw||pw.length>128)fail(400,'Enter your username and password.');
  await limited('login:'+handle,10);
  const {rows}=await pool.query('SELECT id,password_hash FROM portal_accounts WHERE handle=$1 AND NOT suspended',[handle]);
  const account=rows[0];
  const [salt,key]=account?.password_hash?.split(':') || [random(),'00'.repeat(64)];
  const check=await passwordKey(pw,salt);
  if(!timingSafeEqual(check,Buffer.from(key,'hex'))||!account?.password_hash)denied();
  const raw=random();
  // Recheck the account under a row lock after the asynchronous password check.
  const result=await pool.query(`INSERT INTO portal_sessions(digest,account_id,expires_at)
    SELECT $1,id,now()+interval '12 hours' FROM portal_accounts
    WHERE id=$2 AND password_hash=$3 AND NOT suspended FOR UPDATE`,[digest(raw),account.id,account.password_hash]);
  if(!result.rowCount)denied();
  await pool.query('DELETE FROM portal_sessions WHERE digest=$1 OR expires_at<=now()',[session(req)]);
  await pool.query('DELETE FROM portal_limits WHERE bucket=$1 OR until_at<=now()',[digest('login:'+handle)]);
  res.setHeader('Set-Cookie',cookie(raw,43200));
  send(res,{ok:true});
}
async function workspace(req,res,action,data) {
  const client=await pool.connect();
  let output;
  try {
    await client.query('BEGIN');
    const {rows}=await client.query(`SELECT a.id,a.handle,a.watchlist,a.valuation FROM portal_accounts a
      JOIN portal_sessions s ON s.account_id=a.id WHERE s.digest=$1 AND s.expires_at>now() AND NOT a.suspended
      FOR UPDATE OF a`,[session(req)]);
    const user=rows[0];
    if(!user)denied();
    if(action==='value'){
      if(!user.valuation)fail(403,'This feature is disabled.');
      const {earnings,multiple,marketCap}=data;
      if(![earnings,multiple,marketCap].every(n=>Number.isFinite(n)&&n>0&&n<=1e15))fail(400,'Enter three positive numbers.');
      const target=earnings*multiple;
      const upside=100*(target/marketCap-1);
      if(!Number.isFinite(upside)||target<=0)fail(400,'Check the values.');
      output={target,upside};
    } else {
      if(action!=='me'){
        if(!user.watchlist)fail(403,'This feature is disabled.');
        const symbol=typeof data.symbol==='string'?data.symbol.trim().toUpperCase():'';
        if(!/^[A-Z0-9][A-Z0-9.&_-]{0,19}$/.test(symbol))fail(400,'Enter a valid ticker symbol.');
        if(action==='add'){
          const {rows}=await client.query('SELECT count(*)::int AS n FROM portal_symbols WHERE account_id=$1',[user.id]);
          if(rows[0].n>=100)fail(400,'Your watchlist has reached 100 symbols.');
          await client.query('INSERT INTO portal_symbols VALUES ($1,$2) ON CONFLICT DO NOTHING',[user.id,symbol]);
        } else await client.query('DELETE FROM portal_symbols WHERE account_id=$1 AND symbol=$2',[user.id,symbol]);
      }
      output={handle:user.handle,watchlist:user.watchlist,valuation:user.valuation};
      if(user.watchlist)output.symbols=(await client.query('SELECT symbol FROM portal_symbols WHERE account_id=$1 ORDER BY symbol',[user.id])).rows.map(r=>r.symbol);
    }
    await client.query('COMMIT');
  } catch(e) { await client.query('ROLLBACK');throw e; }
  finally { client.release(); }
  send(res,output);
}
async function handle(req,res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  if(req.url==='/health' && req.method==='GET'){
    await pool.query('SELECT 1 FROM portal_accounts LIMIT 0');return send(res,{ok:true});
  }
  const file=files.get(req.url);
  if(file && req.method==='GET'){
    res.writeHead(200,{'Content-Type':file.type+'; charset=utf-8'});return res.end(file.content);
  }
  if(req.url!=='/api' || req.method!=='POST')fail(404,'Page not found.');
  const data=await body(req);
  switch(data.action) {
    case 'invite': return send(res,await inviteInfo(data.token));
    case 'activate': {
      const account=await inviteInfo(data.token);
      if(typeof data.password!=='string'||data.password.trim().length<12||data.password.length>128)
        fail(400,'Choose a password with 12 to 128 characters.');
      const salt=random();
      const key=await passwordKey(data.password,salt);
      const result=await pool.query(`UPDATE portal_accounts SET password_hash=$2,invite_hash=NULL,invite_until=NULL
        WHERE invite_hash=$1 AND invite_until>now() AND NOT suspended AND password_hash IS NULL`,
        [digest(data.token),salt+':'+key.toString('hex')]);
      if(!result.rowCount)fail(410,'This invitation is no longer available.');
      return send(res,{handle:account.handle});
    }
    case 'login': return signin(req,res,data);
    case 'logout':
      await pool.query('DELETE FROM portal_sessions WHERE digest=$1',[session(req)]);
      res.setHeader('Set-Cookie',cookie('',0));return send(res,{ok:true});
    case 'me': case 'add': case 'remove': case 'value': return workspace(req,res,data.action,data);
    default: fail(400,'Unknown action.');
  }
}
http.createServer({requestTimeout:15000},(req,res)=>handle(req,res).catch(e=>{
  if(res.headersSent)return res.end();
  send(res,{error:e.publicStatus?e.message:'Service temporarily unavailable. Please try again.'},e.publicStatus||503);
})).listen(Number(process.env.PORT || 3000),local?'127.0.0.1':'0.0.0.0');
