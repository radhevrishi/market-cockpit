import {test} from 'node:test';
import assert from 'node:assert/strict';
import {controlledRoute,changeControls} from '../ops-controls';
import {isProtectedApi} from '../site-auth';
import {GET,POST} from '../../app/api/v1/ops/controls/route';
import {GET as diagnostic} from '../../app/api/v1/admin/fmp-probe/route';
const base={controls:{ai:false,jobs:false,external:false,readOnly:false,revision:0,at:null},history:[]};
test('only a current and explicit owner decision modifies a control. Resuming one cannot enable another',()=>{
 const change={key:'ai',paused:true,revision:0,confirm:'PAUSE'};
 for(const v of [null,{},'PAUSE',{...change,key:'other'},{...change,revision:1},{...change,confirm:'RESUME'},{...change,paused:1}])assert.equal(changeControls(base,v,'x'),null);
 const a=changeControls(base,change,'a')!;
 assert.equal(a.controls.ai,true);assert.equal(changeControls(a,change,'b'),null);
 const b=changeControls(a,{...change,key:'jobs',revision:1},'b')!;
 const c=changeControls(b,{...change,paused:false,confirm:'RESUME',revision:2},'c')!;
 assert.deepEqual(c.controls,{...base.controls,jobs:true,at:'c',revision:3});
 assert.deepEqual(c.history.map(x=>x.key),['ai','jobs','ai']);
});
test('freeze includes service writes and forced reads. Login and recovery remain usable',()=>{
 const check=(p:string,m='GET',q='')=>controlledRoute('/api/'+p,m,new URLSearchParams(q));
 assert.equal(check('v1/book/sync','POST'),'readOnly');
 assert.equal(check('v1/user-state','PUT'),'readOnly');
 assert.equal(check('v1/cron/refresh-bench'),'jobs');
 assert.equal(check('v1/guidance-upgrades','GET','force=1'),'external');
 assert.equal(check('v1/guidance-board','GET','refresh=1'),'external');
 assert.equal(check('v1/guidance-board'),null);
 for(const p of ['auth/login','auth/logout','v1/ops/controls'])assert.equal(check(p,'POST'),null);
});
test('controls reject missing owner session and do not cache responses. Diagnostics require credential',async()=>{
 for(const route of ['ops/controls','system-health','guidance-board','hidden-strength'])assert.ok(isProtectedApi('/api/v1/'+route));
 const req=new Request('https://example.invalid/api/v1/ops/controls');
 for(const handler of [GET,POST]){
  const res=await handler(req);
  assert.equal(res.status,403);
  assert.match(res.headers.get('Cache-Control')!,/no-store/);
 }
 assert.equal((await diagnostic(new Request('https://example.invalid/api/v1/admin/fmp-probe'))).status,401);
});
import {warningBands} from '../budget-warnings';
test('spend warning keys account for jumped thresholds and a new day does not repeat monthly notices',()=>{
 const bands=(day:string)=>warningBands({day,month:day.slice(0,7),state:'warning',metrics:[
  {name:'Monthly USD',used:9,limit:10,threshold:90},
  {name:'Daily USD',used:1,limit:1,threshold:100},
  {name:'Daily tokens',used:37,limit:40,threshold:90},
 ]}).map(x=>x.key);
 const first=new Set(bands('2027-01-01'));
 assert.equal(first.size,7);
 assert.equal(bands('2027-01-02').filter(k=>!first.has(k)).length,4);
 assert.equal(bands('2027-02-01').filter(k=>!first.has(k)).length,7);
});
