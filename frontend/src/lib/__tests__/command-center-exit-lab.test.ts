import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareExitRules,type ExitBar} from '../command-center/exit-lab';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const bars=(n=240):ExitBar[]=>Array.from({length:n},(_,i)=>({date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),open:100,close:100}));
test('identical evaluation periods and costs for buy and hold and every MA rule',()=>{
 const r=compareExitRules(bars(),10)!;
 assert.equal(r.sessions,40);
 for(const x of r.results){assert.equal(x.exits,0);assert.equal(x.exposurePct,100);assert.ok(Math.abs(x.returnPct-(1/1.001-1)*100)<1e-10);}
 assert.equal(compareExitRules(bars(219)),null);
 assert.equal(compareExitRules(bars(),-1),null);
 const b=bars();b[201].date=b[200].date;
 assert.equal(compareExitRules(b),null);
});
test('confirmed close exits fill at next open including gap, not trigger price',()=>{
 const b=bars();
 b[201]={...b[201],open:100,close:90};
 for(let i=202;i<b.length;i++)b[i]={...b[i],open:80,close:80};
 const r=compareExitRules(b,0)!;
 const first=r.results.find(x=>x.rule?.ma===50&&x.rule.confirm===1)!;
 const second=r.results.find(x=>x.rule?.ma===200&&x.rule.confirm===2)!;
 assert.ok(Math.abs(first.equity[1]-.9)<1e-12);
 assert.ok(Math.abs(first.equity[2]-.8)<1e-12);
 assert.equal(first.exits,1);assert.equal(second.exits,1);
 assert.ok(Math.abs(first.maxDrawdownPct-20)<1e-8);
});
test('future bars cannot change already observed equity',()=>{
 const b=bars(),before=compareExitRules(b,0)!;
 const future=bars(260);
 for(let i=240;i<future.length;i++)future[i]={...future[i],open:30,close:30};
 const after=compareExitRules(future,0)!;
 for(let i=0;i<before.results.length;i++)assert.deepEqual(before.results[i].equity,after.results[i].equity.slice(0,40));
});
test('stock detail wiring: collapsed first, chart outside panel, note shortcut opens panel, no hidden filings fetch',()=>{
 const s=readFileSync(join(process.cwd(),'src/components/command-center/CommandCenter.tsx'),'utf8');
 assert.match(s,/\[detailsOpen, setDetailsOpen\] = useState\(false\)/);
 assert.match(s,/aria-expanded=\{detailsOpen\}/);
 assert.match(s,/if \(!detailsOpen \|\| !labMarket/);
 assert.match(s,/setDetailsOpen\(true\);setNotesOpen\(true\)/);
 assert.match(s,/id="mc-cc-stock-details" hidden=\{!detailsOpen \|\| !sym \|\| commodityChart\}/);
 assert.ok(s.indexOf('id="mc-cc-stock-details"')<s.indexOf('className="mc-mgrid" data-n={L.charts}'));
});
