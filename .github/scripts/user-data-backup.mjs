import { createHash, randomBytes, randomUUID, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createConnection } from 'node:net';

const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v ?? null);
export const backupHash = v => createHash('sha256').update(canonical(v)).digest('hex').slice(0, 24);

export function verifyBackup(data, requireTradebook = false) {
  if (data?.ok !== true || ![2, 3].includes(data.formatVersion) || !Array.isArray(data.items) || !data.usBook) throw new Error('Incomplete backup: supported version and explicit US book coverage required');
  if (requireTradebook && data.formatVersion !== 3) throw new Error('Incomplete backup: explicit tradebook coverage required');
  const keys = new Set();
  for (const item of data.items) {
    if (!item || typeof item.key !== 'string' || !item.key || keys.has(item.key) || !Object.hasOwn(item, 'value') || !Number.isSafeInteger(item.version) || item.version < 1 || !Number.isFinite(Date.parse(item.updatedAt))) throw new Error('Invalid or duplicate saved-state record');
    if (item.hash !== backupHash(item.value)) throw new Error('Saved-state integrity mismatch');
    keys.add(item.key);
  }
  const book = data.usBook;
  if (!/^us-book:v1:[A-Za-z0-9_-]+$/.test(book.key) || !Object.hasOwn(book, 'value') || book.hash !== backupHash(book.value)) throw new Error('US book integrity mismatch');
  if (book.value !== null && (book.value?.version !== 1 || !Array.isArray(book.value.holdings) || !Array.isArray(book.value.bench) || !book.value.cash || typeof book.value.cash !== 'object')) throw new Error('Invalid US book document');
  if (data.formatVersion === 3) {
    const snapshot = data.tradebook?.snapshot;
    if (!Array.isArray(snapshot?.trades) || !Array.isArray(snapshot?.files) || data.tradebook.hash !== backupHash(snapshot)) throw new Error('Tradebook integrity mismatch');
    for (const [rows, key] of [[snapshot.trades, 'key'], [snapshot.files, 'hash']]) {
      const ids = new Set();
      for (const row of rows) {
        const id = row?.[key];
        if (typeof id !== 'string' || !id || ids.has(id)) throw new Error('Invalid or duplicate tradebook row');
        ids.add(id);
      }
    }
  }
  if (Object.hasOwn(data,'priceAlerts')) {
    const rows = data.priceAlerts?.definitions;
    if (!Array.isArray(rows) || data.priceAlerts.hash !== backupHash(rows)) throw new Error('Alert definition integrity mismatch');
    const ids = new Set();
    for (const row of rows) {
      if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id) || !row.spec || typeof row.spec !== 'object' ||
          !Number.isSafeInteger(row.version) || row.version<1 || Object.hasOwn(row,'status')) throw new Error('Invalid or duplicate alert definition');
      ids.add(row.id);
    }
  }
  return data;
}

// Only the nightly writer enforces freshness. Older encrypted files must remain readable.
export function verifyNightly(data, now = Date.now()) {
  verifyBackup(data,true);
  const age = now - Date.parse(data.exportedAt);
  if (!Number.isFinite(age) || age < -300_000 || age > 30*60_000 || data.store !== 'postgres') throw new Error('Missing or stale export timestamp or database');
  if (!data.items.length || !data.tradebook.snapshot.trades.length || !data.tradebook.snapshot.files.length) throw new Error('Unexpectedly empty portfolio backup');
  return data;
}

export function encryptBackup(data, password, compress = false) {
  verifyBackup(data);
  if (!password) throw new Error('Backup encryption password is required');
  const format = compress ? 'MCBK3' : 'MCBK2';
  const plaintext = Buffer.from(JSON.stringify(data),'utf8');
  if (compress && plaintext.length>256*1024*1024) throw new Error('Backup exceeds the restoration size limit');
  const salt = randomBytes(16), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', scryptSync(password, salt, 32), iv);
  cipher.setAAD(Buffer.from(format));
  const ciphertext = Buffer.concat([cipher.update(compress ? gzipSync(plaintext) : plaintext), cipher.final()]);
  return JSON.stringify({ format, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') });
}

export function decryptBackup(encrypted, password) {
  if (!password) throw new Error('Backup encryption password is required');
  const e = JSON.parse(String(encrypted));
  if (!['MCBK2','MCBK3'].includes(e.format)) throw new Error('Unsupported encrypted backup format');
  for (const [field,len] of [['iv',12],['salt',16],['tag',16],['ciphertext',0]]) {
    const bytes=Buffer.from(e[field], 'base64');
    if (!bytes.length || (len && bytes.length!==len) || bytes.toString('base64')!==e[field]) throw new Error('Malformed backup envelope');
  }
  const decipher = createDecipheriv('aes-256-gcm', scryptSync(password, Buffer.from(e.salt, 'base64'), 32), Buffer.from(e.iv, 'base64'));
  decipher.setAAD(Buffer.from(e.format)); decipher.setAuthTag(Buffer.from(e.tag, 'base64'));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(e.ciphertext, 'base64')), decipher.final()]);
  const json = e.format==='MCBK3' ? gunzipSync(plaintext, {maxOutputLength:256*1024*1024}) : plaintext;
  return verifyBackup(JSON.parse(json.toString('utf8')));
}

