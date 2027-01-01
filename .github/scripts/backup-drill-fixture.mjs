// Run from frontend against only the two disposable loopback services. Never
// uses an export, the owner's password, or a live database connection.
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { backupHash, encryptBackup } from './user-data-backup.mjs';

export function syntheticBackup() {
  const value = { notes: ['test ₹', '⚑'], positions: [] };
  const time = '2026-01-08T10:00:00+00:00';
  const date = '2026-01-08';
  const snapshot = {
    trades: [{key:'example', isin:'SYNTHETIC', symbol:'EXAMPLE', trade_date:date, exchange:'NSE', segment:'EQ',
      side:'buy', qty:2, price:1.234567, order_id:'synthetic-order', trade_id:'synthetic-trade', exec_time:null, file_hash:'fixture', added_at:time}],
    files: [{hash:'fixture', name:'example.xlsx', from_date:date, to_date:date, rows:1, added:1, uploaded_at:time}],
  };
  const definitions = [{id:'synthetic-alert', name:'Example only', spec:{conditions:[], notify:{app:true}},
    expires_at:null, created_at:time, updated_at:time, version:2}];
  const book = {version:1, owner:'synthetic', holdings:[], bench:[], cash:{USD:42.5}};
  return {
    formatVersion:3, ok:true, store:'postgres', exportedAt:new Date().toISOString(),
    items:[{key:'mc:notes:bundle', value, hash:backupHash(value), version:7, updatedAt:'2026-01-08T10:00:00.123Z', device:'test'}],
    usBook:{key:'us-book:v1:synthetic', value:book, hash:backupHash(book)},
    tradebook:{snapshot, hash:backupHash(snapshot)},
    priceAlerts:{definitions, hash:backupHash(definitions)},
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir=mkdtempSync(join(tmpdir(),'mc-restore-'));
  const file=join(dir,'synthetic.enc');
  const pass=randomBytes(32).toString('hex');
  try {
    writeFileSync(file,encryptBackup(syntheticBackup(),pass,true),{mode:0o600,flag:'wx'});
    const script=fileURLToPath(new URL('./user-data-backup.mjs',import.meta.url));
    execFileSync(process.execPath,['--import','tsx',script,'restore-artifact',file,'--nightly'],{
      stdio:'inherit',
      env:{PASS:pass, RESTORE_DATABASE_URL:process.env.RESTORE_DATABASE_URL, RESTORE_REDIS_URL:process.env.RESTORE_REDIS_URL},
    });
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
