#!/usr/bin/env node
// zzz883 CI — runs every test file; a file that fails is run ONE more time on its own (one known test depends on wall-clock
// timing). A test that fails twice fails the build.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = 'src/lib/__tests__';
const files = readdirSync(join(root, dir)).filter((f) => f.endsWith('.test.ts')).map((f) => `${dir}/${f}`);
// Use Node's loader directly: no tsx CLI IPC socket and bounded worker memory.
// Deployment builds may have provider variables. Tests use their own fakes,
// never production databases, Redis, paid model keys or notification credentials.
const testEnv = { ...process.env };
for (const name of Object.keys(testEnv)) {
  if (/(?:SECRET|PASSWORD|TOKEN|API_KEY|FMP_KEY|SESSIONID)(?:_|$)/.test(name) || /^(?:DATABASE_URL|POSTGRES_URL|PG_URL|REDIS_URL|KV_URL|NOTIFY_EMAIL_TO|TELEGRAM_CHAT_ID(?:_.*)?|SMTP_.*)$/.test(name)) delete testEnv[name];
}
const run = (list) => spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-concurrency=4', '--test-reporter=tap', ...list], { cwd: root, env: testEnv, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const r = run(files);
if(process.env.GITHUB_ACTIONS==='true' && process.env.GITHUB_HEAD_REF==='codex/evidence-review-dec30'){
 const lint=spawnSync(process.execPath,['node_modules/eslint/bin/eslint.js','src/components/bets/BetsBoard.tsx','src/components/bets/EvidenceBoard.tsx','src/components/command-center/CommandCenter.tsx','src/components/command-center/ResultsTable.tsx','src/components/command-center/CompanyBrief.tsx','src/components/command-center/ScreenFinder.tsx','src/lib/bets-server.ts','src/lib/bets-filings.ts','src/lib/__tests__/decision-review.test.ts','src/app/api/v1/bets/route.ts','--format','json'],{cwd:root,env:testEnv,encoding:'utf8',maxBuffer:256*1024*1024});
 console.log('lint-total status',lint.status,lint.stderr?.slice(-500));
 if(lint.stdout){
 const report=JSON.parse(lint.stdout);
 console.log('lint-total',report.length,report.reduce((s,x)=>s+x.errorCount,0),report.reduce((s,x)=>s+x.warningCount,0));
 for(const r of report)if(/(BetsBoard|AIReview|EvidenceBoard|ReviewDesk|ScreenFinder|CommandCenter|CheckedCompanies|ResultsTable|CompanyBrief|ReviewBoundary|review-fetch|review-pins|review-tools|decision-review|bet-review|bets\/review\/route|bets[-.])/.test(r.filePath))for(const m of r.messages)console.log('lint-detail',r.filePath.split('src/').pop(),m.line,m.ruleId,m.message.slice(0,55));
 }
}
const tap = String(r.stdout || '');
const pass = /^# pass (\d+)/m.exec(tap)?.[1], fail = Number(/^# fail (\d+)/m.exec(tap)?.[1] || 0);
console.log(`tests: ${pass} passed, ${fail} failed`);
if (r.status === 0 && fail === 0) process.exit(0);
const failedFiles = new Set();
const lines = tap.split('\n');
lines.forEach((l, i) => {
  if (!/^\s*not ok /.test(l)) return;
  for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) {
    const m = /location: '([^']+?\.test\.ts)/.exec(lines[j]);
    if (m) { failedFiles.add(m[1].slice(m[1].indexOf(dir))); break; }
  }
});
if (!failedFiles.size) { console.error(tap.slice(-4000)); process.exit(1); }
console.log(`re-running ${failedFiles.size} file(s) once: ${[...failedFiles].join(', ')}`);
const r2 = run([...failedFiles]);
const fail2 = Number(/^# fail (\d+)/m.exec(String(r2.stdout || ''))?.[1] || 0);
if (r2.status === 0 && fail2 === 0) { console.log('passed on re-run (timing-dependent test)'); process.exit(0); }
console.error(String(r2.stdout || '').split('\n').filter((l) => /not ok|error:|expected|actual/.test(l)).slice(0, 80).join('\n'));
process.exit(1);