/** Restore to an isolated schema and KV key, then read every record back. */
export async function restoreCheck(db, kv, data, migrations) {
  verifyBackup(data);
  const schema = `backup_drill_${randomUUID().replaceAll('-', '')}`;
  const bookKey = `${schema}:us-book`;
  let begun = false;
  try {
    await db.query('BEGIN'); begun = true;
    await db.query("SET LOCAL statement_timeout = '60s'");
    await db.query("SET LOCAL lock_timeout = '5s'");
    await db.query("SET LOCAL TIME ZONE 'UTC'");
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.query(`SET LOCAL search_path TO "${schema}"`);
    for (const migration of migrations) await db.query(migration.sql);
    for (const item of data.items) {
      const value = JSON.stringify(item.value);
      await db.query('INSERT INTO user_state (key,value,hash,version,bytes,device,updated_at) VALUES ($1,$2::jsonb,$3,$4,$5,$6,$7)', [item.key, value, item.hash, item.version, Buffer.byteLength(value), item.device ?? null, item.updatedAt]);
      await db.query('INSERT INTO user_state_history (key,value,hash,version,device,saved_at) VALUES ($1,$2::jsonb,$3,$4,$5,$6)', [item.key, value, item.hash, item.version, item.device ?? null, item.updatedAt]);
    }
    const restored = (await db.query(`SELECT u.key,u.value,u.hash,u.version,u.device,u.updated_at,u.bytes
      FROM user_state u JOIN user_state_history h ON u.key=h.key AND u.version=h.version
        AND u.hash=h.hash AND u.value=h.value AND u.updated_at=h.saved_at AND u.device IS NOT DISTINCT FROM h.device`)).rows;
    const expected = new Map(data.items.map(item => [item.key, item]));
    if (restored.length !== expected.size) throw new Error('Restored record count mismatch');
    for (const item of restored) {
      const want = expected.get(item.key);
      if (!want || backupHash(item.value) !== want.hash || item.hash !== want.hash || Number(item.version) !== want.version ||
          Number(item.bytes) !== Buffer.byteLength(JSON.stringify(want.value)) || item.device !== (want.device??null) ||
          new Date(item.updated_at).getTime() !== Date.parse(want.updatedAt)) throw new Error('Restored database record mismatch');
    }
    let tradebookCounts;
    if (data.formatVersion === 3) {
      const { readTradebookSnapshot, TRADEBOOK_TRADE_COLUMNS, TRADEBOOK_FILE_COLUMNS } = await import('../../frontend/src/lib/tradebook/backup.ts');
      const { snapshot, hash } = data.tradebook;
      await db.query("SET LOCAL TIME ZONE 'UTC'");
      await db.query(`INSERT INTO tradebook_trade (${TRADEBOOK_TRADE_COLUMNS}) SELECT ${TRADEBOOK_TRADE_COLUMNS} FROM jsonb_populate_recordset(NULL::tradebook_trade, $1::jsonb)`, [JSON.stringify(snapshot.trades)]);
      await db.query(`INSERT INTO tradebook_file (${TRADEBOOK_FILE_COLUMNS}) SELECT ${TRADEBOOK_FILE_COLUMNS} FROM jsonb_populate_recordset(NULL::tradebook_file, $1::jsonb)`, [JSON.stringify(snapshot.files)]);
      const result = await readTradebookSnapshot(db);
      if (backupHash(result) !== hash) throw new Error('Restored tradebook mismatch');
      tradebookCounts = { trades: result.trades.length, files: result.files.length };
    }
    if (data.priceAlerts) {
      const { alertDefinitions, ALERT_COLUMNS } = await import('../../frontend/src/lib/alerts/backup.ts');
      await db.query(`INSERT INTO price_alert (${ALERT_COLUMNS},status)
        SELECT ${ALERT_COLUMNS},'paused' FROM jsonb_populate_recordset(NULL::price_alert, $1::jsonb)`,
        [JSON.stringify(data.priceAlerts.definitions)]);
      const unsafe = (await db.query("SELECT 1 FROM price_alert WHERE status <> 'paused' UNION ALL SELECT 1 FROM price_alert_outbox LIMIT 1")).rows;
      if (unsafe.length || backupHash(await alertDefinitions(db)) !== data.priceAlerts.hash) throw new Error('Alert definition restore mismatch');
    }
    const { KV_PG_DDL, encodeValue, decodeValue } = await import('../../frontend/src/lib/kv-pg.ts');
    for (const sql of KV_PG_DDL) await db.query(sql);
    if (data.usBook.value !== null) await db.query('INSERT INTO kv_store(k,v) VALUES ($1,$2)', [data.usBook.key,encodeValue(data.usBook.value)]);
    const stored = (await db.query('SELECT v FROM kv_store WHERE k=$1', [data.usBook.key])).rows;
    if (stored.length !== Number(data.usBook.value!==null) || backupHash(decodeValue(stored[0]?.v)) !== data.usBook.hash) throw new Error('Postgres US book mismatch');
    if (await kv.set(bookKey, JSON.stringify(data.usBook.value)) !== 'OK') throw new Error('Restore KV write was not acknowledged');
    const raw = await kv.get(bookKey);
    if (typeof raw !== 'string') throw new Error('Restore KV read was not acknowledged');
    const book = JSON.parse(raw);
    if (backupHash(book) !== data.usBook.hash) throw new Error('Restored US book mismatch');
    return { priceAlerts: data.priceAlerts?.definitions.length ?? null, records: restored.length, usBookPresent: data.usBook.value !== null, ...(tradebookCounts && { tradebook: tradebookCounts }) };
  } finally {
    try { if (begun) await db.query('ROLLBACK'); } finally { await kv.del(bookKey); }
  }
}

// A minimal RESP2 client for the disposable local Redis service; no production credentials.
export function redisCommand(url, args) {
  const u = new URL(url);
  if (u.protocol!=='redis:' || !['127.0.0.1', 'localhost'].includes(u.hostname) || u.password || u.username || u.search || u.hash || !['','/'].includes(u.pathname)) throw new Error('Restore drill requires disposable loopback Redis');
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: u.hostname, port: Number(u.port || 6379) }); let buffer = Buffer.alloc(0); let finished = false;
    const fail = error => { finished = true; socket.destroy(); reject(error); };
    const done = value => { finished = true; socket.destroy(); resolve(value); };
    socket.setTimeout(10000, () => fail(new Error('Restore Redis timed out'))); socket.on('error', fail);
    socket.on('connect', () => {
      const parts = args.map(String).map(a => Buffer.from(a));
      socket.write(Buffer.concat([Buffer.from(`*${parts.length}\r\n`), ...parts.flatMap(p => [Buffer.from(`$${p.length}\r\n`), p, Buffer.from('\r\n')])]));
    });
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]); const end = buffer.indexOf('\r\n'); if (end < 0) return;
      const type = String.fromCharCode(buffer[0]), line = buffer.subarray(1, end).toString();
      if (type === '-') return fail(new Error('Restore Redis rejected the command'));
      if (type === '$') {
        const size = Number(line); if (size === -1) done(null);
        else if (buffer.length >= end + 2 + size + 2) done(buffer.subarray(end + 2, end + 2 + size).toString());
      } else done(type === ':' ? Number(line) : line);
    });
    socket.on('close', () => { if (!finished) fail(new Error('Restore Redis closed without acknowledgement')); });
  });
}

export function drillDatabase(input) {
  const url = new URL(input);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.username !== 'drill' || url.pathname !== '/restore_drill' || url.search || url.hash) throw new Error('Requires disposable local restore_drill database');
  return url;
}

async function main() {
  const [command, input, output] = process.argv.slice(2);
  if (command === 'decrypt') { writeFileSync(output, JSON.stringify(decryptBackup(readFileSync(input, 'utf8'), process.env.PASS)), { mode: 0o600, flag:'wx' }); return; }
  const encoded = readFileSync(input, 'utf8');
  const data = command==='restore-artifact' ? decryptBackup(encoded, process.env.PASS) :
    verifyBackup(JSON.parse(encoded), command === 'verify' && output === '--require-tradebook');
  if (output==='--nightly') verifyNightly(data);
  if (command === 'verify') {
    const counts = data.formatVersion === 3 ? `, ${data.tradebook.snapshot.trades.length} trades and ${data.tradebook.snapshot.files.length} file records` : '';
    console.log(`Verified ${data.items.length} state records${counts}. US book explicitly covered.`);
    return;
  }
  if (command === 'encrypt') {
    const encrypted = encryptBackup(data, process.env.PASS, true);
    // Authenticate and parse the actual artifact bytes before accepting it.
    writeFileSync(output, encrypted, { mode: 0o600, flag:'wx' }); decryptBackup(readFileSync(output, 'utf8'), process.env.PASS); return;
  }
  if (command === 'restore-check' || command === 'restore-artifact') {
    const url = drillDatabase(process.env.RESTORE_DATABASE_URL || '');
    const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
    const { Client } = require('pg'); const db = new Client({ connectionString: url.href, connectionTimeoutMillis: 10000 });
    const { MIGRATIONS } = await import('../../frontend/src/lib/db-migrate.ts');
    const redis = process.env.RESTORE_REDIS_URL;
    if (await redisCommand(redis,['PING'])!=='PONG') throw new Error('Drill Redis not available');
    await db.connect();
    try { console.log(await restoreCheck(db, { set: (k,v) => redisCommand(redis,['SET',k,v,'EX','900','NX']), get: k => redisCommand(redis,['GET',k]), del: k => redisCommand(redis,['DEL',k]) }, data, MIGRATIONS)); }
    finally { await db.end(); }
    return;
  }
  throw new Error('Use verify, encrypt, decrypt, restore-artifact or restore-check');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => { console.error('Backup operation failed; artifact was not accepted.'); process.exitCode = 1; });
